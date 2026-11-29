import { and, asc, eq, inArray, isNotNull, ne, or, sql, type AnyColumn, type SQL } from "drizzle-orm"
import { db } from "@/db"
import {
  fuelEquipmentTypes,
  fuelVehicles,
  mantEquipmentProfiles,
  mantHistoricalFindings,
  mantHistoricalInspections,
  mantHistoricalRecords,
  mantHistoricalScheduleChecks,
  mantRecordCorrectives,
  mantRecords,
  mantWorkOrders,
  mantWorkshopUpdates,
  worksites,
} from "@/db/schema"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { bucketKey, isPartialBucket, listBuckets, type ChartWindow } from "@/lib/indicators/period"
import { actionTypeFromText, isActionType, workOrderActionType, type ActionTypeOrUnknown } from "@/lib/mantencion/action-type"
import { FORMS_CUTOVER_DATE, FORMS_LAST_COUNTED_DATE } from "@/lib/mantencion/forms-cutover"
import { formatReading } from "@/lib/mantencion/format"
import { workshopState } from "@/lib/mantencion/status"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { getOperationalSettings } from "@/lib/services/system-settings"
import { equipmentCurrentlyInWorksites, equipmentScope, recordVisibility, recordVisibilitySql, type MantViewer } from "./access"
import { unitFromMeter, type MantWorksiteScope } from "./fleet"
import { effectiveMeterSql } from "./unit-sql"
import { vehicleNowInWorksitesSql, workOrderVisibility, workOrderVisibilitySql } from "./work-orders/access"

/**
 * «Trabajos de mantención» del Panel (Trinorma, R5): lo que se hizo sobre cada equipo en un período,
 * venga de donde venga. Es la unión de tres fuentes que NO se solapan (corte de los formularios de Google,
 * `lib/mantencion/forms-cutover.ts`, 2026-12-01):
 *
 * - `historial`: `mant_historical_records` sin `is_test`, **sólo antes del corte** (fecha del trabajo < 01-12-2026).
 *   Una respuesta de Forms posterior al corte queda guardada como evidencia, pero no entra en las cifras;
 * - `ot`: `mant_work_orders` no anuladas **que ya entraron a taller** (`workshop_entry_at` no nulo): una OT
 *   «Por asignar» o «Asignada» todavía no es un trabajo hecho. Su fecha es el día de ingreso (hora de Chile);
 * - `registro`: `mant_records` vigentes, **sin OT que cuente** y **desde el corte** (`work_date` >= 01-12-2026).
 *   Mientras su OT cuenta (no anulada y con ingreso a taller) el trabajo es la OT y el registro no se repite; si la
 *   OT se anuló, o nunca entró a taller, el registro firmado es el único rastro del trabajo y cuenta por sí mismo
 *   (`recordCountsOnItsOwnSql`, el complemento exacto del predicado de las OT). Antes del corte lo cuenta el historial.
 *
 * Reglas:
 * - Fecha del trabajo: historial → ingreso a taller (`entry_date`) o, si falta, el día de envío del formulario;
 *   OT → día de ingreso a taller; registro → `work_date`.
 * - Tipo: OT → `workOrderActionType`; historial → su `action_type` y, si es null, `actionTypeFromText(kind_text)`;
 *   registro → `P` preventiva, `C` correctiva. Lo que no dice uno de los tres tipos es `sin_clasificar` y se
 *   cuenta aparte, nunca como correctiva.
 * - Días en taller: salida − ingreso (fechas civiles). Sin una de las dos fechas, o con la salida antes del
 *   ingreso (dato malo), no hay cifra: queda `null` y se informa cuántas filas no la traen. Una OT o una
 *   correctiva con ingreso y sin salida cuenta hasta hoy y va marcada «en taller». Una correctiva de registro
 *   se deriva con `workshopState` (la misma regla 11 de la ficha); sin taller, `null`.
 * - Horas: historial trae las suyas; una OT, sus `labor_hours` o, si no las trae, las del registro vigente que la
 *   sigue (la misma regla que la pestaña Correctivo, UI-PAN-7); una correctiva de registro,
 *   `mant_record_correctives.hours`; una preventiva de registro no las informa (`null`).
 * - Días en taller del período (UI-PAN-8): igual que los días en taller, pero sin pasar del último día del período;
 *   sólo los usa el resumen del Panel. `workshopDays` (el total del trabajo) no cambia.
 * - Alcance: `equipmentScope` (faena de imputación de la fila); las OT además respetan su propia visibilidad
 *   (`workOrderVisibility`) y los registros la de la lista de Registros (`recordVisibility`): quien no ve OT no
 *   recibe sus filas y el Panel lo dice.
 * - `loadWorkOfVehicles` (¿hubo trabajo después del hallazgo?) es un hecho del equipo: suma historial, OT y
 *   todos los registros vigentes, **sin** el corte y sin la restricción de «sin OT».
 */

export type WorkSource = "historial" | "ot" | "registro"

export interface MaintenanceWorkRow {
  /** `h:<source_key>`, `ot:<id>` o `r:<id>`: único entre las tres fuentes. */
  id: string
  source: WorkSource
  /** Folio de la OT o del registro, o ID del consolidado (`MT-00001`); vacío si no lo trae. */
  reference: string
  /** `YYYY-MM-DD`. */
  date: string
  vehicleId: string | null
  /** «KA-1 · BCDF12», o el texto original cuando el equipo no está vinculado. */
  equipmentLabel: string
  worksiteId: string | null
  worksiteName: string | null
  actionType: ActionTypeOrUnknown
  /** Horas hombre; `null` = no informadas. */
  laborHours: number | null
  /** Días en taller; `null` = no calculables. */
  workshopDays: number | null
  /** OT con ingreso a taller y sin salida: el equipo sigue ahí. */
  inWorkshop: boolean
  /** `true` taller externo; `null` = el trabajo no lo informa. */
  external: boolean | null
  /**
   * Días en taller que caen dentro del período (UI-PAN-8): del ingreso a la salida, o a hoy si sigue en taller, sin pasar
   * del último día del período. `null` = no calculable. Lo suma `summarizeMaintenanceWork`.
   */
  workshopDaysInPeriod?: number | null
  /** Código del equipo (`fuel_vehicles.code`); `null` si no está vinculado o no tiene código. Para `VehicleIdentity` (UI-TRV-2). */
  vehicleCode?: string | null
  /** Patente del equipo; `null` si no está vinculado. */
  vehiclePlate?: string | null
  /** Tipo del equipo (`fuel_equipment_types.name`); `null` si no está vinculado. */
  vehicleType?: string | null
  /** Sólo con `detail` (el Historial de mantenciones y la línea de tiempo): el Panel no carga textos largos. */
  detail?: MaintenanceWorkDetail
}

/** Lo que el Historial de mantenciones muestra de un trabajo además de lo que suma el Panel. */
export interface MaintenanceWorkDetail {
  /** El trabajo en palabras de quien lo hizo; vacío si no lo informa. */
  description: string
  /** Fechas civiles del paso por taller, si existen. */
  entryDate: string | null
  exitDate: string | null
  /**
   * Lectura del equipo con su unidad: «40.312 km» / «1.234 h». En el historial, el número del formulario sale con la unidad
   * del equipo (UI-HIS-1); «0» o vacío es «—» (`null`); un texto que no es un número va tal cual.
   */
  reading: string | null
  /** Sólo historial: la lectura no trae unidad y el equipo no permite darla (no vinculado o sin medidor). */
  readingWithoutUnit?: boolean
  /** Nº de orden que escribieron en el formulario (el folio de la OT ya va en `reference`). */
  orderText: string | null
  /** Nombre del taller o ejecutor externo, si el trabajo lo informa. */
  responsible: string | null
  /** Claves de `SPECIALTIES`. */
  specialties: string[]
  /** Contrato del consolidado (sólo el historial). */
  contract: string | null
  /** Ficha de origen del trabajo. */
  href: string
  /** Sólo historial: a la fila le falta vincular el equipo o la faena (se resuelve en «Respuestas de formularios»). */
  unlinkedEquipment: boolean
  unlinkedWorksite: boolean
  qualityNotes: string | null
}

/** Un trabajo con su detalle (`loadMaintenanceHistory`, `loadEquipmentTimeline`). */
export type MaintenanceHistoryRow = MaintenanceWorkRow & { detail: MaintenanceWorkDetail }

export interface MaintenanceWorkQuery {
  from: string
  to: string
  /** Faena elegida; `undefined` = todas las visibles. */
  worksiteId?: string
  /** Equipo elegido (ya validado contra el alcance). */
  vehicleId?: string
  today?: string
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}/
const plainDay = (value: string | null | undefined): string | null => (value && DATE_PATTERN.test(value) ? value.slice(0, 10) : null)

function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Días entre ingreso y salida; `null` si falta una o la salida es anterior. */
export function workshopDaysBetween(entry: string | null, exit: string | null): number | null {
  if (!entry || !exit) return null
  const days = dayDiff(entry, exit)
  return days >= 0 ? days : null
}

/**
 * Días en taller que caen dentro del período `[periodFrom, periodTo]` (UI-PAN-8). El tramo va del ingreso a la salida,
 * o a hoy si sigue en taller, recortado a ambos extremos del período: un ingreso anterior al período no suma días de
 * antes. Un tramo que no toca el período suma 0. `null` sin ingreso o con una salida (o un hoy) anterior al ingreso.
 */
export function workshopDaysWithinPeriod(
  entry: string | null,
  exit: string | null,
  today: string,
  periodFrom: string,
  periodTo: string,
): number | null {
  if (!entry) return null
  const end = exit ?? today
  if (end < entry) return null
  const start = entry > periodFrom ? entry : periodFrom
  const stop = end > periodTo ? periodTo : end
  return stop > start ? dayDiff(start, stop) : 0
}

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

const SANTIAGO_DAY = (column: unknown) => sql<string | null>`to_char(${column} AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')`

function equipmentText(code: string | null, plate: string | null, fallback: string): string {
  if (code && plate) return code === plate ? code : `${code} · ${plate}`
  return code ?? plate ?? (fallback.trim() || "Equipo sin identificar")
}

/** Fecha del trabajo de una fila del historial: ingreso a taller o, si falta, el día del envío. */
const HISTORICAL_DATE = sql<string>`CASE WHEN ${mantHistoricalRecords.entryDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN left(${mantHistoricalRecords.entryDate}, 10) ELSE left(${mantHistoricalRecords.submittedAt}, 10) END`
/** Valor del campo «externo» del formulario (la columna no es estable entre formularios: se lee de la fila original). */
const HISTORICAL_EXTERNAL = sql<string | null>`(SELECT f->>'value' FROM jsonb_array_elements(${mantHistoricalRecords.fields}) AS f WHERE upper(f->>'header') LIKE '%EXTERNO%' LIMIT 1)`

interface RowFilter {
  from: string
  to: string
  scope: MantWorksiteScope
  worksiteId?: string
  vehicleIds?: readonly string[]
  /** Predicado de visibilidad de las OT; `null` = no se leen OT. */
  orderVisibility: SQL | null
  /** Predicado de visibilidad de los registros firmados; `null` = no se leen. */
  recordVisibility: SQL | null
  /**
   * `panel` aplica el corte de los formularios (historial < corte, registros >= corte y sin OT que cuente);
   * `fact` es «¿hubo trabajo en el equipo?»: sin corte y con todos los registros vigentes;
   * `timeline` es la hoja de vida de un equipo: sin corte, y los registros cuya OT cuenta no se repiten (ya los cuenta la OT).
   */
  mode: "panel" | "fact" | "timeline"
  /** Agrega `detail` a cada fila. Sin esto, las columnas de texto largo ni se leen. */
  detail?: boolean
  /**
   * «La hoja de vida sigue al equipo»: además de la faena del trabajo, entra lo hecho a un equipo que HOY está en el
   * alcance. Sin esto, las cifras cuentan sólo donde se hizo el trabajo (igual que el Panel).
   */
  followEquipment?: boolean
  today: string
}

/**
 * Alcance de una fila por la faena del trabajo; con `followEquipment`, también por la faena ACTUAL del equipo.
 * Una faena elegida explícitamente (`?faena=`) manda: no se amplía.
 */
function workScope(filter: RowFilter, worksiteColumn: AnyColumn, follow: (worksiteIds: readonly string[]) => SQL): SQL | undefined {
  const byWork = worksiteScopeSqlFor(filter.scope, worksiteColumn, filter.worksiteId)
  if (!filter.followEquipment || filter.worksiteId || filter.scope === "all" || filter.scope.length === 0) return byWork
  return or(byWork, follow(filter.scope))
}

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

const textOrNull = (value: string | null | undefined) => value?.trim() || null

async function loadHistorialRows(filter: RowFilter): Promise<MaintenanceWorkRow[]> {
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

/** «12.345 km · 1.234 h» con las lecturas que la OT declaró al ingreso; `null` si no declaró ninguna. */
function orderReading(odometer: number | null, hourmeter: number | null): string | null {
  const parts = [odometer !== null ? formatReading(odometer, "km") : null, hourmeter !== null ? formatReading(hourmeter, "h") : null].filter((part): part is string => part !== null)
  return parts.length ? parts.join(" · ") : null
}

async function loadOrderRows(filter: RowFilter): Promise<MaintenanceWorkRow[]> {
  if (!filter.orderVisibility) return []
  const detail = !!filter.detail
  const entryDay = SANTIAGO_DAY(mantWorkOrders.workshopEntryAt)
  const exitDay = SANTIAGO_DAY(mantWorkOrders.workshopExitAt)
  const rows = await db.select({
    id: mantWorkOrders.id,
    folio: mantWorkOrders.folio,
    entryDay,
    exitDay,
    vehicleId: mantWorkOrders.vehicleId,
    code: fuelVehicles.code,
    plate: fuelVehicles.plate,
    vehicleType: fuelEquipmentTypes.name,
    worksiteId: mantWorkOrders.worksiteId,
    worksiteName: worksites.name,
    actionType: mantWorkOrders.actionType,
    repair: mantWorkOrders.repair,
    maintenance: mantWorkOrders.maintenance,
    // Misma regla que la pestaña Correctivo (`looker/corrective-union.ts`, UI-PAN-7): las horas de la OT y, si no las
    // trae, las del registro vigente que la sigue. Así «Hoy» y «Correctivo» suman lo mismo.
    laborHours: sql<number | null>`coalesce(${mantWorkOrders.laborHours}, (select c.hours from mant_record_correctives c join mant_records r on r.id = c.record_id where r.work_order_id = ${mantWorkOrders.id} and r.status = 'vigente' order by r.work_date desc limit 1))::float8`,
    workshopKind: mantWorkOrders.workshopKind,
    workshopName: detail ? mantWorkOrders.workshopName : sql<string | null>`NULL`,
    workPerformed: detail ? mantWorkOrders.workPerformed : sql<string | null>`NULL`,
    repairDescription: detail ? mantWorkOrders.repairDescription : sql<string | null>`NULL`,
    observations: detail ? mantWorkOrders.observations : sql<string | null>`NULL`,
    entryOdometer: detail ? mantWorkOrders.entryOdometer : sql<number | null>`NULL`,
    entryHourmeter: detail ? mantWorkOrders.entryHourmeter : sql<number | null>`NULL`,
    specialties: detail ? mantWorkOrders.specialties : sql<string[] | null>`NULL`,
  })
    .from(mantWorkOrders)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantWorkOrders.vehicleId))
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, mantWorkOrders.worksiteId))
    .where(and(
      // Estas dos condiciones definen qué OT cuenta como trabajo. Su complemento exacto, en `recordCountsOnItsOwnSql`,
      // decide qué registros cuentan por sí mismos: si una cambia, la otra cambia con ella.
      ne(mantWorkOrders.status, "anulada"),
      // Sólo las OT que ya entraron a taller son trabajo hecho; la fecha es el día de ingreso.
      isNotNull(mantWorkOrders.workshopEntryAt),
      filter.orderVisibility,
      sql`${entryDay} >= ${filter.from} AND ${entryDay} <= ${filter.to}`,
      workScope(filter, mantWorkOrders.worksiteId, vehicleNowInWorksitesSql),
      filter.vehicleIds ? inArray(mantWorkOrders.vehicleId, filter.vehicleIds.length ? [...filter.vehicleIds] : ["__none__"]) : undefined,
    ))
  return rows.map((row) => {
    const open = !!row.entryDay && !row.exitDay
    return {
      id: `ot:${row.id}`,
      source: "ot" as const,
      reference: row.folio,
      date: row.entryDay!,
      vehicleId: row.vehicleId,
      vehicleCode: row.code ?? null,
      vehiclePlate: row.plate ?? null,
      vehicleType: row.vehicleType ?? null,
      equipmentLabel: equipmentText(row.code, row.plate, ""),
      worksiteId: row.worksiteId,
      worksiteName: row.worksiteName,
      actionType: workOrderActionType({ actionType: row.actionType, repair: row.repair, maintenance: row.maintenance }),
      laborHours: row.laborHours,
      workshopDays: open ? workshopDaysBetween(row.entryDay, filter.today) : workshopDaysBetween(row.entryDay, row.exitDay),
      workshopDaysInPeriod: workshopDaysWithinPeriod(row.entryDay, row.exitDay, filter.today, filter.from, filter.to),
      inWorkshop: open,
      external: row.workshopKind ? row.workshopKind === "externo" : null,
      ...(detail ? {
        detail: {
          description: textOrNull(row.workPerformed) ?? textOrNull(row.repairDescription) ?? textOrNull(row.observations) ?? "",
          entryDate: row.entryDay,
          exitDate: row.exitDay,
          reading: orderReading(row.entryOdometer, row.entryHourmeter),
          orderText: null,
          responsible: row.workshopKind === "externo" ? textOrNull(row.workshopName) : null,
          specialties: row.specialties ?? [],
          contract: null,
          href: `/mantencion/ot/${row.id}`,
          unlinkedEquipment: false,
          unlinkedWorksite: false,
          qualityNotes: null,
        },
      } : {}),
    }
  })
}

/**
 * ¿El registro firmado cuenta como trabajo propio? Sí cuando no tiene OT, o cuando su OT NO cuenta como trabajo:
 * es el complemento exacto del predicado de `loadOrderRows` (OT no anulada y con ingreso a taller). Así cada
 * trabajo se cuenta una sola vez y ninguno se pierde: mientras la OT cuenta, ella es el trabajo y su registro no
 * se repite; si la OT se anula después de que el mecánico firmó (REG4-1), o nunca entró a taller, el registro
 * vigente es el único rastro de lo que se hizo y no puede desaparecer del Historial, del Panel ni del Excel.
 *
 * Es sólo del estado de la OT (no de quién la ve ni de su fecha): se aplica sobre `mant_records`.
 */
export function recordCountsOnItsOwnSql(): SQL {
  return sql`(${mantRecords.workOrderId} IS NULL OR NOT EXISTS (
    SELECT 1 FROM ${mantWorkOrders} AS wo_counted
    WHERE wo_counted.id = ${mantRecords.workOrderId}
      AND wo_counted.status <> 'anulada'
      AND wo_counted.workshop_entry_at IS NOT NULL
  ))`
}

/** Los registros firmados de la plataforma como trabajos (ver la cabecera del archivo para el corte y el «sin OT que cuente»). */
async function loadRecordRows(filter: RowFilter): Promise<MaintenanceWorkRow[]> {
  if (!filter.recordVisibility) return []
  const detail = !!filter.detail
  const rows = await db.select({
    id: mantRecords.id,
    folio: mantRecords.folio,
    kind: mantRecords.kind,
    workDate: mantRecords.workDate,
    vehicleId: mantRecords.vehicleId,
    code: fuelVehicles.code,
    plate: fuelVehicles.plate,
    vehicleType: fuelEquipmentTypes.name,
    worksiteId: mantRecords.worksiteId,
    worksiteName: worksites.name,
    executorKind: mantRecords.executorKind,
    hours: mantRecordCorrectives.hours,
    inWorkshop: mantRecordCorrectives.inWorkshop,
    workshopEntryDate: mantRecordCorrectives.workshopEntryDate,
    reading: detail ? mantRecords.reading : sql<number>`0`,
    unit: detail ? mantRecords.unit : sql<string>`'km'`,
    executorName: detail ? mantRecords.executorName : sql<string>`''`,
    scheduleName: detail ? mantRecords.scheduleNameSnapshot : sql<string | null>`NULL`,
    notes: detail ? mantRecords.notes : sql<string | null>`NULL`,
    correctiveDescription: detail ? mantRecordCorrectives.description : sql<string | null>`NULL`,
  })
    .from(mantRecords)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantRecords.vehicleId))
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, mantRecords.worksiteId))
    .leftJoin(mantRecordCorrectives, eq(mantRecordCorrectives.recordId, mantRecords.id))
    .where(and(
      eq(mantRecords.status, "vigente"),
      filter.recordVisibility,
      sql`${mantRecords.workDate} >= ${filter.from} AND ${mantRecords.workDate} <= ${filter.to}`,
      // Lo que tiene una OT que cuenta ya se cuenta por la OT; antes del corte, por el historial. La hoja de vida de
      // un equipo (`timeline`) no tiene corte, pero tampoco repite lo que ya muestra su OT. Con la OT anulada (o sin
      // ingreso a taller) el registro cuenta por sí mismo, en los dos modos (REG4-1).
      filter.mode === "panel"
        ? and(recordCountsOnItsOwnSql(), sql`${mantRecords.workDate} >= ${FORMS_CUTOVER_DATE}`)
        : filter.mode === "timeline" ? recordCountsOnItsOwnSql() : undefined,
      workScope(filter, mantRecords.worksiteId, (ids) => equipmentCurrentlyInWorksites(mantRecords.vehicleId, ids)),
      filter.vehicleIds ? inArray(mantRecords.vehicleId, filter.vehicleIds.length ? [...filter.vehicleIds] : ["__none__"]) : undefined,
    ))

  // Novedades de taller sólo de las correctivas que pasaron por taller: de ahí salen la salida y los días.
  const inShopIds = rows.filter((row) => row.inWorkshop).map((row) => row.id)
  const updates = inShopIds.length
    ? await db.select({
      recordId: mantWorkshopUpdates.recordId, kind: mantWorkshopUpdates.kind, exitDate: mantWorkshopUpdates.exitDate, createdAt: mantWorkshopUpdates.createdAt,
    })
      .from(mantWorkshopUpdates)
      .where(inArray(mantWorkshopUpdates.recordId, inShopIds))
      .orderBy(asc(mantWorkshopUpdates.createdAt))
    : []
  const updatesByRecord = new Map<string, Array<{ kind: "sigue" | "salio"; createdDate: string; exitDate: string | null }>>()
  for (const update of updates) {
    const list = updatesByRecord.get(update.recordId) ?? []
    list.push({ kind: update.kind as "sigue" | "salio", createdDate: todayInChile(update.createdAt), exitDate: update.exitDate })
    updatesByRecord.set(update.recordId, list)
  }

  return rows.map((row) => {
    const corrective = row.kind === "C"
    // Mismo cálculo que la ficha del registro (regla 11); sin paso por taller no hay días que inventar.
    const state = corrective && row.inWorkshop
      ? workshopState({ inWorkshop: true, entryDate: row.workshopEntryDate, workDate: row.workDate, updates: updatesByRecord.get(row.id) ?? [] }, filter.today)
      : null
    return {
      id: `r:${row.id}`,
      source: "registro" as const,
      reference: row.folio ?? "",
      date: row.workDate,
      vehicleId: row.vehicleId,
      vehicleCode: row.code ?? null,
      vehiclePlate: row.plate ?? null,
      vehicleType: row.vehicleType ?? null,
      equipmentLabel: equipmentText(row.code, row.plate, ""),
      worksiteId: row.worksiteId,
      worksiteName: row.worksiteName,
      actionType: corrective ? "correctiva" as const : "preventiva" as const,
      laborHours: corrective ? row.hours : null,
      workshopDays: state?.daysStopped ?? null,
      // Mismo ingreso y salida que `workshopState` (la ficha del registro), recortados al período: un registro de este
      // período puede tener un ingreso a taller anterior. Sin paso por taller no hay días que acotar.
      workshopDaysInPeriod: state ? workshopDaysWithinPeriod(row.workshopEntryDate, state.exitDate, filter.today, filter.from, filter.to) : null,
      inWorkshop: !!state?.inWorkshop,
      external: row.executorKind === "externo",
      ...(detail ? {
        detail: {
          description: corrective
            ? row.correctiveDescription ?? ""
            : [textOrNull(row.scheduleName), textOrNull(row.notes)].filter((part): part is string => part !== null).join(" — "),
          entryDate: corrective ? row.workshopEntryDate : null,
          exitDate: state?.exitDate ?? null,
          reading: formatReading(row.reading, row.unit === "h" ? "h" : "km"),
          orderText: null,
          responsible: row.executorKind === "externo" ? textOrNull(row.executorName) : null,
          specialties: [],
          contract: null,
          href: `/mantencion/registros/${row.id}`,
          unlinkedEquipment: false,
          unlinkedWorksite: false,
          qualityNotes: null,
        },
      } : {}),
    }
  })
}

function sortRows(rows: MaintenanceWorkRow[]): MaintenanceWorkRow[] {
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.equipmentLabel.localeCompare(b.equipmentLabel, "es") || a.id.localeCompare(b.id))
}

export interface MaintenanceWorkResult {
  rows: MaintenanceWorkRow[]
  /** `false` = quien mira no ve órdenes de trabajo: el resultado no trae OT y el Panel lo dice. */
  includesOrders: boolean
}

/** El filtro de lectura de quien mira (alcance, visibilidad de OT y de registros); los extras son de cada vista. */
function viewerFilter(viewer: MantViewer, query: MaintenanceWorkQuery, extra: Pick<RowFilter, "mode"> & Partial<Pick<RowFilter, "detail" | "followEquipment">>): RowFilter {
  const visibility = workOrderVisibility(viewer)
  // Las OT entran sólo con visibilidad completa para el alcance (todas, o las de sus faenas). Quien ve únicamente
  // las propias no recibe un conteo parcial que parezca el de la faena: se trata como «no ve OT» y el Panel lo dice.
  const fullOrderView = visibility.kind === "all" || visibility.worksiteIds.length > 0
  return {
    from: query.from,
    to: query.to,
    scope: equipmentScope(viewer),
    ...(query.worksiteId ? { worksiteId: query.worksiteId } : {}),
    ...(query.vehicleId ? { vehicleIds: [query.vehicleId] } : {}),
    orderVisibility: fullOrderView ? workOrderVisibilitySql(visibility) : null,
    recordVisibility: recordVisibilitySql(recordVisibility(viewer)),
    today: query.today ?? todayInChile(),
    ...extra,
  }
}

async function loadRows(filter: RowFilter): Promise<MaintenanceWorkResult> {
  const [historial, orders, records] = await Promise.all([loadHistorialRows(filter), loadOrderRows(filter), loadRecordRows(filter)])
  return { rows: sortRows([...historial, ...orders, ...records]), includesOrders: filter.orderVisibility !== null }
}

/** Los trabajos del rango dentro del alcance de quien mira, del más reciente al más antiguo. */
export async function loadMaintenanceWork(viewer: MantViewer, query: MaintenanceWorkQuery): Promise<MaintenanceWorkResult> {
  return loadRows(viewerFilter(viewer, query, { mode: "panel" }))
}

export interface MaintenanceHistoryResult {
  rows: MaintenanceHistoryRow[]
  includesOrders: boolean
}

/**
 * Lo mismo que `loadMaintenanceWork` (misma regla de corte, de alcance y de pruebas: su total es el «Trabajos del
 * período» del Panel) con el detalle de cada trabajo, para el Historial de mantenciones. Con un equipo elegido,
 * la hoja de vida sigue al equipo: también entra lo hecho en la faena donde estuvo antes.
 */
export async function loadMaintenanceHistory(viewer: MantViewer, query: MaintenanceWorkQuery): Promise<MaintenanceHistoryResult> {
  const result = await loadRows(viewerFilter(viewer, query, { mode: "panel", detail: true, followEquipment: !!query.vehicleId }))
  return { rows: result.rows as MaintenanceHistoryRow[], includesOrders: result.includesOrders }
}

export interface EquipmentTimeline {
  /** Los más recientes primero, hasta `limit`. */
  rows: MaintenanceHistoryRow[]
  /** Trabajos del equipo en total (incluye los que no caben en `rows`). */
  total: number
  includesOrders: boolean
}

const TIMELINE_FROM = "1900-01-01"
const TIMELINE_TO = "9999-12-31"

/**
 * La línea de tiempo de un equipo: historial (sin pruebas, de cualquier fecha), OT que entraron a taller y registros
 * sin OT que cuente (sin OT, o con una OT anulada o sin ingreso), de cualquier fecha. Es la evidencia de UN equipo,
 * no una cifra del Panel: no aplica el corte de los formularios, así que una respuesta posterior al 01-12-2026
 * o un registro anterior a él también aparecen.
 */
export async function loadEquipmentTimeline(viewer: MantViewer, vehicleId: string, options: { limit?: number; today?: string } = {}): Promise<EquipmentTimeline> {
  const query: MaintenanceWorkQuery = { from: TIMELINE_FROM, to: TIMELINE_TO, vehicleId, ...(options.today ? { today: options.today } : {}) }
  const result = await loadRows(viewerFilter(viewer, query, { mode: "timeline", detail: true, followEquipment: true }))
  const rows = result.rows as MaintenanceHistoryRow[]
  return { rows: options.limit ? rows.slice(0, options.limit) : rows, total: rows.length, includesOrders: result.includesOrders }
}

/**
 * Trabajos de unos equipos sin filtrar por quién pregunta: sólo lo usa la comprobación «¿hubo trabajo después
 * del hallazgo?», que responde un hecho del equipo y devuelve conteos de hallazgos que ya pasaron por el
 * alcance. Con el alcance de lectura, quien no ve OT daría por «sin trabajo» un hallazgo que sí tiene una OT.
 * Es un hecho, no una cifra del Panel: no aplica el corte de los formularios y suma todos los registros vigentes.
 */
async function loadWorkOfVehicles(vehicleIds: readonly string[], from: string, to: string, today: string): Promise<MaintenanceWorkRow[]> {
  if (vehicleIds.length === 0) return []
  const filter: RowFilter = { from, to, scope: "all", vehicleIds, orderVisibility: sql`true`, recordVisibility: sql`true`, mode: "fact", today }
  const [historial, orders, records] = await Promise.all([loadHistorialRows(filter), loadOrderRows(filter), loadRecordRows(filter)])
  return [...historial, ...orders, ...records]
}

// ── Agregados del Panel (puros) ────────────────────────────────────────────

export interface WorkTypeSeriesPoint {
  key: string
  partial: boolean
  preventiva: number
  correctiva: number
  predictiva: number
  sin_clasificar: number
}

export interface WorksiteWorkRow {
  /** Id de la faena o `__sin_faena__`. */
  key: string
  name: string
  worksiteId: string | null
  count: number
  correctives: number
  /** Suma de días en taller de los trabajos que los traen. */
  workshopDays: number
  laborHours: number
}

export interface CorrectiveEquipmentRow {
  vehicleId: string
  label: string
  count: number
}

export interface MaintenanceWorkSummary {
  total: number
  byType: Record<ActionTypeOrUnknown, number>
  /** Trabajos con tipo definido: la base del % de correctivas (los «sin clasificar» van aparte). */
  classified: number
  /** `null` sin trabajos clasificados: no hay porcentaje que inventar. */
  correctivePercent: number | null
  bySource: Record<WorkSource, number>
  workshopDays: { total: number; withData: number; withoutData: number; inWorkshop: number }
  /**
   * Días en taller del período, acotados al último día del período (UI-PAN-8): la cifra que el Panel pone junto a
   * «Días fuera de servicio». `null` = ningún trabajo del período trae días calculables.
   */
  workshopDaysInPeriod: number | null
  laborHours: { total: number; withData: number; withoutData: number }
  external: number
  series: WorkTypeSeriesPoint[]
  byWorksite: WorksiteWorkRow[]
  topCorrective: CorrectiveEquipmentRow[]
}

export const SIN_FAENA_KEY = "__sin_faena__"
export const SIN_FAENA_LABEL = "Sin faena"

const round1 = (value: number) => Math.round(value * 10) / 10
const emptyByType = (): Record<ActionTypeOrUnknown, number> => ({ preventiva: 0, correctiva: 0, predictiva: 0, sin_clasificar: 0 })

/**
 * Agrega los trabajos. Las cifras (totales, por faena, equipos) miden el período `[from, to]`; la serie por
 * tipo mide la ventana del gráfico (`chart`, que contiene al período), igual que el resto del Panel.
 */
export function summarizeMaintenanceWork(
  rows: readonly MaintenanceWorkRow[],
  query: { from: string; to: string; chart: ChartWindow | { from: string; to: string; granularity: "day" | "month" }; today: string },
  topLimit = 50,
  topMin = 2,
): MaintenanceWorkSummary {
  const { chart, today } = query
  const inPeriod = rows.filter((row) => row.date >= query.from && row.date <= query.to)
  const byType = emptyByType()
  const bySource: Record<WorkSource, number> = { historial: 0, ot: 0, registro: 0 }
  const days = { total: 0, withData: 0, withoutData: 0, inWorkshop: 0 }
  let daysInPeriod = 0
  let daysInPeriodWithData = 0
  const hours = { total: 0, withData: 0, withoutData: 0 }
  let external = 0
  const sites = new Map<string, WorksiteWorkRow>()
  const equipment = new Map<string, CorrectiveEquipmentRow>()

  for (const row of inPeriod) {
    byType[row.actionType] += 1
    bySource[row.source] += 1
    if (row.workshopDays === null) days.withoutData += 1
    else { days.withData += 1; days.total += row.workshopDays }
    if (row.workshopDaysInPeriod !== null && row.workshopDaysInPeriod !== undefined) {
      daysInPeriod += row.workshopDaysInPeriod
      daysInPeriodWithData += 1
    }
    if (row.inWorkshop) days.inWorkshop += 1
    if (row.laborHours === null) hours.withoutData += 1
    else { hours.withData += 1; hours.total += row.laborHours }
    if (row.external) external += 1

    const key = row.worksiteId ?? SIN_FAENA_KEY
    const site = sites.get(key) ?? { key, name: row.worksiteName ?? SIN_FAENA_LABEL, worksiteId: row.worksiteId, count: 0, correctives: 0, workshopDays: 0, laborHours: 0 }
    site.count += 1
    if (row.actionType === "correctiva") site.correctives += 1
    site.workshopDays += row.workshopDays ?? 0
    site.laborHours += row.laborHours ?? 0
    sites.set(key, site)

    if (row.actionType === "correctiva" && row.vehicleId) {
      const item = equipment.get(row.vehicleId) ?? { vehicleId: row.vehicleId, label: row.equipmentLabel, count: 0 }
      item.count += 1
      equipment.set(row.vehicleId, item)
    }
  }

  const classified = byType.preventiva + byType.correctiva + byType.predictiva

  const keys = listBuckets(chart.from, chart.to, chart.granularity)
  const points = new Map<string, WorkTypeSeriesPoint>(keys.map((key) => [key, {
    key, preventiva: 0, correctiva: 0, predictiva: 0, sin_clasificar: 0,
    partial: isPartialBucket(key, chart.granularity, today) && chart.to >= today,
  }]))
  for (const row of rows) {
    if (row.date < chart.from || row.date > chart.to) continue
    const point = points.get(bucketKey(row.date, chart.granularity))
    if (point) point[row.actionType] += 1
  }

  return {
    total: inPeriod.length,
    byType,
    classified,
    correctivePercent: classified > 0 ? (byType.correctiva / classified) * 100 : null,
    bySource,
    workshopDays: { ...days, total: round1(days.total) },
    workshopDaysInPeriod: daysInPeriodWithData > 0 ? round1(daysInPeriod) : null,
    laborHours: { ...hours, total: round1(hours.total) },
    external,
    series: keys.map((key) => points.get(key)!),
    byWorksite: [...sites.values()]
      .map((site) => ({ ...site, workshopDays: round1(site.workshopDays), laborHours: round1(site.laborHours) }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "es")),
    topCorrective: [...equipment.values()]
      .filter((item) => item.count >= topMin)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "es"))
      .slice(0, topLimit),
  }
}

// ── Equipo elegido (filtro `?equipo=`) ─────────────────────────────────────

export interface PanelEquipment {
  id: string
  code: string | null
  plate: string
  worksiteId: string
  label: string
}

function toPanelEquipment(row: { id: string; code: string | null; plate: string; worksiteId: string }): PanelEquipment {
  return { ...row, label: equipmentText(row.code, row.plate, "") }
}

/** Equipos activos dentro del alcance (y de la faena elegida): las opciones del filtro «Equipo». */
export async function loadPanelEquipment(viewer: MantViewer, worksiteId: string | undefined): Promise<PanelEquipment[]> {
  const rows = await db.select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, worksiteId: fuelVehicles.worksiteId })
    .from(fuelVehicles)
    .where(and(eq(fuelVehicles.isActive, true), worksiteScopeSqlFor(equipmentScope(viewer), fuelVehicles.worksiteId, worksiteId)))
    .orderBy(asc(fuelVehicles.code), asc(fuelVehicles.plate))
  return rows.map(toPanelEquipment)
}

/**
 * El equipo pedido en la URL, sólo si cae dentro del alcance (y de la faena elegida). Uno inventado o de una
 * faena que no se ve devuelve `null` y el Panel lo ignora, igual que con `?faena=`.
 */
export async function resolvePanelEquipment(viewer: MantViewer, worksiteId: string | undefined, vehicleId: string | undefined): Promise<PanelEquipment | null> {
  if (!vehicleId) return null
  const [row] = await db.select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, worksiteId: fuelVehicles.worksiteId })
    .from(fuelVehicles)
    .where(and(eq(fuelVehicles.id, vehicleId), worksiteScopeSqlFor(equipmentScope(viewer), fuelVehicles.worksiteId, worksiteId)))
    .limit(1)
  return row ? toPanelEquipment(row) : null
}

/**
 * El equipo pedido, validado contra el alcance de QUIEN MIRA y no contra la faena elegida (UI-PAN-19 y UI-HIS-16). Un
 * equipo que trabajó en la faena elegida y hoy está en otra se devuelve con su faena actual (`currentWorksiteId`), para
 * que la vista lo diga sin descartarlo en silencio. Uno fuera del alcance, o inexistente, devuelve `null`, igual que
 * `resolvePanelEquipment`, que se conserva para quien sí filtra por faena.
 */
export async function resolvePanelEquipmentInScope(
  viewer: MantViewer,
  vehicleId: string | undefined,
): Promise<(PanelEquipment & { currentWorksiteId: string }) | null> {
  if (!vehicleId) return null
  const [row] = await db.select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, worksiteId: fuelVehicles.worksiteId })
    .from(fuelVehicles)
    .where(and(eq(fuelVehicles.id, vehicleId), worksiteScopeSqlFor(equipmentScope(viewer), fuelVehicles.worksiteId)))
    .limit(1)
  return row ? { ...toPanelEquipment(row), currentWorksiteId: row.worksiteId } : null
}

// ── R5: cumplimiento de pautas (formularios) ───────────────────────────────

export interface ScheduleComplianceStats {
  /** Pautas importadas del período (sin las de prueba y desde el corte, no). */
  checks: number
  /** De ellas, las que traen % de cumplimiento. */
  withCompliance: number
  /** Promedio de `compliance`, 0–100; `null` sin pautas con cumplimiento. */
  averagePercent: number | null
  /**
   * Último día que cuentan los formularios (`FORMS_LAST_COUNTED_DATE`), sólo si el período llega al corte. Así la cifra
   * se rotula «sólo formularios, hasta el …» (UI-PAN-21). `null` si el período termina antes del corte.
   */
  countedUntil: string | null
}

const SCHEDULE_DATE = sql<string>`coalesce(${mantHistoricalScheduleChecks.performedOn}, left(${mantHistoricalScheduleChecks.submittedAt}, 10))`

/**
 * Promedio de `compliance` de las pautas preventivas importadas (checklist de los formularios), sin las filas
 * de prueba. NO es el semáforo nativo del equipo (ese sale de lecturas y pautas de la plataforma): el Panel
 * rotula cada uno con su origen.
 *
 * Aplica el mismo corte que la pestaña Preventivo (`looker/preventive-checks.ts`): desde el 01-12-2026 las pautas
 * de formularios ya no cuentan, así que «Hoy» y «Preventivo» no dan dos cifras distintas (UI-PAN-21).
 */
export async function loadScheduleCompliance(viewer: MantViewer, query: MaintenanceWorkQuery): Promise<ScheduleComplianceStats> {
  const [row] = await db.select({
    checks: sql<number>`count(*)::int`,
    withCompliance: sql<number>`(count(${mantHistoricalScheduleChecks.compliance}))::int`,
    average: sql<number | null>`avg(${mantHistoricalScheduleChecks.compliance})::float8`,
  })
    .from(mantHistoricalScheduleChecks)
    .where(and(
      eq(mantHistoricalScheduleChecks.isTest, false),
      sql`${SCHEDULE_DATE} >= ${query.from} AND ${SCHEDULE_DATE} <= ${query.to}`,
      sql`${SCHEDULE_DATE} < ${FORMS_CUTOVER_DATE}`,
      worksiteScopeSqlFor(equipmentScope(viewer), mantHistoricalScheduleChecks.worksiteId, query.worksiteId),
      query.vehicleId ? eq(mantHistoricalScheduleChecks.vehicleId, query.vehicleId) : undefined,
    ))
  const average = row?.average
  return {
    checks: Number(row?.checks ?? 0),
    withCompliance: Number(row?.withCompliance ?? 0),
    averagePercent: average === null || average === undefined ? null : Math.round(Number(average) * 1000) / 10,
    // Sólo si el período llega al corte: así la cifra sale rotulada «sólo formularios, hasta el …». Sin corte no hay rótulo.
    countedUntil: query.to >= FORMS_CUTOVER_DATE ? FORMS_LAST_COUNTED_DATE : null,
  }
}

// ── R5: hallazgos «mal estado» sin trabajo ─────────────────────────────────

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
