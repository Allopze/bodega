import { and, eq, isNull, or } from "drizzle-orm"
import type { Tx } from "@/db"
import { mantDrivers, mantWorkshops, worksites } from "@/db/schema"
import type { WorkOrderEntryPayload } from "@/lib/mantencion/contracts"
import { checkReading } from "@/lib/mantencion/readings"
import type { MantReading, MantUnit } from "@/lib/mantencion/types"
import { UNASSIGNED_OWN_WORKSHOP_NAME } from "@/lib/mantencion/workshops"
import { isValidReason, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { todayInChile } from "@/lib/utils"
import { canActOnWorkOrder, canEditExecution } from "../access"
import {
  accessFactsOf, applyChange, CLIENT_OP_EVENTS, FUTURE_TOLERANCE_MS, refuse, runLocked, type LockedContext,
  type LockedResult, type OtRow,
} from "../core"
import { loadVehicleHistory } from "../../records-create-context"
import { markVehicleInWorkshop } from "../vehicle-status"
import type { WorkOrderActor } from "../types"
import { type Base, assertAct, nowIso } from "./common"

// ── Ingreso a taller ────────────────────────────────────────────────────────

interface EntryFields {
  workshopKind: "interno" | "externo"
  workshopId: string | null
  workshopName: string
  workshopManagerName: string | null
  operatorDriverId: string | null
  operatorName: string | null
  workshopEntryAt: string
  entryOdometer: number | null
  entryHourmeter: number | null
  estimatedDeliveryDate: string
}

/**
 * Lo que el INGRESO necesita del equipo, leído bajo su bloqueo. `unit` es la VIGENTE (perfil o tipo): la OT guarda
 * la unidad sellada al crearla y no manda (OT-15).
 */
interface EntryVehicle {
  vehicleId: string
  unit: MantUnit
  initial: MantReading | null
}

interface EntryOptions {
  vehicle: EntryVehicle
  /** El ingreso ya guardado en la OT: al corregir, taller y conductor sólo se revalidan si cambian (OT-4). */
  previous?: OtRow
  /**
   * Salto de lectura: `true` = confirmado en el PC; `false` = sin confirmar, se rechaza; `null` = el canal no puede
   * confirmarlo (el teléfono: su contrato no tiene el campo), así que se guarda con el salto a la vista.
   */
  jumpConfirmed: boolean | null
  /** Teléfono: una hora adelantada más de la tolerancia se recorta a la del servidor, con constancia (OT-5). */
  clampFuture: boolean
}

interface EntryNotes {
  /** Salto respecto de la última lectura vigente, con su confirmación (`null` = el teléfono no la informa). */
  readingJump: { delta: number; previous: { value: number; date: string; source: string }; confirmed: boolean | null } | null
  /** Hora que el teléfono adelantó y el servidor recortó a ahora. */
  clamped: { field: "entryAt" | "exitAt"; from: string } | null
}

/** La hora del canal, o la del servidor si el teléfono la adelanta más que la tolerancia (OT-5). Lo web se rechaza. */
export function instantOrClamp(
  value: string,
  field: "entryAt" | "exitAt",
  clampFuture: boolean,
  message: string,
): { at: Date; clamped: EntryNotes["clamped"] } {
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) refuse(message, "invalid", field)
  if (at.getTime() <= Date.now() + FUTURE_TOLERANCE_MS) return { at, clamped: null }
  if (!clampFuture) refuse(message, "invalid", field)
  return { at: new Date(), clamped: { field, from: at.toISOString() } }
}

function entryOptionsOf(actor: WorkOrderActor, ctx: LockedContext, readingJumpConfirmed: boolean | undefined, previous?: OtRow): EntryOptions {
  const phone = !!actor.deviceId
  return {
    vehicle: {
      vehicleId: ctx.ot.vehicleId,
      unit: ctx.vehicle?.unit ?? ctx.ot.equipmentSnapshot.unit,
      initial: ctx.vehicle?.initial ?? null,
    },
    previous,
    // El teléfono no manda la confirmación; la web la exige (`readingJumpConfirmed`).
    jumpConfirmed: phone ? null : readingJumpConfirmed === true,
    clampFuture: phone,
  }
}

const notesChangeSet = (notes: EntryNotes): Record<string, unknown> => ({
  ...(notes.readingJump ? { readingJump: notes.readingJump } : {}),
  ...(notes.clamped ? { clamped: notes.clamped } : {}),
})

/**
 * El taller del ingreso (snapshot). Un taller del catálogo debe ser activo y del MISMO tipo que declara el ingreso: la base
 * lo exige también (FK compuesta `(workshop_id, workshop_kind)`), aquí se dice con un mensaje legible.
 *
 * - Externo: obligatorio.
 * - Propio con `workshopId`: un taller propio del catálogo (de la faena que sea: un equipo de una faena puede ir al taller
 *   de otra, y eso NO cambia la faena de ejecución de la OT). Guarda su id y su nombre.
 * - Propio sin `workshopId` (`null`): «Sin taller (en la faena)», o una app anterior a los talleres propios. El servidor
 *   NO adivina un taller: guarda el texto de siempre, que la pantalla muestra como «sin taller asignado».
 */
async function resolveWorkshop(
  tx: Tx,
  entry: WorkOrderEntryPayload,
  previous: OtRow | undefined,
): Promise<{ id: string | null; name: string }> {
  const { workshopKind: kind, workshopId } = entry
  if (kind === "externo" && !workshopId) refuse("Elige el taller externo.", "invalid", "workshopId")
  if (!workshopId) return { id: null, name: UNASSIGNED_OWN_WORKSHOP_NAME }
  if (previous && previous.workshopKind === kind && previous.workshopId === workshopId && previous.workshopName) {
    return { id: workshopId, name: previous.workshopName }
  }
  // Un taller elegido de nuevo tiene que estar activo y, si es propio de una faena, con la faena activa: lo mismo que ofrecen
  // los formularios (`isOwnWorkshopOffered`), para que un teléfono con el catálogo viejo no elija el de una faena que cerró.
  const [workshop] = await tx
    .select({ id: mantWorkshops.id, name: mantWorkshops.name })
    .from(mantWorkshops)
    .leftJoin(worksites, eq(worksites.id, mantWorkshops.worksiteId))
    .where(and(
      eq(mantWorkshops.id, workshopId),
      eq(mantWorkshops.kind, kind),
      eq(mantWorkshops.isActive, true),
      or(isNull(mantWorkshops.worksiteId), eq(worksites.isActive, true)),
    ))
    .limit(1)
  if (!workshop) {
    const which = kind === "interno" ? "Ese taller propio" : "Ese taller"
    refuse(`${which} ya no está disponible. Actualiza y vuelve a elegirlo.`, "invalid", "workshopId")
  }
  return { id: workshop.id, name: workshop.name }
}

/**
 * Valida el INGRESO A TALLER y resuelve los nombres (snapshot) del taller y del operador.
 * La lectura sigue la misma regla que los registros (EQ-2): contra la historia vigente del equipo, no baja de la
 * última lectura ni pasa la siguiente, y un salto exige confirmación explícita (salvo el teléfono, ver `EntryOptions`).
 */
async function resolveEntry(tx: Tx, ot: OtRow, entry: WorkOrderEntryPayload, opts: EntryOptions): Promise<{ fields: EntryFields; notes: EntryNotes }> {
  const { unit } = opts.vehicle
  // La lectura que vale es la de la unidad VIGENTE del equipo: km → odómetro, h → horómetro.
  const reading = unit === "km" ? entry.odometer : entry.hourmeter
  const readingField = unit === "km" ? "odometer" : "hourmeter"
  if (reading === null || reading === undefined) {
    refuse(unit === "km" ? "Falta el kilometraje de ingreso." : "Faltan las horas del horómetro de ingreso.", "invalid", readingField)
  }
  const clock = instantOrClamp(entry.entryAt, "entryAt", opts.clampFuture, "La fecha y hora de ingreso no pueden ser futuras.")
  const entryAt = clock.at
  if (entry.estimatedDeliveryDate < todayInChile(entryAt)) {
    refuse("La fecha estimada de entrega no puede ser anterior al ingreso.", "invalid", "estimatedDeliveryDate")
  }

  // EQ-2: la lectura de ingreso sigue la regla de los registros (retroceso, salto y confirmación).
  const history = await loadVehicleHistory(tx, opts.vehicle.vehicleId)
  const check = checkReading({
    value: reading, workDate: todayInChile(entryAt), unit, readings: history.readings, initial: opts.vehicle.initial,
  })
  if (!check.ok) refuse(check.message, "invalid", readingField)
  let readingJump: EntryNotes["readingJump"] = null
  if (check.jump && check.previous) {
    if (opts.jumpConfirmed === false) refuse(`${check.jump.question} Confírmalo para registrar el ingreso.`, "invalid", readingField)
    readingJump = {
      delta: check.jump.delta,
      previous: { value: check.previous.value, date: check.previous.date, source: check.previous.source },
      confirmed: opts.jumpConfirmed,
    }
  }

  // OT-4: taller y conductor sólo se revalidan si la corrección los cambia; si no, un taller o un conductor ya dado de baja
  // dejaba corregir la lectura sin poder hacerlo. Vale también para un taller propio desactivado.
  const previous = opts.previous
  const workshop = await resolveWorkshop(tx, entry, previous)

  let operatorName = entry.operatorName?.trim() || null
  if (entry.operatorDriverId) {
    if (previous && previous.operatorDriverId === entry.operatorDriverId) {
      operatorName = previous.operatorName
    } else {
      const [driver] = await tx
        .select({ name: mantDrivers.name })
        .from(mantDrivers)
        .where(and(eq(mantDrivers.id, entry.operatorDriverId), eq(mantDrivers.isActive, true)))
        .limit(1)
      if (!driver) refuse("Ese operador ya no está disponible. Actualiza y vuelve a elegirlo.", "invalid", "operatorDriverId")
      operatorName = driver.name
    }
  }

  return {
    fields: {
      workshopKind: entry.workshopKind,
      workshopId: workshop.id,
      workshopName: workshop.name,
      workshopManagerName: entry.workshopManagerName?.trim() || null,
      operatorDriverId: entry.operatorDriverId,
      operatorName,
      workshopEntryAt: entryAt.toISOString(),
      entryOdometer: unit === "km" ? reading : null,
      entryHourmeter: unit === "h" ? reading : null,
      estimatedDeliveryDate: entry.estimatedDeliveryDate,
    },
    notes: { readingJump, clamped: clock.clamped },
  }
}

/** «Ingreso a taller»: asignada → en_ejecucion. El equipo pasa a `mantencion` sólo si hoy está `operativo`. */
export async function startWorkOrder(
  actor: WorkOrderActor,
  input: Base & { entry: WorkOrderEntryPayload; readingJumpConfirmed?: boolean },
): Promise<LockedResult> {
  return runLocked(actor, { ...input, clientOpTypes: CLIENT_OP_EVENTS.start }, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "start"))
    const { fields, notes } = await resolveEntry(ctx.tx, ctx.ot, input.entry, entryOptionsOf(actor, ctx, input.readingJumpConfirmed))
    const row = await applyChange(ctx, {
      status: "en_ejecucion",
      ...fields,
      startedByUserId: actor.userId,
      startedAt: nowIso(),
    }, [{ type: "started", changeSet: { ...fields, ...notesChangeSet(notes) }, clientOpId: input.clientOpId }])
    await markVehicleInWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, actorUserId: actor.userId })
    return { row }
  })
}

const ENTRY_KEYS = [
  "workshopKind", "workshopId", "workshopName", "workshopManagerName", "operatorDriverId", "operatorName",
  "workshopEntryAt", "entryOdometer", "entryHourmeter",
] as const satisfies ReadonlyArray<keyof EntryFields>

/** Corrige el ingreso ya registrado. La fecha estimada tiene su propia acción (lleva motivo e historial). */
export async function updateWorkOrderEntry(
  actor: WorkOrderActor,
  input: Base & { entry: WorkOrderEntryPayload; readingJumpConfirmed?: boolean },
): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canEditExecution(actor, accessFactsOf(ctx)))
    if (input.entry.estimatedDeliveryDate !== ctx.ot.estimatedDeliveryDate) {
      refuse("Para cambiar la fecha estimada de entrega usa «Cambiar fecha estimada»: lleva un motivo y queda en el historial.", "invalid", "estimatedDeliveryDate")
    }
    const { fields, notes } = await resolveEntry(ctx.tx, ctx.ot, input.entry, entryOptionsOf(actor, ctx, input.readingJumpConfirmed, ctx.ot))
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    for (const key of ENTRY_KEYS) {
      const previous = ctx.ot[key]
      const next = fields[key]
      const same = key === "workshopEntryAt" ? new Date(previous as string).getTime() === new Date(next as string).getTime() : previous === next
      if (!same) { before[key] = previous; after[key] = next }
    }
    if (Object.keys(after).length === 0) return { row: ctx.ot }
    const { estimatedDeliveryDate: _unchanged, ...patch } = fields
    const row = await applyChange(ctx, patch, [{ type: "entry_updated", changeSet: { before, after, ...notesChangeSet(notes) }, clientOpId: input.clientOpId }])
    return { row }
  })
}

/** Cambia la «Fec. estimada entrega» de una OT en taller: motivo obligatorio y queda `{from, to}` en el historial. */
export async function changeWorkOrderEstimate(
  actor: WorkOrderActor,
  input: Base & { estimatedDeliveryDate: string; reason: string | null },
): Promise<LockedResult> {
  return runLocked(actor, { ...input, clientOpTypes: CLIENT_OP_EVENTS.estimate }, async (ctx) => {
    assertAct(canEditExecution(actor, accessFactsOf(ctx)))
    const current = ctx.ot.estimatedDeliveryDate
    if (current === input.estimatedDeliveryDate) {
      // APP-3: sin cambio, la operación del teléfono igual deja su evento con el `client_op_id`. Sin él, un reenvío
      // tardío (la respuesta se perdió) no lo reconoce y vuelve a poner la fecha que la jefatura ya cambió.
      if (!input.clientOpId) return { row: ctx.ot }
      const row = await applyChange(ctx, {}, [{
        type: "estimate_changed", changeSet: { from: current, to: current, unchanged: true }, clientOpId: input.clientOpId,
      }])
      return { row }
    }
    const entryDay = ctx.ot.workshopEntryAt ? todayInChile(ctx.ot.workshopEntryAt) : null
    if (entryDay && input.estimatedDeliveryDate < entryDay) {
      refuse("La fecha estimada de entrega no puede ser anterior al ingreso.", "invalid", "estimatedDeliveryDate")
    }
    const reason = (input.reason ?? "").trim()
    if (!isValidReason(reason)) refuse(`Cuenta por qué cambia la fecha estimada (al menos ${REASON_MIN_LENGTH} caracteres).`, "invalid", "reason")
    const row = await applyChange(ctx, { estimatedDeliveryDate: input.estimatedDeliveryDate }, [
      { type: "estimate_changed", reason, changeSet: { from: current, to: input.estimatedDeliveryDate }, clientOpId: input.clientOpId },
    ])
    return { row }
  })
}
