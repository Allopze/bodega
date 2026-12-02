import type { Tx } from "@/db"
import { MANT_SIN_OT_MESSAGE, recordRulesAreCurrent, type SyncPreventiveRecord, type SyncRecord, type SyncWarning } from "@/lib/mantencion/contracts"
import { MANT_EQUIPMENT_FEATURES, mantFeatureDifferenceText, type MantEquipmentFeature, type MantFeaturesAlert } from "@/lib/mantencion/features"
import { formatReading, meterName, unitName } from "@/lib/mantencion/format"
import { checkReading } from "@/lib/mantencion/readings"
import { baseInterval, checkItemResults, checklistFor } from "@/lib/mantencion/schedule"
import { findDuplicatePreventive } from "@/lib/mantencion/status"
import { formatDate, todayInChile } from "@/lib/utils"
import { schedulePools } from "./schedule-pool"
import { getScheduleSnapshot } from "./schedule-versions"
import { loadPhotos, loadVehicleHistory, type VehicleContext, type VehicleHistory } from "./records-create-context"
import { planMilestone } from "./records-create-milestone"
import { validateCorrective } from "./records-create-validate-corrective"
import {
  invalid, reject, type Author, type PlanItem, type PreventivePlan, type RecordFailure, type RecordPlan, type Validated,
} from "./records-create-types"

/**
 * Revalidación en el servidor de TODO lo que el teléfono ya validó (§8): el
 * cliente nunca es de fiar. Devuelve el plan de inserción (con los snapshots
 * resueltos) o el primer rechazo, redactado para el mecánico.
 *
 * Orden: lo que no depende de la base, la lectura, las reglas del tipo de
 * registro y, al final, las fotos: un rechazo definitivo gana sobre «faltan
 * fotos», para que la app no re-suba fotos de un registro que igual se rechaza.
 */

export async function validateRecord(
  tx: Tx,
  input: SyncRecord,
  author: Author,
  vehicle: VehicleContext | null,
): Promise<Validated<RecordPlan>> {
  if (!vehicle) return reject("Ese equipo no existe o no está en el módulo de mantención.", "vehicleId")
  if (!vehicle.isActive) return reject(`El equipo ${vehicle.code} está dado de baja: no admite registros nuevos.`, "vehicleId")
  if (input.workDate > todayInChile()) return reject("La fecha del trabajo no puede ser futura.", "workDate")
  // Una preventiva o correctiva la firma una app con las reglas nuevas sólo dentro de una OT asignada. Una app anterior (o una
  // cola guardada antes) no trae el marcador: su registro sin OT se acepta y queda avisado abajo (nunca se pierde un envío).
  const newRules = recordRulesAreCurrent(input)
  if (newRules && !input.workOrderId) return reject(MANT_SIN_OT_MESSAGE, "workOrderId")
  const stamps = checkDeclaredStamps(input)
  if (stamps) return stamps

  const composition = checkPhotoComposition(input)
  if (composition) return composition

  const history = await loadVehicleHistory(tx, vehicle.vehicleId)
  const reading = checkReading({
    value: input.reading,
    workDate: input.workDate,
    unit: vehicle.unit,
    readings: history.readings,
    initial: vehicle.initial,
  })
  if (!reading.ok) return reject(reading.message, "reading")

  const warnings: SyncWarning[] = []
  if (reading.jump && reading.previous) {
    warnings.push({
      code: "reading_jump",
      message: `La lectura subió ${formatReading(reading.jump.delta, vehicle.unit)} desde la última (${reading.previous.source}, ${formatDate(reading.previous.date)}): jefatura lo verá marcado.`,
    })
  }
  // «Fuera de faena»: rol global nunca; el resto, si la faena del equipo no es una de sus asignadas.
  const outOfWorksite = !author.viewer.isGlobal && !author.viewer.worksiteIds.includes(vehicle.worksiteId)
  if (outOfWorksite) {
    warnings.push({
      code: "out_of_worksite",
      message: `El equipo ${vehicle.code} es de otra faena (${vehicle.worksiteName}): el registro queda marcado para jefatura.`,
    })
  }

  // Registro de una app anterior sin OT: se guarda igual, avisado para jefatura (no es un rechazo).
  if (!input.workOrderId) {
    warnings.push({
      code: "sin_orden_trabajo",
      message: "Se guardó sin orden de trabajo (la app anterior no la pedía). Jefatura lo verá marcado.",
    })
  }

  let preventive: PreventivePlan | null = null
  let corrective: RecordPlan["corrective"] = null
  let executor: RecordPlan["executor"] = { kind: "yo", userId: author.userId, workshopId: null, name: author.name }
  if (input.kind === "P") {
    const checked = await validatePreventive(tx, input, vehicle, history, author)
    if (!checked.ok) return checked
    preventive = checked.value.preventive
    warnings.push(...checked.value.warnings)
  } else {
    const checked = await validateCorrective(tx, input, author)
    if (!checked.ok) return checked
    corrective = checked.value.corrective
    executor = checked.value.executor
    warnings.push(...checked.value.warnings)
  }

  const photos = await checkPhotosUploaded(tx, input, author)
  if (photos) return photos

  return {
    ok: true,
    value: {
      vehicle,
      outOfWorksite,
      readingJumpAlert: reading.jump !== null,
      executor,
      preventive,
      corrective,
      photos: input.photos.map((photo) => ({ id: photo.id, kind: photo.kind })),
      warnings,
    },
  }
}

/** Holgura entre el reloj del teléfono y el del servidor: lo que se adelante más se rechaza. */
const SIGNED_AT_TOLERANCE_MS = 5 * 60_000

/**
 * La hora de firma y la de «sin señal desde» las declara el teléfono. Una firma en el futuro, o un corte
 * posterior a la firma, no tienen explicación posible: se rechaza el envío y no se guarda una cronología
 * imposible. Una firma antigua sí se acepta: la brecha con la recepción la muestra el detalle del registro.
 */
function checkDeclaredStamps(input: SyncRecord): RecordFailure | null {
  const signedMs = Date.parse(input.signedAt)
  if (signedMs > Date.now() + SIGNED_AT_TOLERANCE_MS) {
    return reject("La hora de firma del teléfono está en el futuro. Revisa la fecha y la hora del teléfono; el registro no se guardó.", "signedAt")
  }
  if (input.offlineSince && Date.parse(input.offlineSince) > signedMs) {
    return reject("«Sin señal desde» no puede ser posterior a la hora de firma. El registro no se guardó.", "offlineSince")
  }
  return null
}

/** Regla 8: preventiva = 1 de filtros + 1 del sticker; correctiva = de 1 a 3 del trabajo. */
function checkPhotoComposition(input: SyncRecord): RecordFailure | null {
  const ids = input.photos.map((photo) => photo.id)
  if (new Set(ids).size !== ids.length) return invalid("Hay una foto repetida en el registro.", "photos")
  const count = (kind: string) => input.photos.filter((photo) => photo.kind === kind).length
  if (input.kind === "P") {
    if (input.photos.length !== 2 || count("filtros") !== 1 || count("sticker") !== 1) {
      return reject("La preventiva lleva exactamente una foto de los filtros y una del sticker de mantención.", "photos")
    }
  } else if (count("correctiva") !== input.photos.length) {
    return reject("La correctiva lleva de 1 a 3 fotos del trabajo.", "photos")
  }
  return null
}

/** Cada foto debe existir, ser de este autor y no estar ya anclada a otro registro; si no, la app las vuelve a subir. */
async function checkPhotosUploaded(tx: Tx, input: SyncRecord, author: Author): Promise<RecordFailure | null> {
  const rows = new Map((await loadPhotos(tx, input.photos.map((photo) => photo.id))).map((row) => [row.id, row]))
  const missing = input.photos.filter((photo) => {
    const row = rows.get(photo.id)
    return !row || row.uploadedBy !== author.userId || (row.recordId !== null && row.recordId !== input.id)
  })
  if (missing.length > 0) {
    return {
      ok: false,
      status: 409,
      code: "missing_photos",
      message: missing.length === 1 ? "Falta subir 1 foto: se vuelve a enviar sola." : `Faltan subir ${missing.length} fotos: se vuelven a enviar solas.`,
      field: "photos",
    }
  }
  const wrongKind = input.photos.find((photo) => rows.get(photo.id)?.kind !== photo.kind)
  if (wrongKind) return invalid("Una foto se subió con otro tipo que el declarado en el registro.", "photos")
  return null
}

async function validatePreventive(
  tx: Tx,
  input: SyncPreventiveRecord,
  vehicle: VehicleContext,
  history: VehicleHistory,
  author: Author,
): Promise<Validated<{ preventive: PreventivePlan; warnings: SyncWarning[] }>> {
  // Se revalida contra la versión con que se firmó, no contra la vigente (decisión 8 del plan).
  const snapshot = await getScheduleSnapshot(input.scheduleId, input.scheduleVersion, tx)
  if (!snapshot) return reject("Esa versión de la pauta ya no está disponible. Actualiza la app y vuelve a hacer la preventiva.", "scheduleId")
  if (snapshot.unit !== vehicle.unit) {
    return reject(`La pauta va en ${unitName(snapshot.unit)} y el equipo ${vehicle.code} se mide en ${unitName(vehicle.unit)} (${meterName(vehicle.unit)}).`, "scheduleId")
  }
  if (!snapshot.intervals.includes(input.intervalValue)) {
    return reject(`La pauta no tiene un intervalo de ${formatReading(input.intervalValue, snapshot.unit)}.`, "intervalValue")
  }

  // La pauta la elige el mecánico entre las del tipo del equipo (Trinorma 2026-12). Sin motivo: una pauta distinta es una
  // elección, no una falta. Con la app nueva, el servidor confirma que sea de ese tipo; con la anterior no se rechaza (ver arriba).
  const scheduleDeviates = input.scheduleId !== vehicle.scheduleId
  if (recordRulesAreCurrent(input)) {
    const pool = (await schedulePools(tx, [vehicle.vehicleId])).get(vehicle.vehicleId)
    if (!pool?.allowed.has(input.scheduleId)) {
      return reject(`La pauta que elegiste no es de este tipo de equipo (${vehicle.code}). Elige una de las que ofrece la app.`, "scheduleId")
    }
  }

  // El hito lo decide el servidor con la cadena del equipo (UI-PAN-6): lo que cubrieron las preventivas anteriores, no la lectura.
  const planned = planMilestone(input, vehicle, history, snapshot, author, scheduleDeviates)
  if (!planned.ok) return planned

  // Las características con que se armó el checklist en el teléfono (congeladas, como la versión de la pauta). Nunca se valida
  // contra la pauta vigente, sólo contra la versión firmada. Sin ellas (app anterior) el checklist se arma con TODAS.
  const recorded = recordFeatures(input.features, vehicle.features)
  const checklist = checklistFor(snapshot, input.intervalValue, vehicle.brandId, recorded.features)
  if (checklist.length === 0) {
    return reject(`La pauta no tiene ítems para el intervalo de ${formatReading(input.intervalValue, snapshot.unit)}.`, "intervalValue")
  }
  const results = checkItemResults(checklist, input.items)
  if (!results.ok) return reject(results.message, "items")

  const byKey = new Map(input.items.map((item) => [item.itemKey, item]))
  const items = checklist.flatMap((item, index): PlanItem[] => {
    const result = byKey.get(item.key)
    if (!result) return []
    return [{
      itemKey: item.key,
      groupName: item.group,
      itemName: item.name,
      itemDetail: item.detail,
      sortOrder: index,
      value: result.value,
      reason: result.value === "NR" ? result.reason?.trim() ?? null : null,
      manufacturerWarning: item.manufacturerWarning,
    }]
  })

  const warnings: SyncWarning[] = []
  const duplicateOf = findDuplicatePreventive({
    previous: history.preventives,
    intervalValue: input.intervalValue,
    reading: input.reading,
    workDate: input.workDate,
    base: baseInterval(snapshot.intervals),
  })
  if (duplicateOf) {
    warnings.push({
      code: "duplicate",
      message: `Ya había una preventiva de ${formatReading(input.intervalValue, snapshot.unit)} de este equipo (${duplicateOf.folio ?? "sin folio"}, ${formatDate(duplicateOf.date)}): jefatura lo verá marcado.`,
      recordId: duplicateOf.id,
      folio: duplicateOf.folio,
    })
  }
  if (vehicle.scheduleId !== input.scheduleId || vehicle.scheduleVersion !== input.scheduleVersion) {
    warnings.push({
      code: "schedule_outdated",
      message: "La pauta del equipo cambió mientras hacías el registro: quedó guardado con la versión que usaste.",
    })
  }
  if (recorded.alert) warnings.push({ code: recorded.alert, message: recorded.message })

  return {
    ok: true,
    value: {
      warnings,
      preventive: {
        scheduleId: input.scheduleId,
        scheduleVersion: input.scheduleVersion,
        scheduleName: snapshot.name,
        intervalValue: input.intervalValue,
        suggestedIntervalValue: planned.value.suggestedIntervalValue,
        manualScheduleReason: planned.value.manualScheduleReason,
        notes: input.notes,
        items,
        duplicateOf,
        milestone: planned.value.milestone,
        checklistFeatures: recorded.features,
        featuresAlert: recorded.alert,
      },
    },
  }
}

/**
 * Las características con que se armó el checklist (2026-12), las que se guardan en el registro y el aviso que ve jefatura.
 * - El teléfono las mandó: se usan ESAS, en el orden del catálogo. Si no son las de la ficha al firmar → `features_outdated`.
 * - No las mandó (app anterior o borrador anterior): el checklist se arma con TODAS, para que ningún punto se omita en silencio,
 *   y queda `features_missing`.
 * Función pura: el aviso y su texto se calculan aquí una vez y se guardan; no cambian si la ficha cambia después.
 */
export function recordFeatures(
  sent: readonly MantEquipmentFeature[] | undefined,
  ficha: readonly MantEquipmentFeature[],
): { features: MantEquipmentFeature[]; alert: MantFeaturesAlert | null; message: string } {
  if (sent === undefined) {
    return {
      features: [...MANT_EQUIPMENT_FEATURES],
      alert: "features_missing",
      message: "La app no envió las características del equipo: el checklist se armó con todos los puntos de la pauta. Jefatura lo verá marcado.",
    }
  }
  const features = MANT_EQUIPMENT_FEATURES.filter((feature) => sent.includes(feature))
  const difference = mantFeatureDifferenceText(features, ficha)
  if (difference === "") return { features, alert: null, message: "" }
  return {
    features,
    alert: "features_outdated",
    message: `Las características que usó el teléfono no son las de la ficha del equipo: ${difference}. El registro queda con las del teléfono; jefatura lo verá marcado.`,
  }
}
