/**
 * Hallazgos «mal estado» sin trabajo (R5): un hallazgo cuenta como sin trabajo cuando su equipo no tiene un trabajo entre el
 * día en que se encontró y el plazo, y el plazo ya se cumplió. Sin equipo vinculado no se puede saber: va aparte.
 */
import { and, asc, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, mantHistoricalFindings, mantHistoricalInspections, worksites } from "@/db/schema"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { getOperationalSettings } from "@/lib/services/system-settings"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { equipmentScope, type MantViewer } from "../access"
import { equipmentText, type MaintenanceWorkQuery, type MaintenanceWorkRow, type RowFilter } from "./common"
import { loadHistoricalRows } from "./historical-rows"
import { loadOrderRows } from "./order-rows"
import { loadRecordRows } from "./record-rows"

/**
 * Trabajos de unos equipos sin filtrar por quién pregunta: sólo lo usa la comprobación «¿hubo trabajo después
 * del hallazgo?», que responde un hecho del equipo y devuelve conteos de hallazgos que ya pasaron por el
 * alcance. Con el alcance de lectura, quien no ve OT daría por «sin trabajo» un hallazgo que sí tiene una OT.
 * Es un hecho, no una cifra del Panel: no aplica el corte de los formularios y suma todos los registros vigentes.
 */
async function loadWorkOfVehicles(vehicleIds: readonly string[], from: string, to: string, today: string): Promise<MaintenanceWorkRow[]> {
  if (vehicleIds.length === 0) return []
  const filter: RowFilter = { from, to, scope: "all", vehicleIds, orderVisibility: sql`true`, recordVisibility: sql`true`, mode: "fact", today }
  const [historial, orders, records] = await Promise.all([loadHistoricalRows(filter), loadOrderRows(filter), loadRecordRows(filter)])
  return [...historial, ...orders, ...records]
}

export interface FindingWithoutWork {
  vehicleId: string
  label: string
  worksiteName: string | null
  /** Hallazgos «mal estado» de este equipo sin trabajo dentro del plazo. */
  count: number
  /** Primer día en que se encontró alguno. */
  firstFoundOn: string
  /** «Sección: ítem», sin repetir. */
  items: string[]
}

export interface FindingsWithoutWork {
  /** Plazo vigente (`mantencionFindingWithoutOtDays`). */
  days: number
  /** Hallazgos «mal estado» del período con equipo vinculado: la base. */
  total: number
  /** Con un trabajo del mismo equipo entre el día del hallazgo y `days` días después. */
  withWork: number
  /** Sin trabajo y con el plazo ya cumplido: lo que el Panel cuenta como «sin trabajo». */
  withoutWork: number
  /** Sin trabajo todavía, pero el plazo sigue corriendo: no se acusa. */
  inWindow: number
  /** Hallazgos «mal estado» cuyo equipo no está vinculado: no se puede saber si hubo trabajo. */
  unlinked: number
  /** Los que no tienen trabajo (plazo cumplido), agrupados por equipo, el que más tiene primero. */
  byEquipment: FindingWithoutWork[]
}

export interface FindingRow {
  vehicleId: string | null
  label: string
  worksiteName: string | null
  foundOn: string
  section: string
  item: string
}

/** Clasifica los hallazgos contra los trabajos del mismo equipo. Pura: la usan el servicio y las pruebas. */
export function classifyFindings(
  findings: readonly FindingRow[],
  work: ReadonlyArray<Pick<MaintenanceWorkRow, "vehicleId" | "date">>,
  days: number,
  today: string,
): FindingsWithoutWork {
  const workDates = new Map<string, string[]>()
  for (const row of work) {
    if (!row.vehicleId) continue
    const list = workDates.get(row.vehicleId) ?? []
    list.push(row.date)
    workDates.set(row.vehicleId, list)
  }
  let total = 0
  let withWork = 0
  let withoutWork = 0
  let inWindow = 0
  let unlinked = 0
  const grouped = new Map<string, FindingWithoutWork>()
  for (const finding of findings) {
    if (!finding.vehicleId) { unlinked += 1; continue }
    total += 1
    const deadline = addDaysToPlainDate(finding.foundOn, days)
    const covered = (workDates.get(finding.vehicleId) ?? []).some((date) => date >= finding.foundOn && date <= deadline)
    if (covered) { withWork += 1; continue }
    if (deadline >= today) { inWindow += 1; continue }
    withoutWork += 1
    const group = grouped.get(finding.vehicleId) ?? { vehicleId: finding.vehicleId, label: finding.label, worksiteName: finding.worksiteName, count: 0, firstFoundOn: finding.foundOn, items: [] }
    group.count += 1
    if (finding.foundOn < group.firstFoundOn) group.firstFoundOn = finding.foundOn
    const text = `${finding.section}: ${finding.item}`
    if (!group.items.includes(text)) group.items.push(text)
    grouped.set(finding.vehicleId, group)
  }
  return {
    days, total, withWork, withoutWork, inWindow, unlinked,
    byEquipment: [...grouped.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "es")),
  }
}

/**
 * Hallazgos «mal estado» de las inspecciones importadas, en el período y el alcance de quien mira, que no
 * tienen un trabajo (historial u OT, no anulada ni de prueba) del mismo equipo con ingreso entre el día del
 * hallazgo y `mantencionFindingWithoutOtDays` días después. El plazo es un parámetro operativo.
 */
export async function loadFindingsWithoutWork(viewer: MantViewer, query: MaintenanceWorkQuery): Promise<FindingsWithoutWork> {
  const today = query.today ?? todayInChile()
  const { mantencionFindingWithoutOtDays: days } = await getOperationalSettings()
  const rows = await db.select({
    vehicleId: mantHistoricalInspections.vehicleId,
    code: fuelVehicles.code,
    plate: fuelVehicles.plate,
    equipmentText: mantHistoricalInspections.equipmentText,
    worksiteName: worksites.name,
    foundOn: mantHistoricalFindings.foundOn,
    section: mantHistoricalFindings.section,
    item: mantHistoricalFindings.item,
  })
    .from(mantHistoricalFindings)
    .innerJoin(mantHistoricalInspections, eq(mantHistoricalInspections.sourceKey, mantHistoricalFindings.inspectionSourceKey))
    .leftJoin(fuelVehicles, eq(fuelVehicles.id, mantHistoricalInspections.vehicleId))
    .leftJoin(worksites, eq(worksites.id, mantHistoricalInspections.worksiteId))
    .where(and(
      eq(mantHistoricalFindings.condition, "mal"),
      sql`${mantHistoricalFindings.foundOn} >= ${query.from} AND ${mantHistoricalFindings.foundOn} <= ${query.to}`,
      worksiteScopeSqlFor(equipmentScope(viewer), mantHistoricalInspections.worksiteId, query.worksiteId),
      query.vehicleId ? eq(mantHistoricalInspections.vehicleId, query.vehicleId) : undefined,
    ))
    .orderBy(asc(mantHistoricalFindings.foundOn), asc(mantHistoricalFindings.sourceKey))
  const findings: FindingRow[] = rows.map((row) => ({
    vehicleId: row.vehicleId,
    label: equipmentText(row.code, row.plate, row.equipmentText),
    worksiteName: row.worksiteName,
    foundOn: row.foundOn,
    section: row.section,
    item: row.item,
  }))
  const vehicleIds = [...new Set(findings.map((finding) => finding.vehicleId).filter((id): id is string => !!id))]
  const work = vehicleIds.length > 0
    ? await loadWorkOfVehicles(vehicleIds, findings.reduce((min, f) => (f.foundOn < min ? f.foundOn : min), findings[0]!.foundOn), addDaysToPlainDate(query.to, days), today)
    : []
  return classifyFindings(findings, work, days, today)
}
