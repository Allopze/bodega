import { and, asc, eq, inArray, isNull } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  fuelEquipmentTypes, fuelVehicles, mantBrands, mantEquipmentProfiles, mantSchedules, worksites,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import type { MantUnit } from "@/lib/mantencion/types"
import { actorEquipmentScope, isWorksiteInScope } from "./access"
import type { MantWorksiteScope } from "./fleet"
import { scheduleChangeSummary } from "./equipment"
import { writeEquipmentHistory, type MantActor } from "./equipment-history"
import { effectiveMeterSql } from "./unit-sql"

/**
 * Asignación de equipos a una pauta (§10). Sólo participan equipos ACTIVOS cuya
 * unidad EFECTIVA (la de su perfil o, si no, la de su tipo) es la de la pauta: los
 * marcados quedan con ella (los que tenían otra, la cambian) y los desmarcados que
 * la tenían quedan sin pauta. La asignación no cambia la pauta, así que no publica
 * una versión (el catálogo de la app cambia por el equipo, no por la pauta).
 * Escribe `schedule_change` en el historial de cada equipo y una fila de auditoría.
 *
 * Hay dos formas de pedirla. `assignEquipment` recibe el conjunto completo (la
 * reasignación de pautas de los formularios lo usa así). `assignEquipmentChanges`
 * recibe sólo lo que cambió respecto de lo que mostró la pantalla (UI-PAU-9): así
 * una selección vieja no suelta a los equipos que otra persona asignó después.
 */

export interface AssignCandidate {
  vehicleId: string
  code: string
  plate: string
  typeName: string
  brandName: string
  worksiteId: string
  worksiteName: string
  scheduleId: string | null
  scheduleName: string | null
}

const METER_OF_UNIT: Record<MantUnit, string> = { km: "odometer", h: "hour_meter" }

const NOT_CANDIDATE = "Hay equipos que no pueden recibir esta pauta (inactivos, de otra unidad o sin ficha de mantención): quítalos para continuar."
const OTHER_WORKSITE = "Hay equipos de otra faena en la selección: quítalos para continuar."

/** Un equipo cuenta una sola vez: si llega repetido en la misma lista, vale su primera aparición (M-2). */
function firstByVehicle<T extends { vehicleId: string }>(items: T[]): T[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    if (seen.has(item.vehicleId)) return false
    seen.add(item.vehicleId)
    return true
  })
}

async function candidatesFor(client: Pick<Tx, "select">, unit: MantUnit): Promise<AssignCandidate[]> {
  const rows = await client
    .select({
      vehicleId: fuelVehicles.id,
      code: fuelVehicles.code,
      plate: fuelVehicles.plate,
      typeName: fuelEquipmentTypes.name,
      brandName: mantBrands.name,
      worksiteId: worksites.id,
      worksiteName: worksites.name,
      scheduleId: mantSchedules.id,
      scheduleName: mantSchedules.name,
    })
    .from(mantEquipmentProfiles)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantEquipmentProfiles.vehicleId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(mantBrands, eq(mantBrands.id, mantEquipmentProfiles.brandId))
    .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .leftJoin(mantSchedules, and(eq(mantSchedules.id, mantEquipmentProfiles.scheduleId), isNull(mantSchedules.deletedAt)))
    .where(and(eq(fuelVehicles.isActive, true), eq(effectiveMeterSql, METER_OF_UNIT[unit])))
    .orderBy(asc(worksites.name), asc(fuelVehicles.code))
  return rows.map((row) => ({ ...row, code: row.code ?? row.plate }))
}

/**
 * Equipos que pueden recibir la pauta (activos y de su unidad), con la pauta que tienen hoy.
 * `scope` es el alcance de quien asigna (`equipmentScope`) y es OBLIGATORIO, sin valor por defecto: la lista
 * muestra sólo los equipos de esas faenas, con la misma regla que la escritura (UI-PAU-2). Quien quiera ver
 * todas las faenas pasa `"all"` de forma explícita.
 */
export async function listAssignCandidates(
  scheduleId: string,
  scope: MantWorksiteScope,
): Promise<{ schedule: { id: string; name: string; unit: MantUnit }; candidates: AssignCandidate[] } | null> {
  const [schedule] = await db.select().from(mantSchedules)
    .where(and(eq(mantSchedules.id, scheduleId), isNull(mantSchedules.deletedAt))).limit(1)
  if (!schedule) return null
  const unit = schedule.unit as MantUnit
  const candidates = (await candidatesFor(db, unit)).filter((candidate) => isWorksiteInScope(scope, candidate.worksiteId))
  return { schedule: { id: schedule.id, name: schedule.name, unit }, candidates }
}

export interface AssignSummary { added: number; moved: number; removed: number }

export interface AssignInput { scheduleId: string; vehicleIds: string[] }

export type AssignOutcome = { ok: true; message: string; data: AssignSummary } | { ok: false; message: string }

/**
 * Deja `vehicleIds` como el conjunto final de equipos con la pauta (entre los
 * que pueden recibirla). El servidor recalcula los cambios sobre el estado
 * actual: no confía en el resumen que vio la pantalla. Cada llamada es su transacción.
 */
export async function assignEquipment(actor: MantActor, input: AssignInput): Promise<AssignOutcome> {
  return db.transaction((tx) => assignEquipmentTx(tx, actor, input))
}

/**
 * La misma asignación dentro de la transacción de quien llama. La reasignación de pautas aplica varios grupos en una
 * sola transacción para que, si uno falla, ninguno quede a medias (EQ-7). Un id que no puede recibir la pauta se
 * rechaza entero (EQ-4): no se ignora en silencio.
 */
export async function assignEquipmentTx(tx: Tx, actor: MantActor, input: AssignInput): Promise<AssignOutcome> {
  const scope = actorEquipmentScope(actor)
  const [schedule] = await tx.select().from(mantSchedules)
    .where(and(eq(mantSchedules.id, input.scheduleId), isNull(mantSchedules.deletedAt))).for("update").limit(1)
  if (!schedule) return { ok: false as const, message: "Esa pauta ya no existe." }
  const candidates = await candidatesFor(tx, schedule.unit as MantUnit)
  const selected = new Set(input.vehicleIds)
  // Sólo se asigna lo que el actor administra; una selección con equipos de otra
  // faena se rechaza entera en vez de aplicarse a medias.
  const scoped = candidates.filter((candidate) => isWorksiteInScope(scope, candidate.worksiteId))
  if (candidates.some((candidate) => selected.has(candidate.vehicleId) && !isWorksiteInScope(scope, candidate.worksiteId))) {
    return { ok: false as const, message: OTHER_WORKSITE }
  }
  // Un id que no es candidato (inactivo, de otra unidad, sin ficha o inexistente) no se ignora: la selección se rechaza entera.
  const candidateIds = new Set(candidates.map((candidate) => candidate.vehicleId))
  if (input.vehicleIds.some((vehicleId) => !candidateIds.has(vehicleId))) {
    return { ok: false as const, message: NOT_CANDIDATE }
  }
  const assign: AssignCandidate[] = []
  const release: AssignCandidate[] = []
  for (const candidate of scoped) {
    const wanted = selected.has(candidate.vehicleId)
    if (wanted && candidate.scheduleId !== schedule.id) assign.push(candidate)
    else if (!wanted && candidate.scheduleId === schedule.id) release.push(candidate)
  }
  return applyAssignment(tx, actor, schedule, assign, release)
}

/** Lo que el diálogo cambió respecto de lo que mostró al abrirse (UI-PAU-9). */
export interface AssignChangesInput {
  scheduleId: string
  /** Equipos marcados que no tenían esta pauta, con la pauta que mostró la lista (`null` si no tenían ninguna). */
  added: Array<{ vehicleId: string; fromScheduleId: string | null }>
  /** Equipos desmarcados que tenían esta pauta al abrir la lista. */
  removed: string[]
}

/**
 * Aplica sólo los cambios, con comprobación de la pauta esperada. Sigue el mismo orden de bloqueo que
 * `assignEquipmentTx` (pauta → equipos) y escribe en la misma transacción su historial y su auditoría.
 * - Un equipo que se marca y que otra persona ya movió a otra pauta rechaza la operación entera: no se
 *   le quita a esa pauta sin que quien guarda lo haya visto. Pide recargar.
 * - Un equipo que se marca y ya tiene esta pauta no cambia nada.
 * - Un equipo que se desmarca y ya no tiene esta pauta (lo quitó otra persona) se omite: el resultado es el mismo.
 * - Un equipo fuera de la faena de quien guarda, o que ya no puede recibir la pauta, rechaza la operación.
 */
export async function assignEquipmentChanges(actor: MantActor, input: AssignChangesInput): Promise<AssignOutcome> {
  return db.transaction((tx) => assignEquipmentChangesTx(tx, actor, input))
}

export async function assignEquipmentChangesTx(tx: Tx, actor: MantActor, input: AssignChangesInput): Promise<AssignOutcome> {
  const scope = actorEquipmentScope(actor)
  const [schedule] = await tx.select().from(mantSchedules)
    .where(and(eq(mantSchedules.id, input.scheduleId), isNull(mantSchedules.deletedAt))).for("update").limit(1)
  if (!schedule) return { ok: false as const, message: "Esa pauta ya no existe." }
  const added = firstByVehicle(input.added)
  const removed = [...new Set(input.removed)]
  // Orden de bloqueo pauta → equipos: tras bloquear la pauta, se bloquean los perfiles que toca el cambio, en orden de id.
  const touched = [...new Set([...added.map((item) => item.vehicleId), ...removed])].sort()
  if (touched.length) {
    await tx.select({ vehicleId: mantEquipmentProfiles.vehicleId }).from(mantEquipmentProfiles)
      .where(inArray(mantEquipmentProfiles.vehicleId, touched))
      .orderBy(asc(mantEquipmentProfiles.vehicleId))
      .for("update")
  }
  const candidates = await candidatesFor(tx, schedule.unit as MantUnit)
  const byId = new Map(candidates.map((candidate) => [candidate.vehicleId, candidate]))

  const assign: AssignCandidate[] = []
  for (const item of added) {
    const candidate = byId.get(item.vehicleId)
    if (!candidate) return { ok: false as const, message: NOT_CANDIDATE }
    if (!isWorksiteInScope(scope, candidate.worksiteId)) return { ok: false as const, message: OTHER_WORKSITE }
    if (candidate.scheduleId === schedule.id) continue
    if (candidate.scheduleId !== item.fromScheduleId) {
      return {
        ok: false as const,
        message: `${candidate.code} cambió de pauta mientras editabas. Recarga la página para ver la asignación actual y vuelve a marcarlo.`,
      }
    }
    assign.push(candidate)
  }

  const release: AssignCandidate[] = []
  for (const vehicleId of removed) {
    const candidate = byId.get(vehicleId)
    // Ya no puede recibir la pauta (p. ej. quedó inactivo): no es un cambio que esta operación pueda hacer.
    if (!candidate) continue
    if (!isWorksiteInScope(scope, candidate.worksiteId)) return { ok: false as const, message: OTHER_WORKSITE }
    if (candidate.scheduleId === schedule.id) release.push(candidate)
  }
  return applyAssignment(tx, actor, schedule, assign, release)
}

/**
 * Escribe la asignación ya decidida: pauta de los equipos que se agregan o cambian, sin pauta para los que se
 * quitan, un `schedule_change` por equipo y una fila de auditoría. Vale para las dos formas de pedirla.
 */
async function applyAssignment(
  tx: Tx,
  actor: MantActor,
  schedule: { id: string; name: string },
  assign: AssignCandidate[],
  release: AssignCandidate[],
): Promise<AssignOutcome> {
  const now = new Date().toISOString()
  if (assign.length) {
    await tx.update(mantEquipmentProfiles)
      .set({ scheduleId: schedule.id, updatedAt: now, updatedBy: actor.userId })
      .where(inArray(mantEquipmentProfiles.vehicleId, assign.map((item) => item.vehicleId)))
  }
  if (release.length) {
    await tx.update(mantEquipmentProfiles)
      .set({ scheduleId: null, updatedAt: now, updatedBy: actor.userId })
      .where(inArray(mantEquipmentProfiles.vehicleId, release.map((item) => item.vehicleId)))
  }
  for (const item of assign) {
    await writeEquipmentHistory(tx, {
      vehicleId: item.vehicleId, action: "schedule_change", userId: actor.userId,
      summary: scheduleChangeSummary(item.scheduleName, schedule.name),
      changes: { Pauta: { from: item.scheduleName, to: schedule.name } },
    })
  }
  for (const item of release) {
    await writeEquipmentHistory(tx, {
      vehicleId: item.vehicleId, action: "schedule_change", userId: actor.userId,
      summary: scheduleChangeSummary(schedule.name, null),
      changes: { Pauta: { from: schedule.name, to: null } },
    })
  }
  const summary: AssignSummary = {
    added: assign.filter((item) => !item.scheduleId).length,
    moved: assign.filter((item) => item.scheduleId).length,
    removed: release.length,
  }
  if (assign.length || release.length) {
    await recordAudit({
      userId: actor.userId, userEmail: actor.email ?? undefined, action: "update",
      entityType: "mant_schedule_assignment", entityId: schedule.id, entityCode: schedule.name,
      newState: {
        ...summary,
        assigned: assign.map((item) => item.code),
        released: release.map((item) => item.code),
      },
    }, tx)
  }
  const parts = [
    summary.added ? `${summary.added} ${summary.added === 1 ? "equipo asignado" : "equipos asignados"}` : "",
    summary.moved ? `${summary.moved} ${summary.moved === 1 ? "equipo cambió de pauta" : "equipos cambiaron de pauta"}` : "",
    summary.removed ? `${summary.removed} ${summary.removed === 1 ? "equipo quedó sin pauta" : "equipos quedaron sin pauta"}` : "",
  ].filter(Boolean)
  return { ok: true as const, data: summary, message: parts.length ? parts.join(" · ") : "Sin cambios en la asignación." }
}
