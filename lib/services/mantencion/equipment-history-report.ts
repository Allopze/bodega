import type { Session } from "next-auth"
import { canAny } from "@/lib/auth/can"
import { ACTION_TYPE_LABELS, SPECIALTY_LABELS, type ActionTypeOrUnknown, type Specialty } from "@/lib/mantencion/action-type"
import { brandAndModel, EQUIPMENT_STATE_LABEL, formatReading, remainingText } from "@/lib/mantencion/format"
import { HISTORY_MAX_ROWS, sortHistoryRows } from "@/lib/mantencion/history-view"
import type { MantUnit } from "@/lib/mantencion/types"
import { formatDate, todayInChile } from "@/lib/utils"
import { equipmentScope, viewerFromSession } from "./access"
import { loadEquipmentParts, type EquipmentConsumption } from "./equipment-parts"
import { loadFleet } from "./fleet"
import { loadEquipmentTimeline, type MaintenanceHistoryRow, type WorkSource } from "./maintenance-work"
import { equipmentText } from "./work-sources/common"

/**
 * PDF del historial de mantenciones de UN equipo («Exportar PDF» de su ficha), en dos vistas:
 *
 * - `resumen`: identidad y estado del equipo, las cifras de toda su vida, los trabajos por año y por faena, y los
 *   últimos trabajos. Cabe en una o dos hojas: es lo que se manda a una gerencia o a un mandante.
 * - `completo`: lo mismo y, además, todos los trabajos con su descripción completa y los repuestos usados.
 *
 * Los trabajos son los mismos de la tarjeta «Historial de mantenciones» de la ficha y del Excel
 * (`loadEquipmentTimeline`: formularios, OT que entraron a taller y registros firmados), con el mismo alcance. Las
 * cifras se calculan aquí sobre esas mismas filas (`summarizeEquipmentHistory`, pura), así que no pueden contradecir
 * la tabla. Quien llama exige `mant:export`; aquí se exige además leer el historial y que el equipo esté en el alcance
 * de faenas: el PDF nunca muestra más que la ficha.
 */

export const EQUIPMENT_HISTORY_REPORT_VIEWS = ["completo", "resumen"] as const
export type EquipmentHistoryReportView = (typeof EQUIPMENT_HISTORY_REPORT_VIEWS)[number]

/** Lo que llega en `?vista=`; cualquier otra cosa es el historial completo. */
export function parseReportView(value: string | string[] | null | undefined): EquipmentHistoryReportView {
  const raw = Array.isArray(value) ? value[0] : value
  return raw === "resumen" ? "resumen" : "completo"
}

/** Trabajos recientes que lista el resumen. */
export const SUMMARY_RECENT_ROWS = 12
/** Repuestos usados que lista el historial completo (los más recientes). */
export const REPORT_CONSUMPTIONS_LIMIT = 200

const TYPES: readonly ActionTypeOrUnknown[] = ["preventiva", "correctiva", "predictiva", "sin_clasificar"]
const emptyByType = (): Record<ActionTypeOrUnknown, number> => ({ preventiva: 0, correctiva: 0, predictiva: 0, sin_clasificar: 0 })
const round1 = (value: number) => Math.round(value * 10) / 10

export interface EquipmentHistoryYear {
  year: string
  total: number
  byType: Record<ActionTypeOrUnknown, number>
  workshopDays: number
  laborHours: number
}

export interface EquipmentHistoryStats {
  total: number
  byType: Record<ActionTypeOrUnknown, number>
  /** `null` sin trabajos clasificados: no hay porcentaje que inventar (los «sin clasificar» van aparte, como en el Panel). */
  correctivePercent: number | null
  bySource: Record<WorkSource, number>
  /** `YYYY-MM-DD` del trabajo más antiguo y del más reciente; `null` sin trabajos. */
  firstDate: string | null
  lastDate: string | null
  lastPreventiveDate: string | null
  lastCorrectiveDate: string | null
  workshopDays: { total: number; withData: number }
  laborHours: { total: number; withData: number }
  /** Trabajos hechos por un taller externo (los que no lo informan no cuentan en ninguno de los dos). */
  external: number
  own: number
  /** Del año más reciente al más antiguo. */
  byYear: EquipmentHistoryYear[]
  /** Faenas donde se hizo cada trabajo, de la que más tiene a la que menos. */
  byWorksite: Array<{ name: string; count: number }>
  /** Especialidades informadas, de la más a la menos frecuente. */
  bySpecialty: Array<{ label: string; count: number }>
}

/** Cifras de toda la vida del equipo sobre las filas de su línea de tiempo. Pura. */
export function summarizeEquipmentHistory(rows: readonly MaintenanceHistoryRow[]): EquipmentHistoryStats {
  const byType = emptyByType()
  const bySource: Record<WorkSource, number> = { historial: 0, ot: 0, registro: 0 }
  const workshopDays = { total: 0, withData: 0 }
  const laborHours = { total: 0, withData: 0 }
  const years = new Map<string, EquipmentHistoryYear>()
  const sites = new Map<string, number>()
  const specialties = new Map<string, number>()
  let firstDate: string | null = null
  let lastDate: string | null = null
  let lastPreventiveDate: string | null = null
  let lastCorrectiveDate: string | null = null
  let external = 0
  let own = 0

  for (const row of rows) {
    byType[row.actionType] += 1
    bySource[row.source] += 1
    if (firstDate === null || row.date < firstDate) firstDate = row.date
    if (lastDate === null || row.date > lastDate) lastDate = row.date
    if (row.actionType === "preventiva" && (lastPreventiveDate === null || row.date > lastPreventiveDate)) lastPreventiveDate = row.date
    if (row.actionType === "correctiva" && (lastCorrectiveDate === null || row.date > lastCorrectiveDate)) lastCorrectiveDate = row.date
    if (row.workshopDays !== null) { workshopDays.total += row.workshopDays; workshopDays.withData += 1 }
    if (row.laborHours !== null) { laborHours.total += row.laborHours; laborHours.withData += 1 }
    if (row.external === true) external += 1
    else if (row.external === false) own += 1

    const yearKey = row.date.slice(0, 4)
    const year = years.get(yearKey) ?? { year: yearKey, total: 0, byType: emptyByType(), workshopDays: 0, laborHours: 0 }
    year.total += 1
    year.byType[row.actionType] += 1
    year.workshopDays += row.workshopDays ?? 0
    year.laborHours += row.laborHours ?? 0
    years.set(yearKey, year)

    const site = row.worksiteName ?? "Sin faena"
    sites.set(site, (sites.get(site) ?? 0) + 1)
    for (const key of row.detail.specialties) {
      const label = SPECIALTY_LABELS[key as Specialty] ?? key
      specialties.set(label, (specialties.get(label) ?? 0) + 1)
    }
  }

  const classified = byType.preventiva + byType.correctiva + byType.predictiva
  const ranked = (map: Map<string, number>) => [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "es"))

  return {
    total: rows.length,
    byType,
    correctivePercent: classified > 0 ? (byType.correctiva / classified) * 100 : null,
    bySource,
    firstDate,
    lastDate,
    lastPreventiveDate,
    lastCorrectiveDate,
    workshopDays: { total: round1(workshopDays.total), withData: workshopDays.withData },
    laborHours: { total: round1(laborHours.total), withData: laborHours.withData },
    external,
    own,
    byYear: [...years.values()]
      .map((year) => ({ ...year, workshopDays: round1(year.workshopDays), laborHours: round1(year.laborHours) }))
      .sort((a, b) => b.year.localeCompare(a.year)),
    byWorksite: ranked(sites),
    bySpecialty: ranked(specialties).map(({ name, count }) => ({ label: name, count })),
  }
}

export interface EquipmentHistoryReportEquipment {
  vehicleId: string
  /** «KA-1 · BCDF12». */
  label: string
  code: string
  plate: string
  typeName: string
  worksiteId: string
  /** «Scania R450 · 2019»; vacío si no se conoce. */
  makeModel: string
  worksiteName: string
  unit: MantUnit
  scheduleName: string | null
  retired: boolean
  retiredReason: string | null
  /** «Al día», «Vencida»…; «Dado de baja» si lo está. */
  stateLabel: string
  stateKey: string
  /** La lectura vigente más reciente (en `unit`); `null` sin lecturas. */
  reading: { value: number; date: string } | null
  /** «Toca la de 40.000 km a los 40.000 km · faltan 141 km»; `null` si no se puede decir. */
  nextPreventive: string | null
  /** «12-11-2026 a los 39.800 km»; `null` sin preventivas. */
  lastPreventive: string | null
  /** «En taller desde el 10-12-2026 (OT-0012)»; `null` si no está en taller. */
  workshop: string | null
}

export interface EquipmentHistoryReport {
  view: EquipmentHistoryReportView
  equipment: EquipmentHistoryReportEquipment
  /** `dd-mm-aaaa`. */
  issuedOn: string
  issuedBy: string | null
  stats: EquipmentHistoryStats
  /** Del más reciente al más antiguo. En el resumen, sólo los últimos `SUMMARY_RECENT_ROWS`. */
  rows: MaintenanceHistoryRow[]
  /** Trabajos que tiene el equipo (lo que suman las cifras). */
  totalRows: number
  /** El completo llegó al tope de filas y no lista todos. */
  truncated: boolean
  /** `false`: el perfil no ve todas las OT del equipo y el documento no las incluye. */
  includesOrders: boolean
  /** Sólo en el completo y si quien exporta ve los registros: los repuestos usados, los más recientes primero. */
  consumptions: { rows: EquipmentConsumption[]; total: number } | null
  /** Nombre del archivo sugerido (sin extensión). */
  filenameBase: string
}

export type EquipmentHistoryReportOutcome =
  | { ok: true; report: EquipmentHistoryReport }
  | { ok: false; reason: "forbidden" | "not_found" }

function fileSlug(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "equipo"
}

/** Lo que el documento necesita para imprimir el historial del equipo, dentro del alcance de quien exporta. */
export async function loadEquipmentHistoryReport(
  session: Session,
  vehicleId: string,
  view: EquipmentHistoryReportView,
): Promise<EquipmentHistoryReportOutcome> {
  // El mismo permiso con que la ficha dibuja la línea de tiempo (`app/(app)/flota/[id]/mantencion/page.tsx`).
  if (!canAny(session, "mant:records:view_all", "mant:records:view_worksite")) return { ok: false, reason: "forbidden" }
  const viewer = viewerFromSession(session)
  const [equipment] = await loadFleet({ scope: equipmentScope(viewer), includeRetired: true, vehicleIds: [vehicleId], readingsPerEquipment: 1 })
  if (!equipment) return { ok: false, reason: "not_found" }

  const today = todayInChile()
  const [timeline, parts] = await Promise.all([
    loadEquipmentTimeline(viewer, vehicleId, { today }),
    view === "completo" ? loadEquipmentParts(vehicleId, viewer, { limit: REPORT_CONSUMPTIONS_LIMIT }) : Promise.resolve(null),
  ])
  const all = sortHistoryRows(timeline.rows, "fecha", "desc")
  const limit = view === "resumen" ? SUMMARY_RECENT_ROWS : HISTORY_MAX_ROWS

  const { status, unit } = equipment
  const reading = status.currentReading
  const lastPreventive = status.lastPreventive
  const makeModel = [brandAndModel(equipment.brandName, equipment.model), equipment.year ? String(equipment.year) : ""]
    .filter((part) => part !== "").join(" · ")
  const label = equipmentText(equipment.code, equipment.plate, equipment.code)
  const stateKey = equipment.retired ? "baja" : status.state

  return {
    ok: true,
    report: {
      view,
      equipment: {
        vehicleId,
        label,
        code: equipment.code,
        plate: equipment.plate,
        typeName: equipment.typeName,
        worksiteId: equipment.worksiteId,
        makeModel,
        worksiteName: equipment.worksiteName,
        unit,
        scheduleName: equipment.scheduleName,
        retired: equipment.retired,
        retiredReason: equipment.retiredReason,
        stateKey,
        stateLabel: EQUIPMENT_STATE_LABEL[stateKey as keyof typeof EQUIPMENT_STATE_LABEL] ?? stateKey,
        reading: reading ? { value: reading.value, date: reading.date } : null,
        nextPreventive: !equipment.retired && status.nextReading !== null
          ? [
              `A los ${formatReading(status.nextReading, unit)}`,
              // En una pauta cíclica el servicio que toca coincide con la lectura: no se repite el número.
              status.nextIntervalValue !== null && status.nextIntervalValue !== status.nextReading
                ? `servicio de ${formatReading(status.nextIntervalValue, unit)}`
                : null,
              remainingText(status, unit) || null,
            ].filter((part): part is string => part !== null).join(" · ")
          : null,
        lastPreventive: lastPreventive
          ? `${formatDate(lastPreventive.date)} a los ${formatReading(lastPreventive.reading, unit)}${lastPreventive.origin === "declarada" ? " (declarada, anterior a la plataforma)" : ""}`
          : null,
        workshop: equipment.workshop
          ? `En taller${equipment.workshop.entryDate ? ` desde el ${formatDate(equipment.workshop.entryDate)}` : ""}${equipment.workshop.folio ? ` (${equipment.workshop.folio})` : ""}`
          : null,
      },
      issuedOn: formatDate(today),
      issuedBy: session.user.name ?? null,
      stats: summarizeEquipmentHistory(all),
      rows: all.slice(0, limit),
      totalRows: all.length,
      truncated: view === "completo" && all.length > limit,
      includesOrders: timeline.includesOrders,
      consumptions: parts?.consumptions ?? null,
      filenameBase: `${view === "resumen" ? "resumen" : "historial"}-mantenciones-${fileSlug(equipment.code)}-${today}`,
    },
  }
}

/** «Preventiva», «Correctiva»…, en el orden de los gráficos del Panel. */
export const REPORT_TYPES = TYPES.map((type) => ({ type, label: ACTION_TYPE_LABELS[type] }))
