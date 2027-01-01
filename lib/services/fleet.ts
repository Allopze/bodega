import type { Session } from "next-auth"
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  fleetOwners,
  fleetVehicleDocuments,
  fuelAnomalyCases,
  fuelAnomalyRules,
  fuelMeterReadings,
  fuelOperationRecords,
  fuelVehicleOperationalIntervals,
  fuelProviderTransactions,
  fuelVehicles,
  mantBrands,
  mantEquipmentProfiles,
  mantWorkOrders,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { recordAudit } from "@/lib/audit"
import { isGlobalRole, serviceWorksiteScope, visibleWorksiteIds, worksiteScopeSql } from "@/lib/auth/scope"
import { can } from "@/lib/auth/can"
import { accountableProviderTransactionsWhere, providerLoadCountSql } from "@/lib/combustibles/load-status"
import { providerTxKeptAmountSql, providerTxKeptQuantitySql, providerTxKeptWhereSql, operationPerformanceTaintedByPersonalUseSql } from "@/lib/combustibles/personal-use-fuel-sql"
import { isPersonalUseDay } from "@/lib/fleet/personal-use"
import { equipmentDrawingKey } from "@/lib/fleet/equipment-drawings"
import { loadPersonalUseIndex } from "@/lib/services/fleet-personal-use"
import { OPEN_ANOMALY_CASE_STATUSES } from "@/lib/combustibles/anomaly-labels"
import { acceptedMeterResetSql } from "@/lib/combustibles/meter-reset-sql"
import { getFuelProviderCoverageGaps } from "@/lib/combustibles/coverage-notice-data"
import { maxMeterRatePerDayOf, meterSeriesAdvance, meterSeriesCoversPeriod, type MeterSeriesPoint } from "@/lib/combustibles/meter-series"
import { fuelOperationOccurredAtSql } from "@/lib/combustibles/fuel-log"
import { expiringDocuments, fleetDocumentMetadataSchema, resolveNextExpiryDate } from "@/lib/validation/fleet-documents"
import { filterFleetOverviewRows, type FleetOverviewFilters, type FleetSort } from "@/lib/fleet-overview-filters"
import { compareForSort } from "@/lib/table-sort"
import { isValidReason, reasonRequiredMessage } from "@/lib/validation/reason-thresholds"
import { addMonths, chileDayStartInstant, todayInChile } from "@/lib/utils"
import {
  getVehicleWorkOrderMetrics,
  listRecentVehicleWorkOrders,
  workOrderMetricsScope,
} from "@/lib/services/mantencion/work-orders/metrics"
import { getVehiclePurchaseHistory } from "@/lib/services/vehicle-purchase-history"

/**
 * Equipos de una faena, para poblar selectores.
 *
 * Recibe una faena **ya autorizada**: el alcance de rol lo resuelve el
 * llamador, porque los dos consumidores hablan monedas distintas —las
 * pantallas de flota traen `Session` y `worksiteScopeSql`, el motor de
 * inspecciones trae `InspectionAccess` y ya llamó a `requireAccess` con esta
 * misma faena antes de llegar aquí. Bridgear ambas cuesta más código que la
 * consulta misma.
 *
 * Existía inlineada en ~8 sitios (`app/(app)/combustibles/…`, Inspecciones y
 * ejecución del PDTP); acá queda extraída para los nuevos consumidores.
 */
export async function listWorksiteVehicles(args: { worksiteId: string; activeOnly?: boolean }) {
  const conditions = [eq(fuelVehicles.worksiteId, args.worksiteId)]
  if (args.activeOnly !== false) conditions.push(eq(fuelVehicles.isActive, true))
  return db.select({
    id: fuelVehicles.id,
    plate: fuelVehicles.plate,
    code: fuelVehicles.code,
    type: fuelVehicles.type,
    meterType: fuelVehicles.meterType,
    operationalStatus: fuelVehicles.operationalStatus,
  })
    .from(fuelVehicles)
    .where(and(...conditions))
    .orderBy(fuelVehicles.plate)
}

/**
 * Cambia el estado operacional de un equipo manteniendo coherente su historial
 * de intervalos: cierra el abierto y abre el nuevo.
 *
 * Extraída porque estaba inlineada tres veces en
 * `app/(app)/combustibles/actions-module/vehicles.ts` (alta, edición y baja), y
 * el índice único parcial `fuel_vehicle_operational_intervals` garantiza **un
 * solo intervalo abierto por vehículo**: olvidar el cierre en una cuarta copia
 * revienta con violación de unicidad, no con un dato raro.
 *
 * No valida permisos: la puerta la pone cada llamador.
 */
export { setVehicleOperationalStatus } from "@/lib/services/fleet-operational-status"

/** Etiqueta estable de un equipo para congelar como evidencia: "KA-122 · ABCD-12". */
export { vehicleLabel } from "@/lib/fleet-vehicle-label"

// `worksiteId` es la faena elegida en el tablero: se intersecta con el alcance
// del rol (nunca lo reemplaza). Los llamadores sin selector de faena (/flota)
// lo omiten y conservan el alcance del rol tal cual.
/** Ventana del costo por km/hora en `getFleetOverview` — exportada para que
 *  la UI (fleet-section.tsx) rotule la ventana sin repetir el número a mano
 *  y arriesgar que diverja del servicio (CO-038). */
export const FLEET_OVERVIEW_LOOKBACK_MONTHS = 12

/** Vehículos con las relaciones que consumen la lista y la ficha. */
async function loadFleetVehicles(vehicleScope: ReturnType<typeof and>, vehicleIds?: readonly string[]) {
  return db.query.fuelVehicles.findMany({
    where: and(
      vehicleScope,
      vehicleIds ? inArray(fuelVehicles.id, [...vehicleIds]) : undefined,
    ),
    with: {
      worksite: true, responsibleUser: true, equipmentType: true, usualFuelSupplier: true,
      // El intervalo abierto es el estado «vivo» del equipo; la ficha es la
      // declaración. Si difieren, el panel lo avisa y /flota lo filtra.
      operationalIntervals: {
        where: isNull(fuelVehicleOperationalIntervals.endedAt),
        columns: { status: true },
        limit: 1,
      },
    },
    orderBy: [fuelVehicles.plate],
  })
}

/**
 * Nombre de la empresa propietaria por id (Trinorma). `fuel_vehicles` no declara la relación en Drizzle,
 * así que se resuelve con una consulta aparte sobre los ids que traen los equipos.
 */
async function loadOwnerNames(vehicles: ReadonlyArray<{ ownerId: string | null }>): Promise<Map<string, string>> {
  const ids = [...new Set(vehicles.flatMap((vehicle) => (vehicle.ownerId ? [vehicle.ownerId] : [])))]
  if (ids.length === 0) return new Map()
  const rows = await db.select({ id: fleetOwners.id, name: fleetOwners.name }).from(fleetOwners).where(inArray(fleetOwners.id, ids))
  return new Map(rows.map((row) => [row.id, row.name]))
}

/** Marca de Mantención y características por equipo: con ellas se elige su dibujo, igual que en la ficha. */
async function loadMaintenanceTraits(vehicleIds: readonly string[]): Promise<Map<string, { brand: string | null; features: readonly string[] }>> {
  if (vehicleIds.length === 0) return new Map()
  const rows = await db.select({
    vehicleId: mantEquipmentProfiles.vehicleId,
    brand: mantBrands.name,
    features: mantEquipmentProfiles.features,
  })
    .from(mantEquipmentProfiles)
    .leftJoin(mantBrands, eq(mantBrands.id, mantEquipmentProfiles.brandId))
    .where(inArray(mantEquipmentProfiles.vehicleId, [...vehicleIds]))
  return new Map(rows.map((row) => [row.vehicleId, { brand: row.brand ?? null, features: row.features ?? [] }]))
}

type FleetOverviewVehicle = Awaited<ReturnType<typeof loadFleetVehicles>>[number]

export interface FleetOverviewOptions {
  /**
   * Suma las OT abiertas de cada equipo (`openWorkOrders`, `inWorkshopNow`).
   * Opt-in: el tablero sólo cuenta vehículos y no debe pagar esta consulta. Sin
   * `mant:ot:view_*` la consulta no corre y los campos quedan en `null`.
   */
  workOrders?: boolean
  /**
   * Vehículos y documentos ya cargados por el índice de `/flota`. Evita que la
   * página repita las dos consultas para las 25 filas que acaba de indexar.
   */
  preloaded?: {
    vehicles: FleetOverviewVehicle[]
    documentsByVehicle: Map<string, Array<{ documentType: string; expiresAt: string | null }>>
  }
}

/**
 * Primer día (`YYYY-MM-DD`, civil chileno) de la ventana de `FLEET_OVERVIEW_LOOKBACK_MONTHS`.
 * Una sola definición para los litros y costos, las lecturas de medidor y el aviso de meses
 * sin datos: si cada uno la calculara por su lado, el aviso describiría otra ventana que la
 * de las cifras que advierte. `addMonths` recorta al último día del mes (29-feb no salta a marzo).
 */
function fleetOverviewSince(): string {
  return addMonths(todayInChile(), -FLEET_OVERVIEW_LOOKBACK_MONTHS)
}

export async function getFleetOverview(
  session: Session,
  worksiteId?: string,
  vehicleIds?: readonly string[],
  options: FleetOverviewOptions = {},
) {
  if (vehicleIds?.length === 0) return []
  const workOrderScope = options.workOrders ? workOrderMetricsScope(session) : null
  const canViewFuel = can(session, "combustibles:view")
  const canViewCosts = can(session, "flota:view") && can(session, "combustibles:view_costs")
  const vehicleScope = and(
    worksiteScopeSql(session, fuelVehicles.worksiteId, worksiteId),
    vehicleIds ? inArray(fuelVehicles.id, [...vehicleIds]) : undefined,
  )

  const since = fleetOverviewSince()
  const today = todayInChile()
  // La ventana es de días civiles chilenos; sus bordes se comparan como
  // instantes ISO para que el índice de `occurred_at` siga disponible.
  const sinceInstant = chileDayStartInstant(since)
  const chileDay = sql`(${fuelMeterReadings.occurredAt}::timestamptz at time zone 'America/Santiago')::date`

  // Litros, costo y cargas por vehículo salen del libro del proveedor (Copec) con la regla
  // canónica compartida con Analítica y la conciliación (C-9): `fuel_loads` —la serie
  // facturada— tiene 0 filas en producción. El alcance es el del EQUIPO, no el de la faena
  // histórica de la transacción: un equipo trasladado conserva su combustible y las filas con
  // `worksite_id` nulo (que el resolvedor de patentes no pudo atribuir) no desaparecen.
  //
  // Uso personal: la transacción de un día de uso personal del equipo no suma (el TCT mensual se
  // prorratea por días en las sumas de abajo), igual que los km: costo por km sale de los dos.
  const providerWhere = and(
    accountableProviderTransactionsWhere(),
    providerTxKeptWhereSql(),
    gte(fuelProviderTransactions.occurredAt, since),
    worksiteScopeSql(session, fuelVehicles.worksiteId, worksiteId),
    vehicleIds ? inArray(fuelProviderTransactions.vehicleId, [...vehicleIds]) : undefined,
  )

  // Un reset de medidor ACEPTADO parte la serie en esa lectura (CO-023, ítem 7); la marca la comparte
  // con el rendimiento por mes de Consumo (`acceptedMeterResetSql`).
  const acceptedResetSql = acceptedMeterResetSql()

  const [vehicles, fuelRows, meterRows, objectionRows, jumpRules, documentExpiryRows, workOrderMetrics] = await Promise.all([
    options.preloaded
      ? Promise.resolve(options.preloaded.vehicles.filter((vehicle) => !vehicleIds || vehicleIds.includes(vehicle.id)))
      : loadFleetVehicles(vehicleScope, vehicleIds),
    canViewFuel ? db
      .select({
        vehicleId: fuelProviderTransactions.vehicleId,
        totalFuelAmount: canViewCosts ? sql<number>`COALESCE(SUM(${providerTxKeptAmountSql()}), 0)` : sql<null>`null`,
        totalLiters: sql<number>`COALESCE(SUM(${providerTxKeptQuantitySql()}), 0)`,
        // Un agregado mensual TCT vale las cargas de su `detalle`, no una.
        loadCount: sql<number>`COALESCE(SUM(${providerLoadCountSql()}), 0)`,
      })
      .from(fuelProviderTransactions)
      .innerJoin(fuelVehicles, eq(fuelProviderTransactions.vehicleId, fuelVehicles.id))
      .where(and(providerWhere, isNotNull(fuelProviderTransactions.vehicleId)))
      .groupBy(fuelProviderTransactions.vehicleId) : Promise.resolve([]),
    // Lecturas de medidor de la ventana, de todas las fuentes. La fuente se
    // elige en memoria (Copec → Wialon → OnWay), pero la lectura no se filtra
    // a Copec: un equipo cubierto sólo por GPS también tiene «Km/Hr». Una
    // lectura por día y fuente reduce la consulta sin perder la serie.
    canViewFuel ? db
      .selectDistinctOn(
        [
          fuelMeterReadings.vehicleId,
          fuelMeterReadings.source,
          fuelMeterReadings.meterType,
          chileDay,
        ],
        {
          id: fuelMeterReadings.id,
          vehicleId: fuelMeterReadings.vehicleId,
          source: fuelMeterReadings.source,
          meterType: fuelMeterReadings.meterType,
          occurredAt: fuelMeterReadings.occurredAt,
          value: fuelMeterReadings.value,
          acceptedReset: acceptedResetSql,
        },
      )
      .from(fuelMeterReadings)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fuelMeterReadings.vehicleId))
      .where(and(
        // Rango sobre la columna indexada; el día sólo se usa para quedarse con
        // una lectura por día y fuente, no para filtrar.
        gte(fuelMeterReadings.occurredAt, sinceInstant),
        vehicleScope,
        vehicleIds ? inArray(fuelMeterReadings.vehicleId, [...vehicleIds]) : undefined,
      ))
      .orderBy(
        fuelMeterReadings.vehicleId,
        fuelMeterReadings.source,
        fuelMeterReadings.meterType,
        chileDay,
        desc(fuelMeterReadings.occurredAt),
        desc(fuelMeterReadings.id),
      ) : Promise.resolve([]),
    // Casos del detector que siguen ABIERTOS (`open`, `in_review`, `reopened`: los mismos que lista «Por
    // revisar») sobre lecturas de esa misma ventana. Un caso cerrado, sea resuelto o descartado y con la
    // resolución que sea, ya no pide a nadie que mire la lectura y no entra. Mismo alcance que la lectura
    // (el equipo) y, además, el del propio caso —con la faena del tablero, como las transacciones del
    // proveedor de arriba—: es el que aplica la bandeja al abrirlo, y un enlace que ésta rechazaría sería
    // peor que no avisar. Orden fijo —el más antiguo primero— para que una lectura con dos
    // casos abiertos (regresiva y salto) muestre siempre el mismo.
    canViewFuel ? db
      .select({
        readingId: fuelAnomalyCases.referenceEntityId,
        caseId: fuelAnomalyCases.id,
        ruleLabel: fuelAnomalyRules.name,
      })
      .from(fuelAnomalyCases)
      .innerJoin(fuelAnomalyRules, eq(fuelAnomalyRules.id, fuelAnomalyCases.ruleId))
      .innerJoin(fuelMeterReadings, eq(fuelMeterReadings.id, fuelAnomalyCases.referenceEntityId))
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fuelMeterReadings.vehicleId))
      .where(and(
        eq(fuelAnomalyCases.referenceEntityType, "fuel_meter_reading"),
        inArray(fuelAnomalyCases.status, [...OPEN_ANOMALY_CASE_STATUSES]),
        gte(fuelMeterReadings.occurredAt, sinceInstant),
        vehicleScope,
        vehicleIds ? inArray(fuelMeterReadings.vehicleId, [...vehicleIds]) : undefined,
        worksiteScopeSql(session, fuelAnomalyCases.worksiteId, worksiteId),
      ))
      .orderBy(fuelAnomalyCases.detectedAt, fuelAnomalyCases.id) : Promise.resolve([]),
    // Cota de avance diario de la regla `salto_medidor_implausible` (con su override por tipo de
    // equipo): el recorrido no suma lo que esa regla marca como imposible.
    canViewFuel ? db
      .select({ config: fuelAnomalyRules.config })
      .from(fuelAnomalyRules)
      .where(eq(fuelAnomalyRules.code, "salto_medidor_implausible"))
      .limit(1) : Promise.resolve([]),
    // El detalle del vehículo incluye los documentos subidos en su "próximo
    // vencimiento" (ver `getFleetVehicleDetail`); el listado los ignoraba, así
    // que un seguro cargado como documento no aparecía ni en la columna ni en
    // el banner de vencidos de /flota.
    options.preloaded
      ? Promise.resolve([] as Array<{ vehicleId: string; documentType: string; expiresAt: string | null }>)
      : db
        .select({
          vehicleId: fleetVehicleDocuments.vehicleId,
          documentType: fleetVehicleDocuments.documentType,
          expiresAt: fleetVehicleDocuments.expiresAt,
        })
        .from(fleetVehicleDocuments)
        .innerJoin(fuelVehicles, eq(fuelVehicles.id, fleetVehicleDocuments.vehicleId))
        .where(and(
          isNotNull(fleetVehicleDocuments.expiresAt),
          // Sólo la versión vigente de cada tipo: el MIN anterior tomaba también
          // las reemplazadas, así que subir la póliza nueva no sacaba al equipo
          // del atraso — seguía midiéndose contra la del año pasado.
          eq(fleetVehicleDocuments.status, "current"),
          vehicleScope,
          vehicleIds ? inArray(fleetVehicleDocuments.vehicleId, [...vehicleIds]) : undefined,
        )),
    // OT abiertas por equipo, con el alcance de OT de la sesión (no el de flota:
    // son capacidades distintas). Se acota a los equipos pedidos para no contar
    // OT de equipos que la página ni lista.
    workOrderScope
      ? getVehicleWorkOrderMetrics(workOrderScope, { worksiteId, vehicleIds })
      : Promise.resolve(null),
  ])

  const fuelByVehicle = new Map(fuelRows.map((row) => [row.vehicleId, row]))
  // Uso personal: el avance del medidor no suma los días del dueño (misma regla que el gasto de arriba).
  const personalUse = canViewFuel ? await loadPersonalUseIndex(vehicles.map((vehicle) => vehicle.id)) : null
  // Puntos por equipo + fuente + medidor. La consulta viene ordenada por fecha;
  // la fuente se elige después, una sola por equipo y medidor, para no encadenar
  // calibraciones distintas.
  const meterPointsBySeries = new Map<string, MeterSeriesPoint[]>()
  const lastReadingIdBySeries = new Map<string, string>()
  for (const row of meterRows) {
    if (!row.vehicleId) continue
    const key = `${row.vehicleId}\u0000${row.source}\u0000${row.meterType}`
    const points = meterPointsBySeries.get(key) ?? []
    points.push({ value: Number(row.value), occurredAt: row.occurredAt, acceptedReset: row.acceptedReset })
    meterPointsBySeries.set(key, points)
    lastReadingIdBySeries.set(key, row.id)
  }
  // Primer caso abierto de cada lectura (la consulta viene ordenada: gana el más antiguo).
  const openObjectionByReading = new Map<string, { caseId: string; ruleLabel: string }>()
  for (const row of objectionRows) {
    if (row.readingId && !openObjectionByReading.has(row.readingId)) {
      openObjectionByReading.set(row.readingId, { caseId: row.caseId, ruleLabel: row.ruleLabel })
    }
  }
  const jumpRule = { config: jumpRules[0]?.config ?? null }

  const currentDocumentsByVehicle = options.preloaded?.documentsByVehicle
    ?? new Map<string, Array<{ documentType: string; expiresAt: string | null }>>()
  if (!options.preloaded) {
    for (const row of documentExpiryRows) {
      currentDocumentsByVehicle.set(row.vehicleId, [
        ...(currentDocumentsByVehicle.get(row.vehicleId) ?? []),
        { documentType: row.documentType, expiresAt: row.expiresAt },
      ])
    }
  }

  const ownerNames = await loadOwnerNames(vehicles)
  return vehicles.map((vehicle) => {
    const fuel = fuelByVehicle.get(vehicle.id)
    const totalFuelAmount = canViewFuel && canViewCosts ? Number(fuel?.totalFuelAmount ?? 0) : null
    const pickSeries = (meterType: "odometer" | "hour_meter") => {
      // El horómetro de Cat (VisionLink, SMU) es el acumulado oficial del equipo y
      // va antes que el de cualquier GPS. Copec sigue primero porque es lo que se
      // tecleó en la carga. VisionLink sólo informa horómetro: en odómetro no entra.
      const sources = meterType === "hour_meter"
        ? ["copec_tct", "visionlink_api", "gps_wialon", "gps_onway"] as const
        : ["copec_tct", "gps_wialon", "gps_onway"] as const
      type SeriesSource = typeof sources[number]
      const pointsFor = (source: SeriesSource) =>
        meterPointsBySeries.get(`${vehicle.id}\u0000${source}\u0000${meterType}`) ?? []
      // Primero una fuente que cubra la ventana completa: así el costo del
      // período no se divide por un avance de pocos días.
      const covering = sources.find((source) => meterSeriesCoversPeriod(pointsFor(source), since, today))
      if (covering) return covering
      const withTwo = sources.find((source) => pointsFor(source).length >= 2)
      if (withTwo) return withTwo
      // Sin dos puntos no hay avance; para mostrar la última lectura se usa la
      // fuente con el punto más reciente, nunca una mezcla.
      let fallback: SeriesSource | null = null
      let fallbackAt = ""
      for (const source of sources) {
        const last = pointsFor(source).at(-1)
        if (last && last.occurredAt > fallbackAt) {
          fallback = source
          fallbackAt = last.occurredAt
        }
      }
      return fallback
    }
    const odometerSource = pickSeries("odometer")
    const hourMeterSource = pickSeries("hour_meter")
    const odometerPoints = odometerSource
      ? meterPointsBySeries.get(`${vehicle.id}\u0000${odometerSource}\u0000odometer`) ?? []
      : []
    const hourMeterPoints = hourMeterSource
      ? meterPointsBySeries.get(`${vehicle.id}\u0000${hourMeterSource}\u0000hour_meter`) ?? []
      : []
    const series = { odometer: odometerPoints, hour_meter: hourMeterPoints }
    const lastOdometerPoint = odometerPoints.at(-1)
    const lastHourMeterPoint = hourMeterPoints.at(-1)
    const lastOdometer = lastOdometerPoint?.value ?? null
    const lastHourMeter = lastHourMeterPoint?.value ?? null
    const meterSeriesCovered = vehicle.performanceUnit === "liters_per_hour"
      ? lastHourMeter != null && meterSeriesCoversPeriod(hourMeterPoints, since, today)
      : vehicle.performanceUnit === "km_per_liter"
        ? lastOdometer != null && meterSeriesCoversPeriod(odometerPoints, since, today)
        : lastOdometer != null
          ? meterSeriesCoversPeriod(odometerPoints, since, today)
          : lastHourMeter != null ? meterSeriesCoversPeriod(hourMeterPoints, since, today) : false
    // La columna «Km/Hr» muestra una sola serie; su fuente va al tooltip para
    // que el número no se confunda con una lectura de otro proveedor.
    const shownSource = lastOdometer != null ? odometerSource : hourMeterSource
    const shownReadingId = lastOdometer != null
      ? lastReadingIdBySeries.get(`${vehicle.id}\u0000${odometerSource}\u0000odometer`)
      : lastHourMeter != null ? lastReadingIdBySeries.get(`${vehicle.id}\u0000${hourMeterSource}\u0000hour_meter`) : undefined
    const shownReadingAt = lastOdometer != null
      ? lastOdometerPoint?.occurredAt
      : lastHourMeter != null ? lastHourMeterPoint?.occurredAt : undefined
    // El recorrido se informa en la unidad de rendimiento del equipo (km/L → km; L/h → horas) y
    // sólo con pares que el detector de anomalías no objetaría: un retroceso sin reset aceptado
    // no se suma, así que nunca sale negativo ni absurdo. `meterSeriesIncomplete` avisa que hubo
    // pares descartados y la cifra es una cota inferior.
    const isExcludedDay = personalUse ? (day: string) => isPersonalUseDay(personalUse, vehicle.id, day) : undefined
    const km = vehicle.performanceUnit === "km_per_liter"
      ? meterSeriesAdvance(series?.odometer ?? [], maxMeterRatePerDayOf(jumpRule, "km", vehicle.equipmentType?.slug), isExcludedDay)
      : null
    const hours = vehicle.performanceUnit === "liters_per_hour"
      ? meterSeriesAdvance(series?.hour_meter ?? [], maxMeterRatePerDayOf(jumpRule, "hora", vehicle.equipmentType?.slug), isExcludedDay)
      : null
    // Cruce que faltaba: el gasto del proveedor y el recorrido ya están en la
    // misma fila, pero nadie los dividía. Se informa en la unidad del equipo
    // (CLP/km o CLP/h) y sólo con ambas capacidades y un recorrido positivo.
    const kmAdvance = km?.advance ?? 0
    const hoursAdvance = hours?.advance ?? 0
    const costPerUnit = totalFuelAmount != null && meterSeriesCovered
      ? vehicle.performanceUnit === "km_per_liter" && kmAdvance > 0
        ? { value: totalFuelAmount / kmAdvance, unit: "CLP/km" as const }
        : vehicle.performanceUnit === "liters_per_hour" && hoursAdvance > 0
          ? { value: totalFuelAmount / hoursAdvance, unit: "CLP/h" as const }
          : null
      : null
    const declaredExpiries = {
      soapExpiresAt: vehicle.soapExpiresAt,
      technicalReviewExpiresAt: vehicle.technicalReviewExpiresAt,
      circulationPermitExpiresAt: vehicle.circulationPermitExpiresAt,
      insuranceExpiresAt: vehicle.insuranceExpiresAt,
    }
    const currentDocuments = currentDocumentsByVehicle.get(vehicle.id) ?? []
    return {
      id: vehicle.id,
      plate: vehicle.plate,
      /** Código interno: los equipos de carro y batea no lo tienen, y entonces los identifica la patente. */
      code: vehicle.code,
      type: vehicle.equipmentType?.name ?? vehicle.type,
      brand: vehicle.brand,
      model: vehicle.model,
      year: vehicle.year,
      isActive: vehicle.isActive,
      operationalStatus: vehicle.operationalStatus,
      stateMismatch: vehicle.isActive
        && vehicle.operationalIntervals?.[0] != null
        && vehicle.operationalIntervals[0].status !== vehicle.operationalStatus,
      worksiteId: vehicle.worksiteId,
      worksiteName: vehicle.worksite?.name ?? "Sin faena",
      responsibleName: vehicle.responsibleUser?.name ?? vehicle.responsibleUser?.email ?? null,
      /** Empresa propietaria (catálogo `fleet_owners`); `null` = sin informar. */
      ownerName: vehicle.ownerId ? (ownerNames.get(vehicle.ownerId) ?? null) : null,
      /** Marca «ubicación por confirmar»: la faena de origen está, dónde está hoy el equipo no. */
      locationPendingConfirmation: vehicle.locationPendingConfirmation,
      soapExpiresAt: vehicle.soapExpiresAt,
      technicalReviewExpiresAt: vehicle.technicalReviewExpiresAt,
      circulationPermitExpiresAt: vehicle.circulationPermitExpiresAt,
      insurancePolicyNumber: vehicle.insurancePolicyNumber,
      insuranceExpiresAt: vehicle.insuranceExpiresAt,
      nextExpiryDate: resolveNextExpiryDate(declaredExpiries, currentDocuments),
      /**
       * Tipo documental al que pertenece `nextExpiryDate` («Revisión técnica»), con la misma
       * precedencia que ella: la lista dice «Rev. técnica · vence en 9 días», no solo la fecha.
       * `null` si el equipo no tiene ninguna fecha.
       */
      nextExpiryDocumentType: expiringDocuments(declaredExpiries, currentDocuments)[0]?.documentType ?? null,
      totalFuelAmount,
      /** Gasto del proveedor ÷ recorrido del período, en la unidad del equipo. */
      fuelCostPerUnit: costPerUnit?.value ?? null,
      fuelCostPerUnitLabel: costPerUnit?.unit ?? null,
      totalLiters: canViewFuel ? Number(fuel?.totalLiters ?? 0) : null,
      loadCount: canViewFuel ? Number(fuel?.loadCount ?? 0) : null,
      lastOdometerReading: canViewFuel ? lastOdometer : null,
      lastHourMeterReading: canViewFuel ? lastHourMeter : null,
      /**
       * Instante (ISO) de la lectura que la columna «Km/Hr» muestra: la del odómetro y, a falta de éste,
       * la del horómetro —la misma sobre la que va `lastReadingObjection`—. `null` sin lectura o sin
       * `combustibles:view`. La exportación a Excel lo lleva como «fecha de la última lectura».
       */
      lastReadingAt: canViewFuel ? (shownReadingAt ?? null) : null,
      /** Fuente de la serie que alimenta «Km/Hr» y el costo por km/h. */
      meterSource: canViewFuel ? shownSource : null,
      /** La serie cubre la ventana completa; sin esto no se publica un costo por km/h. */
      meterSeriesCovered: canViewFuel ? meterSeriesCovered : null,
      /** Caso del detector aún abierto sobre la lectura que se muestra; `null` si no hay (o sin `combustibles:view`). */
      lastReadingObjection: canViewFuel && shownReadingId ? (openObjectionByReading.get(shownReadingId) ?? null) : null,
      kmDriven: km?.advance ?? null,
      hoursRun: hours?.advance ?? null,
      meterSeriesIncomplete: canViewFuel ? (km?.discardedPairs ?? 0) + (hours?.discardedPairs ?? 0) > 0 : null,
      openWorkOrders: workOrderMetrics ? (workOrderMetrics.get(vehicle.id)?.openCount ?? 0) : null,
      inWorkshopNow: workOrderMetrics ? (workOrderMetrics.get(vehicle.id)?.inWorkshopNow ?? false) : null,
    }
  })
}

export async function getFleetOverviewPage(
  session: Session,
  filters: FleetOverviewFilters,
  dates: { today: string; warningWindowEnd: string },
  pagination: { offset: number; limit: number; sort?: FleetSort },
  worksiteId?: string,
) {
  const canViewFuel = can(session, "combustibles:view")
  const canViewCosts = can(session, "flota:view") && can(session, "combustibles:view_costs")
  const vehicleScope = worksiteScopeSql(session, fuelVehicles.worksiteId, worksiteId)
  const [vehicles, documentExpiryRows] = await Promise.all([
    loadFleetVehicles(vehicleScope),
    db.select({
      vehicleId: fleetVehicleDocuments.vehicleId,
      documentType: fleetVehicleDocuments.documentType,
      expiresAt: fleetVehicleDocuments.expiresAt,
    }).from(fleetVehicleDocuments)
      .innerJoin(fuelVehicles, eq(fuelVehicles.id, fleetVehicleDocuments.vehicleId))
      .where(and(
        isNotNull(fleetVehicleDocuments.expiresAt),
        eq(fleetVehicleDocuments.status, "current"),
        vehicleScope,
      )),
  ])
  const currentDocumentsByVehicle = new Map<string, Array<{ documentType: string; expiresAt: string | null }>>()
  for (const row of documentExpiryRows) {
    currentDocumentsByVehicle.set(row.vehicleId, [
      ...(currentDocumentsByVehicle.get(row.vehicleId) ?? []),
      { documentType: row.documentType, expiresAt: row.expiresAt },
    ])
  }
  const ownerNames = await loadOwnerNames(vehicles)
  const index = vehicles.map((vehicle) => ({
    id: vehicle.id,
    plate: vehicle.plate,
    code: vehicle.code,
    brand: vehicle.brand,
    model: vehicle.model,
    type: vehicle.equipmentType?.name ?? vehicle.type,
    worksiteId: vehicle.worksiteId,
    worksiteName: vehicle.worksite?.name ?? "Sin faena",
    operationalStatus: vehicle.operationalStatus,
    stateMismatch: vehicle.isActive
      && vehicle.operationalIntervals?.[0] != null
      && vehicle.operationalIntervals[0].status !== vehicle.operationalStatus,
    responsibleName: vehicle.responsibleUser?.name ?? vehicle.responsibleUser?.email ?? null,
    ownerName: vehicle.ownerId ? (ownerNames.get(vehicle.ownerId) ?? null) : null,
    locationPendingConfirmation: vehicle.locationPendingConfirmation,
    isActive: vehicle.isActive,
    nextExpiryDate: resolveNextExpiryDate({
      soapExpiresAt: vehicle.soapExpiresAt,
      technicalReviewExpiresAt: vehicle.technicalReviewExpiresAt,
      circulationPermitExpiresAt: vehicle.circulationPermitExpiresAt,
      insuranceExpiresAt: vehicle.insuranceExpiresAt,
    }, currentDocumentsByVehicle.get(vehicle.id) ?? []),
  }))
  const filtered = filterFleetOverviewRows(index, filters, dates)
  const limit = Math.max(1, pagination.limit)
  const offset = Math.max(0, pagination.offset)
  const matchingIds = filtered.map((vehicle) => vehicle.id)
  const since = fleetOverviewSince()
  // Mismo origen y misma regla que el detalle por vehículo de `getFleetOverview` (libro del proveedor, C-9).
  const fuelWhere = and(
    accountableProviderTransactionsWhere(),
    // Uso personal: mismo criterio que el detalle por equipo de `getFleetOverview`.
    providerTxKeptWhereSql(),
    sql`left(${fuelProviderTransactions.occurredAt}, 10) >= ${since}`,
    // Mismo criterio: el total de la página sigue al equipo.
    worksiteScopeSql(session, fuelVehicles.worksiteId, worksiteId),
    inArray(fuelProviderTransactions.vehicleId, matchingIds),
  )
  // El orden va antes de cortar la página. El gasto y las OT no están en el índice: se suman sólo si se ordena por ellos,
  // y sin el permiso de verlos no se ordena (el orden mismo los dejaría deducir).
  const sortBy = async (): Promise<((vehicle: (typeof filtered)[number]) => string | number | null | undefined) | null> => {
    const key = pagination.sort?.key
    if (!key || filtered.length === 0) return null
    if (key === "totalFuelAmount") {
      if (!canViewFuel || !canViewCosts) return null
      const totals = await db.select({
        vehicleId: fuelProviderTransactions.vehicleId,
        total: sql<number>`SUM(${providerTxKeptAmountSql()})`,
      })
        .from(fuelProviderTransactions)
        .innerJoin(fuelVehicles, eq(fuelProviderTransactions.vehicleId, fuelVehicles.id))
        .where(fuelWhere)
        .groupBy(fuelProviderTransactions.vehicleId)
      const byVehicle = new Map(totals.map((row) => [row.vehicleId, Number(row.total ?? 0)]))
      return (vehicle) => byVehicle.get(vehicle.id)
    }
    if (key === "openWorkOrders") {
      const scope = workOrderMetricsScope(session)
      if (!scope) return null
      const metrics = await getVehicleWorkOrderMetrics(scope, { worksiteId, vehicleIds: matchingIds })
      return (vehicle) => metrics.get(vehicle.id)?.openCount ?? 0
    }
    return (vehicle) => vehicle[key]
  }
  const valueOf = await sortBy()
  const sortDir = pagination.sort?.dir ?? "asc"
  const matching = valueOf ? [...filtered].sort((a, b) => compareForSort(valueOf(a), valueOf(b), sortDir)) : filtered
  const pageIds = matching.slice(offset, offset + limit).map((vehicle) => vehicle.id)
  const [pageRows, fuelSummaryRows, providerGapMonths, maintenanceTraits] = await Promise.all([
    getFleetOverview(session, worksiteId, pageIds, {
      workOrders: true,
      // La página ya tiene los vehículos y documentos del índice: no se
      // vuelven a consultar para las 25 filas que va a mostrar.
      preloaded: { vehicles, documentsByVehicle: currentDocumentsByVehicle },
    }),
    canViewFuel && matchingIds.length > 0 ? db.select({
      totalAmount: canViewCosts ? sql<number>`COALESCE(SUM(${providerTxKeptAmountSql()}), 0)` : sql<null>`null`,
      totalLiters: sql<number>`COALESCE(SUM(${providerTxKeptQuantitySql()}), 0)`,
    })
      .from(fuelProviderTransactions)
      .innerJoin(fuelVehicles, eq(fuelProviderTransactions.vehicleId, fuelVehicles.id))
      .where(fuelWhere) : Promise.resolve([]),
    getFleetProviderGapMonths(session, worksiteId),
    // Última del grupo: las pruebas que simulan las consultas las esperan en este orden.
    loadMaintenanceTraits(pageIds),
  ])
  // `getFleetOverview` devuelve los equipos en su propio orden: la página va en el pedido.
  const position = new Map(pageIds.map((id, i) => [id, i]))
  const rows = [...pageRows].sort((a, b) => position.get(a.id)! - position.get(b.id)!)
  const fuelSummary = fuelSummaryRows[0]
  const totalFuelAmount = canViewFuel && canViewCosts ? Number(fuelSummary?.totalAmount ?? 0) : null
  const typeSlugByVehicle = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle.equipmentType?.slug ?? null]))
  const rowsWithDrawing = rows.map((row) => {
    const typeSlug = typeSlugByVehicle.get(row.id) ?? null
    const traits = maintenanceTraits.get(row.id)
    return {
      ...row,
      typeSlug,
      // Misma precedencia de marca que la ficha: la de Mantención y, si no, la del padrón.
      drawingKey: equipmentDrawingKey({
        code: row.code,
        brand: traits?.brand ?? (row.brand?.trim() || null),
        model: row.model?.trim() || null,
        year: row.year,
        typeSlug: typeSlug ?? "",
        features: traits?.features ?? [],
      }),
    }
  })
  return {
    rows: rowsWithDrawing,
    total: matching.length,
    limit,
    offset,
    index,
    matching,
    summary: {
      active: matching.filter((vehicle) => vehicle.isActive).length,
      totalFuelAmount,
      totalLiters: canViewFuel ? Number(fuelSummary?.totalLiters ?? 0) : null,
      /** Meses (`YYYY-MM`) de la ventana de 12 meses sin datos del proveedor: los totales de arriba no los incluyen. */
      providerGapMonths,
    },
  }
}

/**
 * Meses (`YYYY-MM`, en orden) de la ventana de 12 meses de Flota sobre los que el libro del
 * proveedor no puede decir «no se cargó combustible» (C-4): sin transacciones aceptadas ni una
 * cobertura que los cierre. Es la misma vara con que Analítica y el tablero dibujan un hueco
 * (`monthsWithoutProviderData`), aplicada a la ventana de las cifras de Flota; así «Costo
 * combustible (12 meses)», los litros y las columnas por equipo se leen con su salvedad.
 *
 * Los meses con filas son los del alcance de faena de la sesión, no los de los equipos
 * filtrados: la brecha es del proveedor, no de un equipo. Sin `combustibles:view` no hay
 * totales que advertir y devuelve `[]`.
 */
export async function getFleetProviderGapMonths(session: Session, worksiteId?: string): Promise<string[]> {
  if (!can(session, "combustibles:view")) return []
  const since = fleetOverviewSince()
  const lastMonth = todayInChile().slice(0, 7)
  const months: string[] = []
  for (let month = since.slice(0, 7); month <= lastMonth; month = addMonths(`${month}-01`, 1).slice(0, 7)) months.push(month)
  // La consulta y la vara viven en `getFuelProviderCoverageGaps`, la misma que usan los avisos de cobertura de
  // los gráficos de combustible: Flota no puede discrepar de ellos. `fromDate` conserva el día de corte de la ventana.
  const { gapMonths } = await getFuelProviderCoverageGaps(session, months, {
    worksiteId,
    fromDate: since,
    byVehicleWorksite: true,
  })
  return gapMonths
}

/** Ventana (días) del antes/después del rendimiento alrededor de la salida de taller. */
export const WORK_ORDER_IMPACT_WINDOW_DAYS = 30

/**
 * Rendimiento promedio del log operacional ±30 días alrededor de la salida de taller de cada OT
 * cerrada. Una sola agregación para todas (sin una consulta por fila, CO-042). La fecha de salida
 * se lee en hora de Chile: `fecha` del log es un día civil chileno. Lo pide quien muestra las OT
 * del equipo (la pestaña Mantención de la ficha; Flota, sólo para quien no ve Mantención) y
 * sólo con `combustibles:view`: es un dato del log de combustible.
 */
export async function getWorkOrderConsumptionImpact(
  workOrders: ReadonlyArray<{ id: string; status: string; workshopExitAt: string | null }>,
): Promise<Array<{ workOrderId: string; avgBefore: number | null; avgAfter: number | null }>> {
  const closedWithExit = workOrders.filter((workOrder) => workOrder.status === "cerrada" && workOrder.workshopExitAt)
  if (closedWithExit.length === 0) return []
  const exitDate = sql`(${mantWorkOrders.workshopExitAt} AT TIME ZONE 'America/Santiago')::date`
  const rows = await db.select({
    workOrderId: mantWorkOrders.id,
    avgBefore: sql<number | null>`avg(${fuelOperationRecords.rendimiento}) filter (where ${fuelOperationRecords.fecha} < to_char(${exitDate}, 'YYYY-MM-DD'))`,
    avgAfter: sql<number | null>`avg(${fuelOperationRecords.rendimiento}) filter (where ${fuelOperationRecords.fecha} > to_char(${exitDate}, 'YYYY-MM-DD'))`,
  }).from(mantWorkOrders).leftJoin(fuelOperationRecords, and(
    eq(fuelOperationRecords.vehicleId, mantWorkOrders.vehicleId),
    isNotNull(fuelOperationRecords.rendimiento),
    // Uso personal: el rendimiento de un día en que el dueño tenía el equipo, o del primer
    // registro después (se midió contra uno de antes), no cuenta para juzgar la salida de taller.
    sql`not ${operationPerformanceTaintedByPersonalUseSql()}`,
    // `fecha` es texto «YYYY-MM-DD»: se compara contra `to_char`, que
    // devuelve el mismo formato, para que ambos extremos queden inclusivos.
    sql`${fuelOperationRecords.fecha} >= to_char(${exitDate} - (${WORK_ORDER_IMPACT_WINDOW_DAYS} * INTERVAL '1 day'), 'YYYY-MM-DD')`,
    sql`${fuelOperationRecords.fecha} <= to_char(${exitDate} + (${WORK_ORDER_IMPACT_WINDOW_DAYS} * INTERVAL '1 day'), 'YYYY-MM-DD')`,
  )).where(inArray(mantWorkOrders.id, closedWithExit.map((workOrder) => workOrder.id)))
    .groupBy(mantWorkOrders.id)
  return rows.map((row) => ({ ...row, avgBefore: row.avgBefore == null ? null : Number(row.avgBefore), avgAfter: row.avgAfter == null ? null : Number(row.avgAfter) }))
}

/**
 * La pestaña Flota de la ficha. `includeMaintenance: false` no carga las OT ni las compras: las
 * muestra la pestaña Mantención y no se repiten (sólo las pide quien no ve esa pestaña).
 */
export async function getFleetVehicleDetail(session: Session, id: string, options: { includeMaintenance?: boolean } = {}) {
  const includeMaintenance = options.includeMaintenance ?? true
  const canViewFuel = can(session, "combustibles:view")
  const workOrderScope = workOrderMetricsScope(session)
  const scopedWorksites = isGlobalRole(session) ? null : visibleWorksiteIds(session)
  const vehicle = await db.query.fuelVehicles.findFirst({
    where: eq(fuelVehicles.id, id),
    with: { worksite: true, responsibleUser: true, equipmentType: true, usualFuelSupplier: true },
  })
  if (!vehicle) return null
  if (scopedWorksites !== null && !scopedWorksites.includes(vehicle.worksiteId)) {
    return null
  }

  const [documents, currentOperation, providerReadings, operatorCounts, operationalIntervals, recentWorkOrders, recentPurchases] = await Promise.all([
    db.query.fleetVehicleDocuments.findMany({
      // FLO-003: la ficha muestra el historial de versiones, no las anuladas.
      // Una anulación es un error corregido, no una versión del documento.
      where: and(
        eq(fleetVehicleDocuments.vehicleId, id),
        ne(fleetVehicleDocuments.status, "voided"),
      ),
      // Vigentes primero y, dentro de cada grupo, por vencimiento: el historial
      // se conserva visible pero no se confunde con lo que rige hoy.
      // `status` es texto, así que el orden alfabético pone `current` antes que
      // `replaced`; con `desc` los reemplazados encabezaban la lista, al revés
      // de lo que este comentario promete.
      orderBy: [asc(fleetVehicleDocuments.status), fleetVehicleDocuments.expiresAt],
    }),
    // Log operacional de combustible: fecha real por carga (a diferencia de
    // fuelLoads, que solo trae odómetro/horómetro cuando se digitó a mano).
    // Orden por instante real (fecha+hora), no sólo `fecha`: dos cargas del
    // mismo día devolvían un ganador arbitrario como "última lectura" (CO-023).
    // Sólo filas con medidor: el log admite cargas sin lectura digitada y, sin
    // este filtro, la más reciente sin horómetro dejaba la ficha en "—"
    // ocultando lecturas anteriores que sí existen.
    canViewFuel ? db.query.fuelOperationRecords.findMany({
      where: and(eq(fuelOperationRecords.vehicleId, id), isNotNull(fuelOperationRecords.horometro)),
      columns: {
        id: true,
        fecha: true,
        horometro: true,
        medidoPor: true,
        operador: true,
      },
      orderBy: [desc(fuelOperationOccurredAtSql()), desc(fuelOperationRecords.createdAt)],
      // La ficha sólo muestra la última lectura; traer 20 filas era trabajo
      // descartado en cada apertura.
      limit: 1,
    }) : Promise.resolve([]),
    // Lectura del proveedor (Copec): la misma fuente que la columna «Km/Hr» de
    // la lista. La ficha la muestra aparte del log de cargas para que las dos
    // cifras no se lean como si fueran la misma.
    canViewFuel ? db.select({
      meterType: fuelMeterReadings.meterType,
      value: fuelMeterReadings.value,
      occurredAt: fuelMeterReadings.occurredAt,
    })
      .from(fuelMeterReadings)
      .where(and(
        eq(fuelMeterReadings.vehicleId, id),
        eq(fuelMeterReadings.source, "copec_tct"),
      ))
      .orderBy(desc(fuelMeterReadings.occurredAt), desc(fuelMeterReadings.id))
      .limit(20) : Promise.resolve([]),
    canViewFuel ? db
      .select({ operador: fuelOperationRecords.operador, count: sql<number>`COUNT(*)` })
      .from(fuelOperationRecords)
      .where(and(eq(fuelOperationRecords.vehicleId, id), isNotNull(fuelOperationRecords.operador)))
      .groupBy(fuelOperationRecords.operador)
      .orderBy(desc(sql`COUNT(*)`))
      .limit(5) : Promise.resolve([]),
    db.query.fuelVehicleOperationalIntervals.findMany({
      where: eq(fuelVehicleOperationalIntervals.vehicleId, id),
      with: { changedByUser: { columns: { name: true, email: true } } },
      orderBy: [desc(fuelVehicleOperationalIntervals.startedAt)],
      limit: 25,
    }),
    // Últimas 10 OT del equipo; `null` (no `[]`) sin la capacidad, para que la
    // ficha no pinte «sin órdenes de trabajo» a quien no puede verlas.
    includeMaintenance && workOrderScope ? listRecentVehicleWorkOrders(workOrderScope, id, 10) : Promise.resolve(null),
    // Repuestos y servicios comprados para el equipo (solicitud → OC → costo). El costo de una
    // compra es información de compras: `purchasing:view`. `null` (no `[]`) sin ella, para que la
    // ficha no pinte «sin compras» a quien no puede verlas.
    includeMaintenance && can(session, "purchasing:view") ? getVehiclePurchaseHistory(id, undefined, serviceWorksiteScope(session)) : Promise.resolve(null),
  ])

  const workOrderConsumptionImpact = canViewFuel ? await getWorkOrderConsumptionImpact(recentWorkOrders ?? []) : []

  return {
    vehicle,
    documents,
    recentWorkOrders,
    recentPurchases,
    workOrderConsumptionImpact,
    // Última lectura de horómetro/odómetro con fecha real, y los operadores
    // más frecuentes — derivados del log operacional de combustible.
    currentReading: currentOperation[0] ?? null,
    // Misma lectura que la lista, pero de la fuente del proveedor: la ficha
    // muestra ambas y dice de dónde sale cada una.
    providerReading: (() => {
      const odometer = providerReadings.find((row) => row.meterType === "odometer")
      const hourMeter = providerReadings.find((row) => row.meterType === "hour_meter")
      const selected = odometer ?? hourMeter
      if (!selected) return null
      return {
        odometer: odometer?.value ?? null,
        hourMeter: hourMeter?.value ?? null,
        occurredAt: selected.occurredAt,
      }
    })(),
    topOperators: operatorCounts.map((o) => ({ operador: o.operador!, count: Number(o.count) })),
    operationalIntervals,
    nextExpiryDate: resolveNextExpiryDate({
      soapExpiresAt: vehicle.soapExpiresAt,
      technicalReviewExpiresAt: vehicle.technicalReviewExpiresAt,
      circulationPermitExpiresAt: vehicle.circulationPermitExpiresAt,
      insuranceExpiresAt: vehicle.insuranceExpiresAt,
    }, documents.filter((document) => document.status === "current")),
  }
}

/* ── Document management ────────────────────────────────────────────────────── */

export interface UploadFleetDocumentInput {
  vehicleId: string
  documentType: string
  fileName: string
  filePath: string
  fileSize: number
  mimeType: string
  expiresAt?: string | null
}

export async function uploadFleetDocument(
  input: UploadFleetDocumentInput,
  session: Session,
  worksiteIds: string[] | "all",
): Promise<string> {
  if (!can(session, "flota:manage_documents")) throw new Error("Sin permisos para administrar documentos de flota")
  if (!input.fileName || !input.filePath) throw new Error("Archivo requerido")
  // El servicio es el punto compartido: repite la taxonomía y la fecha civil en
  // vez de confiar en que su llamador validó.
  const metadata = fleetDocumentMetadataSchema.parse({
    vehicleId: input.vehicleId,
    documentType: input.documentType,
    expiresAt: input.expiresAt ?? null,
  })

  const vehicle = await db.query.fuelVehicles.findFirst({
    where: eq(fuelVehicles.id, input.vehicleId),
    columns: { id: true, worksiteId: true },
  })
  if (!vehicle) throw new Error("Vehículo no encontrado")
  if (worksiteIds !== "all" && !worksiteIds.includes(vehicle.worksiteId)) {
    throw new Error("Sin acceso a la faena de este vehículo")
  }

  const docId = nanoid()
  const now = new Date().toISOString()
  await db.transaction(async (tx) => {
    // La versión anterior del mismo tipo deja de ser vigente en la misma
    // transacción: si se insertara la nueva sin retirar la vieja, el índice
    // único la rechazaría y —antes de existir ese índice— el vencimiento del
    // equipo lo seguía decidiendo la póliza reemplazada.
    // En dos pasos y en este orden: retirar la vigente libera el índice único
    // parcial —si no, el INSERT choca con ella—, y el puntero `supersededBy`
    // sólo puede escribirse una vez que la fila nueva existe.
    const [superseded] = await tx.update(fleetVehicleDocuments)
      .set({ status: "replaced", supersededAt: now })
      .where(and(
        eq(fleetVehicleDocuments.vehicleId, input.vehicleId),
        eq(fleetVehicleDocuments.documentType, metadata.documentType),
        eq(fleetVehicleDocuments.status, "current"),
      ))
      .returning({ id: fleetVehicleDocuments.id })

    await tx.insert(fleetVehicleDocuments).values({
      id: docId,
      vehicleId: input.vehicleId,
      documentType: metadata.documentType,
      fileName: input.fileName,
      filePath: input.filePath,
      fileSize: input.fileSize,
      mimeType: input.mimeType,
      expiresAt: metadata.expiresAt ?? null,
      status: "current",
      uploadedBy: session.user.id,
    })

    if (superseded) {
      await tx.update(fleetVehicleDocuments)
        .set({ supersededBy: docId })
        .where(eq(fleetVehicleDocuments.id, superseded.id))
    }

    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "create",
      entityType: "fleet_document",
      entityId: docId,
      newState: {
        vehicleId: input.vehicleId,
        documentType: metadata.documentType,
        fileName: input.fileName,
        supersedes: superseded?.id ?? null,
      },
    }, tx)
  })

  return docId
}

/**
 * `FLO-003` (auditoría 2026-09-14), patrón P5: esto borraba la fila y el
 * archivo. Ahora **anula**: la fila queda con motivo, responsable y fecha, y el
 * documento sigue en disco. Conserva el nombre `deleteFleetDocument` porque es
 * lo que la pantalla llama «eliminar» y renombrar la acción no cambiaría nada
 * de lo que importa; lo que cambió es lo que hace.
 */
export async function deleteFleetDocument(
  documentId: string,
  session: Session,
  worksiteIds: string[] | "all",
  reason?: string,
): Promise<void> {
  if (!can(session, "flota:manage_documents")) throw new Error("Sin permisos para administrar documentos de flota")
  const document = await db.query.fleetVehicleDocuments.findFirst({
    where: eq(fleetVehicleDocuments.id, documentId),
  })
  if (!document) throw new Error("Documento no encontrado")

  const vehicle = await db.query.fuelVehicles.findFirst({
    where: eq(fuelVehicles.id, document.vehicleId),
    columns: { id: true, worksiteId: true },
  })
  if (!vehicle) throw new Error("Vehículo no encontrado")
  if (worksiteIds !== "all" && !worksiteIds.includes(vehicle.worksiteId)) {
    throw new Error("Sin acceso a la faena de este vehículo")
  }

  const trimmedReason = (reason ?? "").trim()
  if (!isValidReason(trimmedReason)) throw new Error(reasonRequiredMessage("por qué se anula el documento"))
  if (document.status === "voided") throw new Error("El documento ya está anulado")

  let promotedId: string | null = null
  const now = new Date().toISOString()
  await db.transaction(async (tx) => {
    // FLO-5: lo leído arriba puede haber cambiado antes de abrir la transacción. Se bloquean el
    // documento y su equipo, se revalida la faena (un traslado concurrente pudo mover el equipo
    // fuera del alcance de quien anula) y el cambio de estado lleva la guarda `<> 'voided'`: dos
    // anulaciones simultáneas del mismo documento dejaban dos auditorías.
    const [lockedDocument] = await tx.select().from(fleetVehicleDocuments)
      .where(eq(fleetVehicleDocuments.id, documentId)).for("update")
    if (!lockedDocument) throw new Error("Documento no encontrado")
    const [lockedVehicle] = await tx.select({ worksiteId: fuelVehicles.worksiteId }).from(fuelVehicles)
      .where(eq(fuelVehicles.id, lockedDocument.vehicleId)).for("update")
    if (!lockedVehicle) throw new Error("Vehículo no encontrado")
    if (worksiteIds !== "all" && !worksiteIds.includes(lockedVehicle.worksiteId)) {
      throw new Error("Sin acceso a la faena de este vehículo")
    }
    const [voided] = await tx.update(fleetVehicleDocuments).set({
      status: "voided",
      voidedAt: now,
      voidedBy: session.user.id,
      voidReason: trimmedReason,
    }).where(and(eq(fleetVehicleDocuments.id, documentId), ne(fleetVehicleDocuments.status, "voided")))
      .returning({ id: fleetVehicleDocuments.id })
    if (!voided) throw new Error("El documento ya está anulado")
    // Si el anulado era el vigente, la versión inmediatamente anterior vuelve a
    // serlo: dejar el tipo sin vigente apaga su alerta de vencimiento en vez de
    // devolverla al último dato conocido.
    if (lockedDocument.status === "current") {
      const [previous] = await tx.select({ id: fleetVehicleDocuments.id })
        .from(fleetVehicleDocuments)
        .where(and(
          eq(fleetVehicleDocuments.vehicleId, lockedDocument.vehicleId),
          eq(fleetVehicleDocuments.documentType, lockedDocument.documentType),
          eq(fleetVehicleDocuments.status, "replaced"),
        ))
        .orderBy(desc(fleetVehicleDocuments.createdAt))
        .limit(1)
      if (previous) {
        await tx.update(fleetVehicleDocuments)
          .set({ status: "current", supersededAt: null, supersededBy: null })
          .where(eq(fleetVehicleDocuments.id, previous.id))
        promotedId = previous.id
      }
    }

    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "update",
      entityType: "fleet_document",
      entityId: documentId,
      oldState: { vehicleId: lockedDocument.vehicleId, documentType: lockedDocument.documentType, fileName: lockedDocument.fileName, status: lockedDocument.status },
      newState: { status: "voided", promotedToCurrent: promotedId },
      reason: trimmedReason,
    }, tx)
  })

  // El archivo **no** se borra: es el respaldo que puede pedirse en una
  // fiscalización, y la fila anulada lo sigue apuntando.
}
