/**
 * Normalización pura de la telemetría de salud de VisionLink: la respuesta de
 * Faults History y de Asset Summary se vuelve filas de `visionlink_faults` y
 * `visionlink_asset_status`, más las reglas que decide la lectura (etiquetas en
 * español y cuándo un equipo está «sin reportar»). Sin base de datos ni red.
 *
 * Regla de oro: lo que la API no entrega se guarda `null`, nunca 0. Un horómetro
 * en 0 o un estanque en 0 % parecerían un dato real; `null` se lee «Sin dato».
 */
import type { visionlinkAssetStatus, visionlinkFaults } from "@/db/schema"
import { VISIONLINK_MAKE } from "@/lib/fleet/shifts/constants"
import { nanoid } from "@/lib/id"
import type { VisionLinkAssetSummary, VisionLinkFault, VisionLinkTimedValue } from "./visionlink-client"

/** Sin señal por más de estos días el equipo se da por «sin reportar», aunque Cat lo marque `Reporting`. */
export const VISIONLINK_STALE_DAYS = 3
/** Filas de un mismo código de falla en la ventana de alerta a partir de las cuales «se repite». */
export const VISIONLINK_REPEAT_THRESHOLD = 20
export const VISIONLINK_ALERT_WINDOW_DAYS = 7
/**
 * La foto de Asset Summary se reescribe cada hora. Con más de estas horas sin reescribirse ya no se sabe si
 * el equipo dejó de reportar o si lo que se paró es el sync: no se afirma «sin reportar», se avisa que los
 * datos están viejos.
 */
export const VISIONLINK_SNAPSHOT_STALE_HOURS = 6
/** Cuánto se vuelve a pedir en cada corrida horaria: la falla que llegó tarde se actualiza, no se duplica. */
export const FAULTS_LOOKBACK_DAYS = 2
/** Primera corrida con la tabla vacía: la API guarda 24 meses hacia atrás; 729 días queda dentro con cualquier combinación de meses. */
export const FAULTS_HISTORY_DAYS = 729

const DAY_MS = 86_400_000

export type VisionLinkFaultRow = typeof visionlinkFaults.$inferInsert
export type VisionLinkAssetStatusRow = typeof visionlinkAssetStatus.$inferInsert

function textOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

/** Sólo números finitos: `null`, `undefined`, texto y `NaN` quedan en `null` (nunca 0). */
function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

/** Para columnas `integer`: un código con decimales no es un código. */
function integerOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null
}

/** ISO UTC de un instante que la API entregó, o `null` si falta o no se puede leer. */
function instantOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function serialOf(header: { serialNumber?: string | null } | null | undefined): string | null {
  return textOrNull(header?.serialNumber)?.toUpperCase() ?? null
}

function makeOf(header: { make?: string | null } | null | undefined): string {
  return textOrNull(header?.make)?.toUpperCase() ?? VISIONLINK_MAKE
}

/**
 * Llave estable de una falla entre corridas: marca, serie, instante de ocurrencia, tipo y código
 * (`mid|cid|eid|fmi|spn`; un código ausente es distinto de un 0). El instante va NORMALIZADO
 * (`Date.parse` → ISO UTC): el mismo momento escrito `…:00Z`, `…:00.000Z` o `…:00+00:00` es la misma falla.
 * `null` si falta la serie o la hora de ocurrencia, o si ésta no se puede leer: sin ellas no hay identidad.
 */
export function faultKey(f: VisionLinkFault): string | null {
  const block = f.faultBlock
  const serial = serialOf(f.equipmentHeader)
  const occurred = instantOrNull(block?.faultOccurredTime)
  if (!serial || !occurred) return null
  const part = (value: unknown) => (value === null || value === undefined ? "" : String(value))
  return [
    makeOf(f.equipmentHeader), serial, occurred, part(block?.faultType),
    part(block?.mid), part(block?.cid), part(block?.eid), part(block?.fmi), part(block?.spn),
  ].join("|")
}

export function faultToRow(f: VisionLinkFault): VisionLinkFaultRow | null {
  const key = faultKey(f)
  const block = f.faultBlock
  const occurredAt = instantOrNull(block?.faultOccurredTime)
  const serial = serialOf(f.equipmentHeader)
  if (!key || !serial || !occurredAt) return null
  return {
    id: nanoid(),
    faultKey: key,
    serialNumber: serial,
    make: makeOf(f.equipmentHeader),
    equipmentName: textOrNull(f.equipmentHeader?.equipmentId),
    model: textOrNull(f.equipmentHeader?.model),
    occurredAt,
    receivedAt: instantOrNull(block?.faultReceivedTime),
    severity: textOrNull(block?.severity),
    faultType: textOrNull(block?.faultType),
    description: textOrNull(block?.faultDescription) ?? "",
    sourceDescription: textOrNull(block?.sourceDescription),
    mid: integerOrNull(block?.mid),
    cid: integerOrNull(block?.cid),
    eid: integerOrNull(block?.eid),
    fmi: integerOrNull(block?.fmi),
    spn: integerOrNull(block?.spn),
    occurrences: integerOrNull(block?.occurrences),
    hourMeter: numberOrNull(f.hourMeter),
    odometerKm: numberOrNull(f.odometerInKilometer),
    latitude: numberOrNull(f.location?.latitude),
    longitude: numberOrNull(f.location?.longitude),
    address: textOrNull(f.location?.address),
  }
}

/**
 * Une dos filas de la MISMA falla (misma `fault_key`) que llegaron en una respuesta: gana la última en lo
 * demás, pero `occurrences` y `received_at` se quedan con el mayor de cada una, y un valor ausente no pisa
 * a uno presente. Es la misma regla del upsert contra lo ya guardado.
 */
export function mergeFaultRows(current: VisionLinkFaultRow, incoming: VisionLinkFaultRow): VisionLinkFaultRow {
  const occurrences = current.occurrences == null ? incoming.occurrences ?? null
    : incoming.occurrences == null ? current.occurrences
      : Math.max(current.occurrences, incoming.occurrences)
  const receivedAt = !current.receivedAt ? incoming.receivedAt ?? null
    : !incoming.receivedAt ? current.receivedAt
      : Date.parse(current.receivedAt) >= Date.parse(incoming.receivedAt) ? current.receivedAt : incoming.receivedAt
  return { ...incoming, occurrences, receivedAt }
}

function timedAt(measure: VisionLinkTimedValue | null | undefined): string | null {
  return instantOrNull(measure?.lastReportedTime ?? measure?.lastReportedTimeUtc)
}

export function summaryToRow(s: VisionLinkAssetSummary, fetchedAt: string): VisionLinkAssetStatusRow | null {
  const serial = serialOf(s.equipmentHeader)
  if (!serial) return null
  return {
    serialNumber: serial,
    make: textOrNull(s.equipmentHeader?.make)?.toUpperCase() ?? null,
    equipmentName: textOrNull(s.equipmentHeader?.equipmentId),
    model: textOrNull(s.equipmentHeader?.model),
    subscription: textOrNull(s.subscription),
    assetStatus: textOrNull(s.assetStatus),
    deviceStatus: textOrNull(s.deviceStatus),
    deviceType: textOrNull(s.deviceInfo?.deviceType),
    hourMeter: numberOrNull(s.hourMeter?.value),
    hourMeterAt: timedAt(s.hourMeter),
    odometerKm: numberOrNull(s.odometerInKilometer?.value),
    odometerAt: timedAt(s.odometerInKilometer),
    latitude: numberOrNull(s.lastKnownLocation?.latitude),
    longitude: numberOrNull(s.lastKnownLocation?.longitude),
    address: textOrNull(s.lastKnownLocation?.address),
    locationAt: instantOrNull(s.lastKnownLocation?.lastReportedTimeUtc),
    fuelLevelPct: numberOrNull(s.lastKnownFuelLevelPercent?.value),
    fuelLevelAt: timedAt(s.lastKnownFuelLevelPercent),
    lifetimeFuelLiters: numberOrNull(s.lifetimeFuelLiters?.value),
    batteryVolts: numberOrNull(s.batteryVoltageVolts?.value),
    fetchedAt,
  }
}

const SEVERITY_LABELS: Record<string, string> = { high: "Alta", medium: "Media", low: "Baja" }
const FAULT_TYPE_LABELS: Record<string, string> = { event: "Evento", diagnostic: "Diagnóstico" }

function labelOf(labels: Record<string, string>, value: string | null): string {
  const text = textOrNull(value)
  if (!text) return "Sin dato"
  return labels[text.toLowerCase()] ?? text
}

/** `High` → «Alta», `Medium` → «Media», `Low` → «Baja»; cualquier otro valor, tal cual llegó. */
export function severityLabel(s: string | null): string {
  return labelOf(SEVERITY_LABELS, s)
}

/** `Event` → «Evento», `Diagnostic` → «Diagnóstico»; cualquier otro valor, tal cual llegó. */
export function faultTypeLabel(t: string | null): string {
  return labelOf(FAULT_TYPE_LABELS, t)
}

export interface VisionLinkSignalStatus {
  deviceStatus: string | null
  hourMeterAt: string | null
  locationAt: string | null
}

/**
 * Última señal del equipo: la más reciente entre su horómetro y su ubicación (cada medición trae su
 * propia hora, y un horómetro viejo con ubicación nueva es normal). `null` si no hay ninguna legible.
 */
export function lastSignalAt(status: Pick<VisionLinkSignalStatus, "hourMeterAt" | "locationAt">): string | null {
  let latest: number | null = null
  for (const at of [status.hourMeterAt, status.locationAt]) {
    const ms = at ? Date.parse(at) : NaN
    if (Number.isFinite(ms) && (latest === null || ms > latest)) latest = ms
  }
  return latest === null ? null : new Date(latest).toISOString()
}

/**
 * «Sin reportar»: Cat no lo marca `Reporting`, o su última señal tiene más de
 * `VISIONLINK_STALE_DAYS` días. Sin ninguna hora de señal legible manda el estado de Cat: no se
 * inventa antigüedad que no se conoce.
 */
export function isNotReporting(status: VisionLinkSignalStatus, now: Date): boolean {
  if (status.deviceStatus !== "Reporting") return true
  const signal = lastSignalAt(status)
  if (!signal) return false
  return now.getTime() - Date.parse(signal) > VISIONLINK_STALE_DAYS * DAY_MS
}

/**
 * Desde cuándo está sin actualizar la foto de un equipo: su `fetched_at` (ISO) si tiene más de
 * `VISIONLINK_SNAPSHOT_STALE_HOURS` horas, `null` si está vigente o si no hay hora legible (no se inventa
 * antigüedad).
 */
export function snapshotStaleSince(fetchedAt: string | Date | null | undefined, now: Date): string | null {
  const ms = fetchedAt ? new Date(fetchedAt).getTime() : NaN
  if (!Number.isFinite(ms)) return null
  return now.getTime() - ms > VISIONLINK_SNAPSHOT_STALE_HOURS * 3_600_000 ? new Date(ms).toISOString() : null
}

/**
 * «Sin reportar» sobre una foto vigente: `isNotReporting`, salvo que la foto misma esté vieja
 * (`snapshotStaleSince`), caso en que no se afirma nada. Es la regla de la hoja de vida, del Panel y de
 * Combustibles › Fuentes; las tres la usan desde aquí para no divergir.
 */
export function isNotReportingNow(status: VisionLinkSignalStatus & { fetchedAt: string | Date | null }, now: Date): boolean {
  if (snapshotStaleSince(status.fetchedAt, now)) return false
  return isNotReporting(status, now)
}
