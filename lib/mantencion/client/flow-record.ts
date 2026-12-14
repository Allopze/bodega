import { MANT_RECORD_RULES_VERSION, MANT_SIN_OT_MESSAGE, syncRecordSchema, type CorrectionSeed, type SyncCorrectiveRecord, type SyncPreventiveRecord, type SyncRecord } from "../contracts"
import { MANT_EQUIPMENT_FEATURES } from "../features"
import { checklistFor } from "../schedule"
import type { MantItemValue, MantPhotoKind, MantScheduleSnapshot } from "../types"
import type { FleetRow } from "./fleet-view"
import { draftPhotoIds, newDraft, partStockFields, stepsFor, type FlowDraft, type FlowStep } from "./flow-types"
import { analyzeLecture, invalidPart, oilLitersOf, partQuantityMessage, parseQuantity, partsFilled } from "./flow-validate"
import { getPhoto } from "./photo-store"
import type { QueueRecordItem, RecordSummary } from "./types"

/** Lo que hace falta del momento de firmar. */
export interface SignInput {
  row: FleetRow
  deviceId: string
  appVersion: string
  /** ISO de cuando se perdió la señal; `null` si se firma con señal. */
  offlineSince: string | null
  now: Date
}

export type BuiltRecord =
  | { ok: true; payload: SyncRecord; summary: RecordSummary; photoIds: string[] }
  | { ok: false; message: string }

function photoList(draft: FlowDraft): Array<{ id: string; kind: MantPhotoKind }> {
  if (draft.kind === "P") {
    const list: Array<{ id: string; kind: MantPhotoKind }> = []
    if (draft.photos.filtros) list.push({ id: draft.photos.filtros, kind: "filtros" })
    if (draft.photos.sticker) list.push({ id: draft.photos.sticker, kind: "sticker" })
    return list
  }
  return draft.photos.correctiva.map((id) => ({ id, kind: "correctiva" as const }))
}

/**
 * Convierte el borrador firmado en el registro del contrato y lo valida con el
 * MISMO esquema del servidor antes de encolarlo: lo que no pasa aquí no se
 * guarda como «pendiente» para que el servidor lo rechace horas después.
 */
/**
 * El primer problema del registro, en español. zod dice «Too big: expected string to have <=2000 characters» en inglés: el
 * mecánico no sabe qué corregir. Un texto de más se dice así, sin cifras (los límites están en la pantalla, UI-APP-18).
 */
export function firstIssueMessage(issues: ReadonlyArray<{ code: string; message: string }>): string {
  const issue = issues[0]
  if (!issue) return "El registro está incompleto."
  if (issue.code === "too_big") return "Un texto es demasiado largo: acórtalo."
  return issue.message
}

export function buildRecord(draft: FlowDraft, input: SignInput): BuiltRecord {
  const { row } = input
  // Toda preventiva y correctiva va dentro de una OT asignada (Trinorma 2026-12): sin ella no se firma, aunque el borrador venga
  // de antes. El servidor lo exige igual a las apps con `appRulesVersion`.
  if (!draft.workOrderId) return { ok: false, message: MANT_SIN_OT_MESSAGE }
  const analysis = analyzeLecture(draft, row)
  const reading = analysis.value
  if (reading === null) return { ok: false, message: "Falta la lectura del equipo." }

  const common = {
    id: draft.id,
    vehicleId: row.eq.id,
    reading,
    workDate: draft.workDate,
    signedAt: input.now.toISOString(),
    offlineSince: input.offlineSince,
    deviceId: input.deviceId,
    appVersion: input.appVersion.slice(0, 40),
    appRulesVersion: MANT_RECORD_RULES_VERSION,
    readingJumpConfirmed: analysis.jump !== null && draft.ackJump?.reading === reading && draft.ackJump.workDate === draft.workDate,
    duplicateConfirmed: analysis.duplicate !== null && draft.ackDuplicate === analysis.duplicate.id,
    correctsRecordId: draft.correctsRecordId,
    photos: photoList(draft),
    workOrderId: draft.workOrderId,
  }

  let candidate: SyncPreventiveRecord | SyncCorrectiveRecord
  if (draft.kind === "P") {
    const schedule = draft.schedule
    if (!schedule || draft.intervalValue === null || draft.suggestedIntervalValue === null) return { ok: false, message: "Falta la pauta del equipo." }
    candidate = {
      ...common,
      kind: "P",
      scheduleId: schedule.id,
      scheduleVersion: schedule.version,
      intervalValue: draft.intervalValue,
      suggestedIntervalValue: draft.suggestedIntervalValue,
      // El salto de jefatura siempre lleva su motivo (10+ caracteres), aunque su servicio coincida con el sugerido.
      manualScheduleReason: draft.skipNext || draft.intervalValue !== draft.suggestedIntervalValue ? draft.intervalReason.trim() : null,
      ...(draft.milestone !== null ? { milestone: draft.milestone } : {}),
      ...(draft.dueMilestone !== null ? { dueMilestone: draft.dueMilestone } : {}),
      // Las características congeladas (2026-12). Sin ellas (un borrador anterior a este campo) no se mandan, y el servidor arma
      // el checklist con TODAS: el checklist de este borrador es el de todas, así los dos lados coinciden.
      ...(draft.features ? { features: draft.features } : {}),
      items: draft.checklist.map((item) => {
        const value = (draft.marks[item.key] ?? "R") as MantItemValue
        return { itemKey: item.key, value, reason: value === "NR" ? (draft.reasons[item.key] ?? "").trim() : null }
      }),
      notes: draft.notes.trim(),
    }
  } else {
    // Con OT manda la OT: nunca «queda en taller» ni Nº de OT en papel (el servidor rechaza esa mezcla con 422).
    const linked = draft.workOrderId !== null
    const inWorkshop = !linked && draft.inWorkshop === true
    // Una línea con repuesto y sin cantidad no se envía: el esquema contestaría «Too small» en inglés.
    for (const job of draft.jobs) {
      const incomplete = job.noParts ? null : invalidPart(job)
      if (incomplete) return { ok: false, message: partQuantityMessage(incomplete) }
    }
    candidate = {
      ...common,
      kind: "C",
      jobs: draft.jobs.map((job) => ({
        workTypeId: job.workTypeId,
        hours: job.hours,
        noParts: job.noParts,
        parts: job.noParts ? [] : partsFilled(job).map((part) => ({ quantity: parseQuantity(part.quantity), description: part.description.trim(), ...partStockFields(part) })),
      })),
      oilIds: draft.noOilChange ? [] : draft.oilIds,
      noOilChange: draft.noOilChange,
      // Un evento por componente, con sus litros (2026-12-11). La validación del paso ya exige litros válidos en cada uno.
      oilChanges: draft.noOilChange ? [] : draft.oilIds.map((oilId) => ({ oilId, liters: oilLitersOf(draft, oilId) ?? 0 })),
      executor: draft.executorKind === "yo"
        ? { kind: "yo" }
        : draft.executorKind === "otro_mecanico"
          ? { kind: "otro_mecanico", userId: draft.executorUserId }
          : { kind: "externo", workshopId: draft.executorWorkshopId },
      description: draft.description.trim(),
      inWorkshop,
      workshopEntryDate: inWorkshop ? draft.workshopEntryDate : null,
      workshopReason: inWorkshop ? draft.workshopReason.trim() : null,
      workOrder: linked ? null : draft.workOrder.trim() || null,
      // El conductor ya no se pregunta (2026-12-11): un borrador viejo que lo traía no lo envía.
      driverIds: [],
    }
  }

  const parsed = syncRecordSchema.safeParse(candidate)
  if (!parsed.success) return { ok: false, message: firstIssueMessage(parsed.error.issues) }
  return {
    ok: true,
    payload: parsed.data,
    photoIds: parsed.data.photos.map((photo) => photo.id),
    summary: {
      kind: draft.kind,
      vehicleId: row.eq.id,
      equipmentCode: row.eq.code,
      equipmentPlate: row.eq.plate,
      unit: row.eq.unit,
      intervalValue: draft.kind === "P" ? draft.intervalValue : null,
      // Con la cadena sin resolver el servidor lo deja por confirmar: localmente tampoco se supone un hito.
      milestone: draft.kind === "P" && analysis.milestone && analysis.milestone.mode !== "sin_resolver" ? draft.milestone : null,
      workDate: draft.workDate,
      reading,
      inWorkshop: candidate.kind === "C" && candidate.inWorkshop,
      workshopEntryDate: candidate.kind === "C" ? candidate.workshopEntryDate : null,
    },
  }
}

/** A qué paso lleva un rechazo, según el campo que señaló el servidor. */
export function stepForRejection(field: string | null): FlowStep {
  if (!field) return "revisar"
  if (/^(reading|workDate|vehicleId|interval|schedule|manualSchedule|milestone|dueMilestone)/.test(field)) return "lectura"
  if (/^(items|notes|photos)/.test(field)) return field.startsWith("items") ? "pauta" : "fotos"
  if (/^(workType|oil|executor|description|parts|hours|inWorkshop|workshop|workOrder|driver)/.test(field)) return "trabajo"
  return "revisar"
}

/** Quita de un borrador las fotos cuyo blob ya no está en el teléfono (APP4-7). Las demás se quedan tal cual. */
export async function dropMissingPhotos(draft: FlowDraft): Promise<FlowDraft> {
  const missing = new Set<string>()
  for (const id of draftPhotoIds(draft)) {
    if (!(await getPhoto(id))) missing.add(id)
  }
  if (missing.size === 0) return draft
  const keep = (id: string | null): string | null => (id && !missing.has(id) ? id : null)
  return {
    ...draft,
    photos: {
      filtros: keep(draft.photos.filtros),
      sticker: keep(draft.photos.sticker),
      correctiva: draft.photos.correctiva.filter((id) => !missing.has(id)),
    },
  }
}

/**
 * Lo que hace falta de un registro para volver a armar su borrador: el de un envío rechazado (`SyncRecord` completo, con sus fotos) o el
 * de un registro anulado que baja con el catálogo (`CorrectionSeed`, sin fotos). Sólo los campos que el borrador lee.
 */
type RestorablePreventive = Pick<SyncPreventiveRecord, "kind" | "reading" | "workDate" | "correctsRecordId" | "workOrderId" | "readingJumpConfirmed" | "scheduleId" | "intervalValue" | "milestone" | "manualScheduleReason" | "features" | "items" | "notes" | "photos">
type RestorableCorrective = Pick<SyncCorrectiveRecord, "kind" | "reading" | "workDate" | "correctsRecordId" | "workOrderId" | "readingJumpConfirmed" | "jobs" | "oilIds" | "noOilChange" | "oilChanges" | "executor" | "description" | "inWorkshop" | "workshopEntryDate" | "workshopReason" | "workOrder" | "driverIds" | "photos">
type Restorable = RestorablePreventive | RestorableCorrective

/** El borrador de `source`, parado en Revisar: lo que el rechazado o el anulado tenían, con las fotos que `source.photos` nombre. */
function draftFromRestorable(
  source: Restorable,
  input: { userId: string; replacesQueueId: string | null },
  row: FleetRow,
  now: Date,
  schedules: readonly MantScheduleSnapshot[],
): FlowDraft {
  const payload = source
  // La pauta con que se firmó (puede no ser la del equipo): se retoma esa, no la propia, para que el reenvío diga lo mismo.
  const signed = payload.kind === "P" ? schedules.find((entry) => entry.id === payload.scheduleId) : undefined
  const schedule = signed ?? row.schedule
  const base = newDraft({ userId: input.userId, kind: payload.kind, vehicleId: row.eq.id, schedule, now })
  const draft: FlowDraft = {
    ...base,
    readingText: String(payload.reading),
    workDate: payload.workDate,
    correctsRecordId: payload.correctsRecordId,
    workOrderId: payload.workOrderId ?? null,
    replacesQueueId: input.replacesQueueId,
    ackJump: payload.readingJumpConfirmed ? { reading: payload.reading, workDate: payload.workDate } : null,
  }

  if (payload.kind === "P") {
    const intervals = schedule?.intervals ?? []
    const intervalIndex = intervals.indexOf(payload.intervalValue)
    const first = analyzeLecture({ ...draft, intervalIndex: intervalIndex >= 0 ? intervalIndex : null }, row)
    // Un salto de jefatura se reconoce porque su hito es el siguiente al pendiente.
    const skipNext = payload.milestone !== undefined && first.milestone?.mode === "pendiente" && payload.milestone === first.milestone.skipTo
    const analysis = skipNext ? analyzeLecture({ ...draft, skipNext: true, intervalIndex: null }, row) : first
    // Las características del registro rechazado, tal cual se mandaron. Sin ellas el servidor evaluó TODAS: el checklist se arma igual
    // y el borrador queda sin características, para que al reenviar tampoco se manden.
    const features = payload.features ?? null
    const items = schedule && analysis.intervalValue !== null ? checklistFor(schedule, analysis.intervalValue, row.eq.brandId, features ?? MANT_EQUIPMENT_FEATURES) : []
    const marks: Record<string, MantItemValue> = {}
    const reasons: Record<string, string> = {}
    for (const result of payload.items) {
      if (!items.some((entry) => entry.key === result.itemKey)) continue
      marks[result.itemKey] = result.value
      if (result.reason) reasons[result.itemKey] = result.reason
    }
    return {
      ...draft,
      step: stepsFor("P").length - 1,
      intervalIndex: analysis.manual && analysis.milestone?.mode === "ancla" ? intervalIndex : null,
      skipNext,
      intervalReason: payload.manualScheduleReason ?? "",
      checklist: items,
      features,
      intervalValue: analysis.intervalValue,
      suggestedIntervalValue: analysis.suggestion?.intervalValue ?? null,
      milestone: analysis.milestone?.covered ?? null,
      dueMilestone: analysis.milestone?.due ?? null,
      marks,
      reasons,
      openGroup: -1,
      notes: payload.notes,
      photos: {
        filtros: payload.photos.find((photo) => photo.kind === "filtros")?.id ?? null,
        sticker: payload.photos.find((photo) => photo.kind === "sticker")?.id ?? null,
        correctiva: [],
      },
    }
  }

  return {
    ...draft,
    step: stepsFor("C").length - 1,
    jobs: payload.jobs.map((job) => ({
      workTypeId: job.workTypeId,
      hours: job.hours,
      noParts: job.noParts,
      parts: job.parts.length > 0 ? job.parts.map((part) => ({ quantity: String(part.quantity).replace(".", ","), description: part.description, ...partStockFields(part) })) : [{ quantity: "1", description: "" }],
    })),
    oilIds: payload.oilIds,
    noOilChange: payload.noOilChange,
    oilLiters: Object.fromEntries((payload.oilChanges ?? []).map((change) => [change.oilId, String(change.liters).replace(".", ",")])),
    executorKind: payload.executor.kind,
    executorUserId: payload.executor.kind === "otro_mecanico" ? payload.executor.userId : "",
    executorWorkshopId: payload.executor.kind === "externo" ? payload.executor.workshopId : "",
    description: payload.description,
    workOrder: payload.workOrder ?? "",
    inWorkshop: payload.workOrderId ? null : payload.inWorkshop,
    workshopReason: payload.workshopReason ?? "",
    workshopEntryDate: payload.workshopEntryDate ?? draft.workshopEntryDate,
    driverIds: payload.driverIds,
    photos: { filtros: null, sticker: null, correctiva: payload.photos.map((photo) => photo.id) },
  }
}

/**
 * «Corregir y reenviar»: un borrador nuevo (id nuevo) con los datos y las FOTOS
 * del registro rechazado, parado en Revisar. Al firmar, el rechazado sale de la
 * cola; las fotos pasan al envío nuevo sin volver a sacarlas.
 *
 * Las fotos cuyo blob ya no está en el teléfono (almacenamiento vaciado) se quitan del borrador con
 * `dropMissingPhotos`: si siguen referenciadas, el paso dice «Lista» sin imagen y el envío vuelve a
 * rechazarse con el mismo motivo (APP4-7).
 */
export function draftFromRejected(item: QueueRecordItem, row: FleetRow, now: Date = new Date(), schedules: readonly MantScheduleSnapshot[] = []): FlowDraft {
  return draftFromRestorable(item.payload, { userId: item.authorUserId, replacesQueueId: item.id }, row, now, schedules)
}

/** El registro anulado como lo ve el borrador: lo declarado y nada de lo que lo firmó (fotos, dispositivo, confirmaciones). */
function restorableOfSeed(seed: CorrectionSeed): Restorable | null {
  const common = { reading: seed.reading, workDate: seed.workDate, correctsRecordId: seed.recordId, workOrderId: seed.workOrderId, readingJumpConfirmed: false, photos: [] }
  if (seed.kind === "P" && seed.preventive) {
    const preventive = seed.preventive
    return {
      ...common,
      kind: "P",
      scheduleId: preventive.scheduleId,
      intervalValue: preventive.intervalValue,
      ...(preventive.milestone !== null ? { milestone: preventive.milestone } : {}),
      manualScheduleReason: preventive.manualScheduleReason,
      ...(preventive.features ? { features: preventive.features } : {}),
      items: preventive.items,
      notes: preventive.notes,
    }
  }
  if (seed.kind === "C" && seed.corrective) {
    const corrective = seed.corrective
    // Un cambio de aceite sin litros (registro de antes de pedirlos) se rehace sin el dato: el paso de trabajo lo pide.
    const withLiters = corrective.oilChanges.flatMap((change) => (change.liters !== null && change.liters > 0 ? [{ oilId: change.oilId, liters: change.liters }] : []))
    return {
      ...common,
      kind: "C",
      jobs: corrective.jobs.map((job) => ({
        workTypeId: job.workTypeId,
        hours: job.hours,
        noParts: job.noParts,
        parts: job.parts.map((part) => ({
          quantity: part.quantity,
          description: part.description,
          ...(part.source ? { source: part.source, productId: part.productId ?? null, allocationId: part.allocationId ?? null } : {}),
        })),
      })),
      oilIds: corrective.oilChanges.map((change) => change.oilId),
      noOilChange: corrective.oilChanges.length === 0,
      ...(withLiters.length > 0 ? { oilChanges: withLiters } : {}),
      executor: corrective.executor,
      description: corrective.description,
      inWorkshop: corrective.inWorkshop,
      workshopEntryDate: corrective.workshopEntryDate,
      workshopReason: corrective.workshopReason,
      workOrder: corrective.workOrder,
      driverIds: [],
    }
  }
  return null
}

/**
 * «Crear registro corregido» (MEC-COR-3, D28): el borrador del registro nuevo que corrige a uno anulado, con TODO lo que aquel declaró
 * (lectura, fecha, pauta y resultado de cada ítem, o trabajos, repuestos, aceite y detalle) y la misma OT, parado en Revisar para que el
 * mecánico cambie sólo lo que estaba mal. SIN fotos: llevan el sello del equipo, la fecha y la hora en que se sacaron, así que las del
 * registro anulado no se reusan; el paso de fotos las pide de nuevo. Devuelve `null` si el anulado no trae el bloque de su tipo (un
 * registro que no guardó su pauta, por ejemplo): la corrección parte en blanco, como siempre.
 */
export function draftFromSeed(seed: CorrectionSeed, userId: string, row: FleetRow, now: Date = new Date(), schedules: readonly MantScheduleSnapshot[] = []): FlowDraft | null {
  const source = restorableOfSeed(seed)
  return source ? draftFromRestorable(source, { userId, replacesQueueId: null }, row, now, schedules) : null
}
