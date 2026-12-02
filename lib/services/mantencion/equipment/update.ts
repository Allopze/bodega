/** Edición de la ficha y de la pauta («Editar mantención»): applyUpdate y updateEquipmentPlanTx. */

import { eq, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles } from "@/db/schema"
import { USE_TRANSFER_MESSAGE } from "@/lib/services/fleet-transfers"
import { recordAudit } from "@/lib/audit"
import { isValidReason, reasonRequiredMessage } from "@/lib/validation/reason-thresholds"
import { EQUIPMENT_OUT_OF_SCOPE, actorEquipmentScope, isWorksiteInScope } from "../access"
import { EQUIPMENT_FIELD_LABELS, diffEquipmentFields, summarizeChanges, writeEquipmentHistory, type EquipmentFields, type MantActor } from "../equipment-history"
import { equipmentFailure, loadEquipmentCurrent, loadScheduleCatalog, resolveEquipmentPlan, resolvePriorPreventive, type EquipmentCurrent, type EquipmentPlanInput, type EquipmentResult, type ResolvedEquipment } from "../equipment-resolve"
import { maintenanceUnitOfMeter } from "@/lib/mantencion/padron-identity"
import { getCurrentScheduleSnapshots } from "../schedule-versions"
import { mantEquipmentFeatureLabels, parseMantEquipmentFeatures } from "@/lib/mantencion/features"
import { todayInChile } from "@/lib/utils"
import { auditState } from "./shared"
import { type EquipmentStatusInput, applyReactivate, applyRetire } from "./status"

function historyActionFor(changes: Record<string, unknown>): "update" | "schedule_change" | "initial_reading" {
  const keys = Object.keys(changes)
  if (keys.length === 1 && keys[0] === "Pauta") return "schedule_change"
  if (keys.length > 0 && keys.every((key) => key === "Lectura inicial" || key === "Fecha de la lectura inicial")) return "initial_reading"
  return "update"
}

/** Resumen del historial de una asignación de pauta (la comparten edición y asignación masiva). */
export function scheduleChangeSummary(before: string | null, after: string | null): string {
  if (after && before) return `Pauta asignada: «${after}» (antes «${before}»)`
  if (after) return `Pauta asignada: «${after}»`
  return `Pauta quitada: «${before ?? ""}»`
}

/** Aplica los cambios de ficha de un equipo existente; devuelve si hubo alguno. */
export async function applyUpdate(
  tx: Tx,
  actor: MantActor,
  current: EquipmentCurrent,
  resolved: ResolvedEquipment,
  origin: "update" | "import",
): Promise<boolean> {
  // Modelo y año: una celda vacía de la planilla no borra el dato que el equipo ya tiene; un valor nuevo sí reemplaza.
  // Se resuelven ANTES de comparar: el diff, el historial y la auditoría sólo registran lo que de verdad se escribe.
  const model = resolved.model || current.fields.model
  const year = resolved.year ?? current.fields.year
  const fields: EquipmentFields = { ...resolved.fields, model, year }
  const changes = diffEquipmentFields(current.fields, fields)
  if (Object.keys(changes).length === 0) return false
  if (!resolved.worksite.id) throw new Error("La faena del equipo no se resolvió.")
  // Red de seguridad: la validación de filas ya rechaza un cambio de faena; si uno llegara hasta aquí, no se escribe.
  if (EQUIPMENT_FIELD_LABELS.worksite in changes) throw new Error(USE_TRANSFER_MESSAGE)
  const now = new Date().toISOString()
  // El medidor de Combustible sólo se reescribe si cambia la unidad DEL TIPO (tipo anterior frente al nuevo), como antes.
  // La unidad de Mantención del equipo va en su perfil y esto no la toca: un camión en horas con tipo de odómetro
  // no debe disparar aquí una escritura de Combustible en cada importación.
  const [previousType] = await tx.select({ meterType: fuelEquipmentTypes.defaultMeterType }).from(fuelEquipmentTypes)
    .where(eq(fuelEquipmentTypes.id, current.equipmentTypeId)).limit(1)
  const typeUnitChanged = maintenanceUnitOfMeter(previousType?.meterType ?? "none") !== resolved.type.unit
  const unitChanged = resolved.unit !== current.unit
  await tx.update(fuelVehicles).set({
    code: resolved.code,
    plate: resolved.plate,
    type: resolved.type.slug,
    equipmentTypeId: resolved.type.id,
    brand: resolved.brand.name,
    model,
    year,
    // La faena no se escribe: sólo cambia por traslado (la planilla ya rechaza la fila que la cambia).
    // Cambiar a un tipo de otra unidad (sólo posible sin registros) lleva sus defaults de medidor.
    ...(typeUnitChanged ? { meterType: resolved.type.meterType, performanceUnit: resolved.type.performanceUnit } : {}),
    updatedAt: now,
  }).where(eq(fuelVehicles.id, current.vehicleId))
  await tx.update(mantEquipmentProfiles).set({
    brandId: resolved.brand.id,
    scheduleId: resolved.schedule?.id ?? null,
    initialReading: resolved.initialReading,
    initialReadingDate: resolved.initialReadingDate,
    noPlate: resolved.noPlate,
    // Con un cambio de unidad, el perfil sube su `updated_at` (la ETag del historial de la app del mecánico lo usa).
    ...(unitChanged ? { unit: resolved.unit } : {}),
    updatedAt: now,
    updatedBy: actor.userId,
  }).where(eq(mantEquipmentProfiles.vehicleId, current.vehicleId))
  const action = origin === "import" ? "import" : historyActionFor(changes)
  await writeEquipmentHistory(tx, {
    vehicleId: current.vehicleId,
    action,
    summary: action === "schedule_change"
      ? scheduleChangeSummary(current.fields.schedule, resolved.fields.schedule)
      : `${origin === "import" ? "Actualizado por importación" : "Editado"} · ${summarizeChanges(changes)}`,
    changes,
    userId: actor.userId,
  })
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.email ?? undefined,
    action: "update",
    entityType: "mant_equipment",
    entityId: current.vehicleId,
    entityCode: resolved.code,
    oldState: auditState(current.fields),
    newState: auditState(fields),
    worksiteId: resolved.worksite.id,
  }, tx)
  return true
}

/**
 * «Editar mantención»: la pauta, la lectura inicial, la preventiva declarada anterior a la
 * plataforma y, si cambia, el estado (activo / dado de baja), en una sola transacción: un error en
 * cualquier parte no deja la ficha a medias. La identidad del equipo no se toca aquí: se edita en el
 * padrón (`resolveFleetIdentity`). Quien llama exige `mant:equipment:manage` (jefatura de
 * mantención y administración).
 */
export async function updateEquipmentPlan(
  actor: MantActor,
  vehicleId: string,
  input: EquipmentPlanInput,
  status: EquipmentStatusInput,
): Promise<EquipmentResult<{ changed: boolean }>> {
  return db.transaction((tx) => updateEquipmentPlanTx(tx, actor, vehicleId, input, status))
}

/** `updateEquipmentPlan` dentro de la transacción de quien llama (el cargador de la planilla de Trinorma). */
export async function updateEquipmentPlanTx(
  tx: Tx,
  actor: MantActor,
  vehicleId: string,
  input: EquipmentPlanInput,
  status: EquipmentStatusInput,
): Promise<EquipmentResult<{ changed: boolean }>> {
  const scope = actorEquipmentScope(actor)
  const current = await loadEquipmentCurrent(tx, vehicleId)
  if (!current) return equipmentFailure({}, "Ese equipo no existe en la mantención.")
  if (!isWorksiteInScope(scope, current.worksiteId)) return equipmentFailure({}, EQUIPMENT_OUT_OF_SCOPE)
  if (!status.active && current.active && !isValidReason(status.retiredReason)) {
    return equipmentFailure({ retiredReason: reasonRequiredMessage("el motivo de la baja") })
  }
  // Edición concurrente: si la ficha cambió después de abrir el formulario (otra persona o la carga de
  // la planilla), no se guarda; un formulario viejo borraría lo que se cargó entretanto.
  // El sello se compara como instante y en SQL, no como texto (el formato cambia según cómo se lea:
  // select directo o consulta relacional por JSON), y con la ficha bloqueada hasta el final.
  if (input.expectedUpdatedAt) {
    const [token] = await tx
      .select({ matches: sql<boolean>`${mantEquipmentProfiles.updatedAt} = ${input.expectedUpdatedAt}::timestamptz` })
      .from(mantEquipmentProfiles)
      .where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
      .for("update")
    if (!token?.matches) {
      return equipmentFailure({}, "La ficha cambió mientras la editabas. Recarga la página y vuelve a intentarlo.")
    }
  }
  // Características (2026-12): `undefined` = no vienen en esta edición; una lista validada reemplaza la guardada.
  let features = current.features
  if (input.features !== undefined) {
    const parsed = parseMantEquipmentFeatures(input.features)
    if (!parsed.ok) return equipmentFailure({ features: parsed.message })
    features = parsed.features
  }
  const today = todayInChile()
  // Con una declaración nueva en la entrada, ésa se valida contra la lectura (abajo); sin ella, la
  // lectura se valida contra la declaración guardada.
  const plan = resolveEquipmentPlan(await loadScheduleCatalog(tx), input, current.unit, current, { today, checkStoredPrior: input.priorPreventive === undefined })
  if (Object.keys(plan.errors).length > 0) return equipmentFailure(plan.errors)

  const { schedule, initialReading, initialReadingDate } = plan.value
  // Preventiva declarada: se valida contra la lectura inicial y la pauta que quedan guardadas.
  let prior = {
    date: current.fields.priorPreventiveDate ?? null,
    reading: current.fields.priorPreventiveReading ?? null,
    intervalValue: current.fields.priorPreventiveInterval ?? null,
    milestone: current.fields.priorPreventiveMilestone ?? null,
    evidence: current.fields.priorPreventiveEvidence ?? null,
    declaredBy: current.priorPreventiveDeclaredBy,
    source: current.priorPreventiveSource,
  }
  if (input.priorPreventive !== undefined) {
    const published = schedule ? (await getCurrentScheduleSnapshots([schedule.id], tx))[0] : undefined
    const intervals = published?.intervals ?? []
    const empty = { date: null, reading: null, intervalValue: null, milestone: null, evidence: null }
    // La declaración que no cambió y sigue sin hito (por confirmar) no obliga a resolverlo al guardar otra cosa de la ficha (UI-PAN-6).
    const sent = input.priorPreventive
    const sameAsStored = !!sent && prior.date !== null && sent.date === prior.date && sent.reading === prior.reading && sent.intervalValue === prior.intervalValue && (sent.evidence?.trim() ?? "") === prior.evidence
    const resolved = resolvePriorPreventive(input.priorPreventive ?? empty, {
      initialReading, initialReadingDate, hasSchedule: !!schedule, intervals, storedInterval: prior.intervalValue, firstActiveRecord: current.firstActiveRecord, unit: current.unit,
      cyclic: published?.cyclic === true, allowMissingMilestone: (sameAsStored && prior.milestone === null) || sent?.allowMissingMilestone === true,
    }, today)
    if (Object.keys(resolved.errors).length > 0) return equipmentFailure(resolved.errors)
    const value = resolved.value
    // La misma declaración vuelve con cada guardado del formulario: si no cambió, se conserva quién la
    // declaró y de dónde salió (si no, editar la pauta pisaría al Jefe y a la planilla con quien guardó).
    const unchanged = value !== null
      && value.date === prior.date && value.reading === prior.reading
      && value.intervalValue === prior.intervalValue && value.milestone === prior.milestone && value.evidence === prior.evidence
    prior = !value
      ? { date: null, reading: null, intervalValue: null, milestone: null, evidence: null, declaredBy: null, source: null }
      : unchanged
        ? { ...value, declaredBy: prior.declaredBy, source: prior.source }
        : { ...value, declaredBy: input.priorPreventive?.declaredBy ?? actor.userId, source: input.priorPreventive?.source?.trim() || "Editar mantención" }
  }
  const fields: EquipmentFields = {
    ...current.fields,
    schedule: schedule?.name ?? null,
    features: mantEquipmentFeatureLabels(features) || null,
    initialReading,
    initialReadingDate,
    priorPreventiveDate: prior.date,
    priorPreventiveReading: prior.reading,
    priorPreventiveInterval: prior.intervalValue,
    priorPreventiveMilestone: prior.milestone,
    priorPreventiveEvidence: prior.evidence,
  }
  const changes = diffEquipmentFields(current.fields, fields)
  const edited = Object.keys(changes).length > 0
  if (edited) {
    const priorChanged = Object.keys(changes).some((label) => label.includes("preventiva declarada"))
    await tx.update(mantEquipmentProfiles).set({
      scheduleId: schedule?.id ?? null,
      features,
      initialReading,
      initialReadingDate,
      priorPreventiveDate: prior.date,
      priorPreventiveReading: prior.reading,
      priorPreventiveInterval: prior.intervalValue,
      priorPreventiveMilestone: prior.milestone,
      priorPreventiveEvidence: prior.evidence,
      priorPreventiveDeclaredBy: prior.declaredBy,
      priorPreventiveSource: prior.source,
      updatedAt: new Date().toISOString(),
      updatedBy: actor.userId,
    }).where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
    const action = historyActionFor(changes)
    // La bitácora dice quién la declaró y de dónde salió; quién la cargó es `userId`.
    const origin = priorChanged && prior.date ? ` · Declarada, anterior a la plataforma (fuente: ${prior.source})` : ""
    await writeEquipmentHistory(tx, {
      vehicleId,
      action,
      summary: action === "schedule_change"
        ? scheduleChangeSummary(current.fields.schedule, fields.schedule)
        : `Editado · ${summarizeChanges(changes)}${origin}`,
      changes,
      userId: actor.userId,
    })
    await recordAudit({
      userId: actor.userId,
      userEmail: actor.email ?? undefined,
      action: "update",
      entityType: "mant_equipment",
      entityId: vehicleId,
      entityCode: current.fields.code,
      oldState: { ...auditState(current.fields), priorPreventiveDeclaredBy: current.priorPreventiveDeclaredBy, priorPreventiveSource: current.priorPreventiveSource },
      newState: { ...auditState(fields), priorPreventiveDeclaredBy: prior.declaredBy, priorPreventiveSource: prior.source },
      reason: priorChanged && prior.source ? `Preventiva declarada anterior a la plataforma · fuente: ${prior.source}` : undefined,
      worksiteId: current.worksiteId,
    }, tx)
  }
  let statusChanged = false
  if (!status.active && current.active) {
    await applyRetire(tx, actor, vehicleId, current.fields.code, status.retiredReason.trim())
    statusChanged = true
  } else if (status.active && !current.active) {
    await applyReactivate(tx, actor, vehicleId, current.fields.code)
    statusChanged = true
  }
  const changed = edited || statusChanged
  return { ok: true as const, data: { changed }, message: changed ? `Cambios guardados en ${current.fields.code}.` : "No había cambios que guardar." }
}
