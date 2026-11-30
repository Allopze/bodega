/**
 * Fuente «historial»: `mant_historical_records`, los formularios de Google importados. Sin pruebas y, en el Panel, sólo antes
 * del corte (`FORMS_CUTOVER_DATE`). Aquí viven también la lectura y el campo «externo» del formulario.
 */
import { and, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles, mantHistoricalRecords, worksites } from "@/db/schema"
import { actionTypeFromText, isActionType, type ActionTypeOrUnknown } from "@/lib/mantencion/action-type"
import { FORMS_CUTOVER_DATE } from "@/lib/mantencion/forms-cutover"
import { formatReading } from "@/lib/mantencion/format"
import { equipmentCurrentlyInWorksites } from "../access"
import { unitFromMeter } from "../fleet"
import { effectiveMeterSql } from "../unit-sql"
import { equipmentText, textOrNull, workScope, type MaintenanceWorkRow, type RowFilter } from "./common"
import { workshopDaysBetween, workshopDaysWithinPeriod } from "./workshop-days"

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}/
const plainDay = (value: string | null | undefined): string | null => (value && DATE_PATTERN.test(value) ? value.slice(0, 10) : null)

/** Un número como lo escribe un formulario: «14568», «14.568» o «5400,5». Cualquier otro texto no es una lectura. */
const READING_NUMBER = /^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$/
const READING_UNIT = /\b(?:km|h)\b/i

/**
 * La lectura del Historial con su unidad (UI-HIS-1). Un número sale con la unidad del equipo («14.568 km»); «0» o vacío
 * es «sin dato» (`null`). Un texto que no es un número va tal cual y sólo se marca «sin unidad» si no trae km ni h. Un
 * número de un equipo sin vincular o sin medidor también va tal cual, marcado «sin unidad»: no se adivina la unidad.
 */
export function historicalReading(text: string | null, meter: string | null, linked: boolean): { reading: string | null; withoutUnit: boolean } {
  const raw = text?.trim() || null
  if (!raw) return { reading: null, withoutUnit: false }
  if (READING_NUMBER.test(raw)) {
    const value = Number(raw.replace(/\./g, "").replace(",", "."))
    if (value === 0) return { reading: null, withoutUnit: false }
    const unit = linked ? unitFromMeter(meter ?? "") : null
    return unit ? { reading: formatReading(value, unit), withoutUnit: false } : { reading: raw, withoutUnit: true }
  }
  return { reading: raw, withoutUnit: !READING_UNIT.test(raw) }
}

/** Fecha del trabajo de una fila del historial: ingreso a taller o, si falta, el día del envío. */
const HISTORICAL_DATE = sql<string>`CASE WHEN ${mantHistoricalRecords.entryDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN left(${mantHistoricalRecords.entryDate}, 10) ELSE left(${mantHistoricalRecords.submittedAt}, 10) END`
/** Valor del campo «externo» del formulario (la columna no es estable entre formularios: se lee de la fila original). */
const HISTORICAL_EXTERNAL = sql<string | null>`(SELECT f->>'value' FROM jsonb_array_elements(${mantHistoricalRecords.fields}) AS f WHERE upper(f->>'header') LIKE '%EXTERNO%' LIMIT 1)`

const EXTERNAL_NEGATIVE = new Set(["NO", "N", "0", "FALSO", "INTERNO"])
const EXTERNAL_UNKNOWN = new Set(["", "N/A", "NA", "NO APLICA", "NINGUNO", "-"])

/**
 * Lo que dice el campo «taller externo» de un formulario. En el consolidado trae el NOMBRE del taller
 * («MAESTRANZA MELO»), así que cualquier texto que no sea un negativo explícito ni un «no aplica» es externo.
 */
export function externalFromHistorical(value: string | null): boolean | null {
  const text = (value ?? "").trim().toUpperCase()
  if (EXTERNAL_UNKNOWN.has(text)) return null
  return !EXTERNAL_NEGATIVE.has(text)
}

const EXTERNAL_AFFIRMATIVE = new Set(["SI", "SÍ", "S", "1", "VERDADERO", "EXTERNO"])

/** El nombre del taller externo cuando el formulario lo dice («MAESTRANZA MELO»); un «Sí» pelado no es un nombre. */
export function externalNameFromHistorical(value: string | null): string | null {
  const text = (value ?? "").trim()
  if (!text || externalFromHistorical(text) !== true || EXTERNAL_AFFIRMATIVE.has(text.toUpperCase())) return null
  return text
}

export async function loadHistoricalRows(filter: RowFilter): Promise<MaintenanceWorkRow[]> {
  const detail = !!filter.detail
  const rows = await db.select({
    key: mantHistoricalRecords.sourceKey,
    recordId: mantHistoricalRecords.sourceRecordId,
    date: HISTORICAL_DATE,
    entryDate: mantHistoricalRecords.entryDate,
    exitDate: mantHistoricalRecords.exitDate,
    vehicleId: mantHistoricalRecords.vehicleId,
    code: fuelVehicles.code,
    plate: fuelVehicles.plate,
    vehicleType: fuelEquipmentTypes.name,
    // Medidor efectivo del equipo (perfil o tipo): la unidad con la que se muestra la lectura del formulario.
    meter: detail ? effectiveMeterSql : sql<string | null>`NULL`,
    equipmentText: mantHistoricalRecords.equipmentText,
    worksiteId: mantHistoricalRecords.worksiteId,
    worksiteName: worksites.name,
    actionType: mantHistoricalRecords.actionType,
    kindText: mantHistoricalRecords.kindText,
    laborHours: mantHistoricalRecords.laborHours,
    external: HISTORICAL_EXTERNAL,
    // Textos largos: sólo con `detail` (si no, una constante y la base no los envía).
    description: detail ? mantHistoricalRecords.description : sql<string>`''`,
    readingText: detail ? mantHistoricalRecords.readingText : sql<string>`''`,
    orderText: detail ? mantHistoricalRecords.orderText : sql<string>`''`,
    specialties: detail ? mantHistoricalRecords.specialties : sql<string[] | null>`NULL`,
    contractText: detail ? mantHistoricalRecords.contractText : sql<string | null>`NULL`,
    qualityNotes: detail ? mantHistoricalRecords.qualityNotes : sql<string | null>`NULL`,
  })
    .from(mantHistoricalRecords)
    .leftJoin(fuelVehicles, eq(fuelVehicles.id, mantHistoricalRecords.vehicleId))
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .leftJoin(worksites, eq(worksites.id, mantHistoricalRecords.worksiteId))
    .where(and(
      eq(mantHistoricalRecords.isTest, false),
      sql`${HISTORICAL_DATE} >= ${filter.from} AND ${HISTORICAL_DATE} <= ${filter.to}`,
      // Desde el corte, el trabajo lo cuentan los registros de la plataforma: el historial no suma dos veces.
      filter.mode === "panel" ? sql`${HISTORICAL_DATE} < ${FORMS_CUTOVER_DATE}` : undefined,
      workScope(filter, mantHistoricalRecords.worksiteId, (ids) => equipmentCurrentlyInWorksites(mantHistoricalRecords.vehicleId, ids)),
      filter.vehicleIds ? inArray(mantHistoricalRecords.vehicleId, filter.vehicleIds.length ? [...filter.vehicleIds] : ["__none__"]) : undefined,
    ))
  return rows.map((row) => {
    const entry = plainDay(row.entryDate)
    const exit = plainDay(row.exitDate)
    const reading = historicalReading(row.readingText, row.meter, !!row.vehicleId)
    return {
      id: `h:${row.key}`,
      source: "historial" as const,
      reference: row.recordId ?? "",
      date: row.date,
      vehicleId: row.vehicleId,
      vehicleCode: row.code ?? null,
      vehiclePlate: row.plate ?? null,
      vehicleType: row.vehicleType ?? null,
      equipmentLabel: equipmentText(row.code, row.plate, row.equipmentText),
      worksiteId: row.worksiteId,
      worksiteName: row.worksiteName,
      actionType: isActionType(row.actionType) || row.actionType === "sin_clasificar" ? (row.actionType as ActionTypeOrUnknown) : actionTypeFromText(row.kindText),
      laborHours: row.laborHours,
      workshopDays: workshopDaysBetween(entry, exit),
      // Sin salida no hay días que acotar (igual que `workshopDays`): el historial no tiene «en taller» abierto.
      workshopDaysInPeriod: exit ? workshopDaysWithinPeriod(entry, exit, filter.today, filter.from, filter.to) : null,
      inWorkshop: false,
      external: externalFromHistorical(row.external),
      ...(detail ? {
        detail: {
          description: row.description,
          entryDate: entry,
          exitDate: exit,
          reading: reading.reading,
          readingWithoutUnit: reading.withoutUnit,
          orderText: textOrNull(row.orderText),
          responsible: externalNameFromHistorical(row.external),
          specialties: row.specialties ?? [],
          contract: textOrNull(row.contractText),
          href: `/mantencion/registros/historicos/${row.key}`,
          unlinkedEquipment: row.vehicleId === null,
          unlinkedWorksite: row.worksiteId === null,
          qualityNotes: textOrNull(row.qualityNotes),
        },
      } : {}),
    }
  })
}
