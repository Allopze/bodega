import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm"
import { db } from "@/db"
import { costCenters, fuelVehicles, mantRecordObservations, mantRecords, mantSchedules, products, purchaseOrderItems, purchaseOrders, purchaseRequestItems, users, worksites } from "@/db/schema"
import type {
  CatalogCostCenter, CatalogEquipment, CatalogObservation, CatalogOtherEquipment, CatalogOwnRecord, CatalogSparePart, MantCatalog, MantCatalogOthers,
} from "@/lib/mantencion/contracts"
import type { MantRecordKind, MantReview, MantRecordStatus, MantUnit } from "@/lib/mantencion/types"
import type { MantViewer } from "./access"
import { listMantCatalogs, listOwnWorkshops } from "./catalogs"
import { loadFleet, type FleetRow, type MantWorksiteScope } from "./fleet"
import { schedulePools, type SchedulePool } from "./schedule-pool"
import { getCurrentScheduleSnapshots } from "./schedule-versions"
import { findAppUsers } from "./sync-app-users"
import type { SyncContext } from "./sync-auth"
import { catalogVersion } from "./sync-catalog-version"
import { OT_PERMISSIONS } from "@/lib/mantencion/work-order-states"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { purchasedForVehicleSql } from "@/lib/services/spare-parts-catalog"
import { loadCorrectionSeeds } from "./correction-seeds"
import { loadOwnRequests } from "./requests/catalog"
import { loadCatalogWorkOrders } from "./work-orders/catalog-items"
import { NP_PERMISSIONS } from "./parts-notes/access"
import { loadOwnPartsNotes } from "./parts-notes/overview"

/**
 * Catálogo que descarga la app del mecánico (`GET …/sync/catalogo`): todo lo que
 * necesita para registrar sin señal. Se arma SIEMPRE con el alcance de quien
 * pide (sus faenas), nunca con lo que el teléfono diga.
 *
 * - `alcance=mias` (por defecto): equipos activos de sus faenas, completos, más
 *   pautas, catálogos, sus últimos registros y sus observaciones.
 * - `alcance=todos`: el resto de los equipos activos, en versión liviana, para
 *   pedir la OT de un equipo de otra faena («Avisar a mi jefatura») y trabajar
 *   la que le asignen (el registro queda marcado «fuera de faena»).
 */

const OWN_RECORDS_LIMIT = 20
const OBSERVATIONS_LIMIT = 50
/**
 * Tope de repuestos que viajan en el catálogo: hoy son decenas (unos 140 bytes cada uno), y un catálogo que creciera sin
 * freno engordaría cada descarga del teléfono. Pasado el tope siguen sirviendo las líneas de texto libre.
 */
export const SPARE_PARTS_LIMIT = 5000

interface ViewerWorksites {
  /** Faenas activas propias; `"all"` = un rol global sin faenas asignadas ve todas. */
  scope: MantWorksiteScope
  all: Array<{ id: string; name: string }>
  mine: Array<{ id: string; name: string }>
}

async function resolveWorksites(viewer: MantViewer): Promise<ViewerWorksites> {
  const all = await db
    .select({ id: worksites.id, name: worksites.name })
    .from(worksites)
    .where(eq(worksites.isActive, true))
    .orderBy(worksites.name)
  const assigned = new Set(viewer.worksiteIds)
  if (assigned.size > 0) {
    const mine = all.filter((row) => assigned.has(row.id))
    return { scope: mine.map((row) => row.id), all, mine }
  }
  // Rol global sin faenas asignadas: todas. Cualquier otro sin faenas: ninguna.
  return viewer.isGlobal ? { scope: "all", all, mine: all } : { scope: [], all, mine: [] }
}

export function toCatalogEquipment(row: FleetRow): CatalogEquipment {
  const readings = row.readings.map((reading) => ({ value: reading.value, date: reading.date, source: reading.source }))
  // La lectura inicial va al final: valida (regla 2) igual que una lectura de registro.
  if (row.initialReading) readings.push({ value: row.initialReading.value, date: row.initialReading.date, source: "Lectura inicial" })
  return {
    id: row.vehicleId,
    code: row.code,
    plate: row.plate,
    noPlate: row.noPlate,
    typeName: row.typeName,
    unit: row.unit,
    brandId: row.brandId,
    brandName: row.brandName,
    model: row.model,
    worksiteId: row.worksiteId,
    worksiteName: row.worksiteName,
    scheduleId: row.scheduleId,
    features: row.features,
    readings,
    initialReading: row.initialReading,
    state: row.status.state,
    nextReading: row.status.nextReading,
    remaining: row.status.remaining,
    nextIntervalValue: row.status.nextIntervalValue,
    lastPreventive: row.status.lastPreventive,
    // Sólo lo que la app usa (duplicado y hito): el motivo de un salto es de jefatura y no baja a los teléfonos.
    recentPreventives: row.recentPreventives.map((item) => ({
      id: item.id, folio: item.folio, reading: item.reading, date: item.date, intervalValue: item.intervalValue, milestone: item.milestone,
    })),
    milestone: { covered: row.milestone.covered, unresolved: row.milestone.unresolved },
    workshop: row.workshop
      ? {
        recordId: row.workshop.recordId,
        workOrderId: row.workshop.workOrderId ?? null,
        folio: row.workshop.folio,
        entryDate: row.workshop.entryDate,
        lastActivityDate: row.workshop.lastActivityDate,
        stale: row.workshop.stale,
        daysStopped: row.workshop.daysStopped,
      }
      : null,
  }
}

const iso = (value: string) => new Date(value).toISOString()

async function loadOwnRecords(userId: string): Promise<CatalogOwnRecord[]> {
  const rows = await db
    .select({
      id: mantRecords.id,
      folio: mantRecords.folio,
      kind: mantRecords.kind,
      snapshot: mantRecords.equipmentSnapshot,
      workDate: mantRecords.workDate,
      receivedAt: mantRecords.receivedAt,
      status: mantRecords.status,
      review: mantRecords.review,
      intervalValue: mantRecords.intervalValue,
      unit: mantRecords.unit,
      workOrderId: mantRecords.workOrderId,
    })
    .from(mantRecords)
    .where(or(eq(mantRecords.registeredBy, userId), eq(mantRecords.executorUserId, userId)))
    .orderBy(desc(mantRecords.receivedAt))
    .limit(OWN_RECORDS_LIMIT)
  return rows.map((row) => ({
    id: row.id,
    folio: row.folio,
    kind: row.kind as MantRecordKind,
    equipmentCode: row.snapshot.code,
    equipmentPlate: row.snapshot.plate,
    workDate: row.workDate,
    receivedAt: iso(row.receivedAt),
    status: row.status as MantRecordStatus,
    review: row.review as MantReview,
    intervalValue: row.intervalValue,
    unit: row.unit as MantUnit,
    workOrderId: row.workOrderId ?? null,
  }))
}

async function loadObservations(userId: string): Promise<CatalogObservation[]> {
  const rows = await db
    .select({
      id: mantRecordObservations.id,
      recordId: mantRecordObservations.recordId,
      folio: mantRecords.folio,
      snapshot: mantRecords.equipmentSnapshot,
      text: mantRecordObservations.text,
      by: users.name,
      createdAt: mantRecordObservations.createdAt,
      response: mantRecordObservations.response,
    })
    .from(mantRecordObservations)
    .innerJoin(mantRecords, eq(mantRecords.id, mantRecordObservations.recordId))
    .innerJoin(users, eq(users.id, mantRecordObservations.userId))
    // Sólo lo que todavía pide respuesta: una observación ya contestada, o de un registro anulado, no vuelve al teléfono
    // (REG-3). Si no, la cola se llena de cerradas y tapa las pendientes a partir de la 50.ª.
    .where(and(
      or(eq(mantRecords.registeredBy, userId), eq(mantRecords.executorUserId, userId)),
      isNull(mantRecordObservations.response),
      eq(mantRecords.status, "vigente"),
    ))
    .orderBy(desc(mantRecordObservations.createdAt))
    .limit(OBSERVATIONS_LIMIT)
  return rows.map((row) => ({
    id: row.id,
    recordId: row.recordId,
    folio: row.folio,
    equipmentCode: row.snapshot.code,
    text: row.text,
    by: row.by,
    createdAt: iso(row.createdAt),
    response: row.response,
  }))
}

/** Centros de costo activos de las faenas de quien pide: el «Taller» al que se carga una línea de una nota sin OT. */
async function loadCostCenters(scope: MantWorksiteScope): Promise<CatalogCostCenter[]> {
  if (scope !== "all" && scope.length === 0) return []
  const rows = await db
    .select({ id: costCenters.id, name: costCenters.name, worksiteId: costCenters.worksiteId })
    .from(costCenters)
    .where(and(eq(costCenters.isActive, true), scope === "all" ? undefined : inArray(costCenters.worksiteId, scope)))
    .orderBy(asc(costCenters.name), asc(costCenters.id))
  return rows.flatMap((row) => (row.worksiteId ? [{ id: row.id, name: row.name, worksiteId: row.worksiteId }] : []))
}

/**
 * Repuestos activos del catálogo (`products.is_spare_part`), por nombre: lo que el buscador de «Pedir repuestos» ofrece
 * sin red. Sólo identidad (nombre, SKU, N° de parte, unidad): ni precios ni proveedores. Los mismos filtros de la huella
 * (`sync-catalog-version.ts`) y del servidor al validar la línea (`findLineIssueTx`).
 */
async function loadSpareParts(): Promise<CatalogSparePart[]> {
  return db
    .select({ id: products.id, name: products.name, sku: products.sku, partNumber: products.partNumber, unit: products.unitOfMeasure })
    .from(products)
    .where(and(eq(products.isSparePart, true), eq(products.isActive, true)))
    .orderBy(asc(products.name), asc(products.id))
    .limit(SPARE_PARTS_LIMIT)
}

/**
 * Tope de repuestos «Para este equipo» por equipo (formato 17): una lista corta que se lee de un vistazo, no el historial de compras.
 * Si hay más, se quedan los de la compra más reciente para ese equipo; lo que viaja va ordenado por nombre.
 */
export const EQUIPMENT_SPARE_PARTS_LIMIT = 40

/**
 * Los repuestos ya comprados para cada equipo dado (formato 17, «Para este equipo»): ids de repuestos activos, por nombre, con la
 * regla única de `purchasedForVehicleSql` (solicitud viva del equipo con una OC emitida que trae el repuesto), la misma que ordena el
 * buscador de la web. Sólo de los equipos que se pasan (los de las OT en que se pueden pedir repuestos): una consulta por equipo, que
 * son pocos, en vez de cruzar toda la flota con todo el catálogo. Un equipo sin compras no figura.
 *
 * La pertenencia la decide SÓLO esa regla. Para quedarse con los más recientes cuando pasan del tope, se ordena por la fecha de la compra
 * más reciente del repuesto para ese equipo (sólo orden: no filtra, así que no repite el estado de la solicitud ni el de la OC); al
 * devolverlos van por nombre, como el resto de las listas del buscador.
 */
async function loadEquipmentSpareParts(vehicleIds: readonly string[]): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {}
  await Promise.all([...new Set(vehicleIds)].map(async (vehicleId) => {
    const lastPurchase = sql`(
      SELECT max(${purchaseOrders.createdAt}) FROM ${purchaseOrderItems}
      INNER JOIN ${purchaseOrders} ON ${purchaseOrders.id} = ${purchaseOrderItems.purchaseOrderId}
      INNER JOIN ${purchaseRequestItems} ON ${purchaseRequestItems.id} = ${purchaseOrderItems.requestItemId}
      WHERE ${purchaseRequestItems.vehicleId} = ${vehicleId}
        AND (${purchaseRequestItems.productId} = ${products.id} OR ${purchaseOrderItems.productId} = ${products.id})
    )`
    const rows = await db
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(and(eq(products.isSparePart, true), eq(products.isActive, true), purchasedForVehicleSql(sql`${fuelVehicles.id} = ${vehicleId}`)))
      .orderBy(sql`${lastPurchase} DESC NULLS LAST`, asc(products.name), asc(products.id))
      .limit(EQUIPMENT_SPARE_PARTS_LIMIT)
    if (rows.length === 0) return
    rows.sort((a, b) => a.name.localeCompare(b.name, "es") || a.id.localeCompare(b.id))
    result[vehicleId] = rows.map((row) => row.id)
  }))
  return result
}

/** Pautas que el equipo puede usar (formato 12): la regla única de `schedule-pool.ts`, la misma que aplica el servidor al registrar. */
function withAllowedSchedules(equipment: CatalogEquipment, pools: Map<string, SchedulePool>): CatalogEquipment {
  return { ...equipment, allowedScheduleIds: [...(pools.get(equipment.id)?.allowed ?? [])] }
}

/** `alcance=mias`. */
export async function buildCatalog(
  context: Pick<SyncContext, "viewer" | "userName">,
  knownVersion?: string,
): Promise<MantCatalog> {
  const { viewer } = context
  const version = knownVersion ?? await catalogVersion(viewer, "mias")
  const places = await resolveWorksites(viewer)
  // Las OT sólo viajan al mecánico que las ejecuta y mientras el submódulo está activo.
  const withWorkOrders = viewer.permissions.includes(OT_PERMISSIONS.execute) && await isRouteOperational("/mantencion/ot")
  // Pedir repuestos sin OT y ver sus notas (con y sin OT): `mant:np:create`; `mant:np:view_own` sólo ve las propias.
  const canRequestParts = viewer.permissions.includes(NP_PERMISSIONS.create)
  const withOwnNotes = canRequestParts || viewer.permissions.includes(NP_PERMISSIONS.viewOwn)
  const [fleet, catalogs, ownWorkshops, scheduleRows, mechanics, myRecords, observations, workOrderLists, ownRequests, correctionSeeds, ownPartsNotes, partsCostCenters, spareParts] = await Promise.all([
    loadFleet({ scope: places.scope, includeRetired: false }),
    listMantCatalogs(),
    // Talleres PROPIOS que se ofrecen (activos, de una faena activa o sueltos), con su faena (formato 18): `workshops` trae
    // sólo los externos.
    listOwnWorkshops(),
    db.select({ id: mantSchedules.id }).from(mantSchedules).where(isNull(mantSchedules.deletedAt)),
    findAppUsers(db, places.scope === "all" ? {} : { worksiteIds: places.mine.map((row) => row.id) }),
    loadOwnRecords(viewer.userId),
    loadObservations(viewer.userId),
    withWorkOrders ? loadCatalogWorkOrders(viewer) : Promise.resolve(null),
    // Mis pedidos de OT «por asignar» (MEC-OT-REQ): sólo quien ejecuta OT y mientras el submódulo está activo, como las OT.
    withWorkOrders ? loadOwnRequests(viewer.userId) : Promise.resolve(null),
    // Mis registros anulados, para rehacerlos precargados (MEC-COR-3): también sólo para quien ejecuta OT, que es quien registra.
    withWorkOrders ? loadCorrectionSeeds(viewer.userId) : Promise.resolve(null),
    withOwnNotes ? loadOwnPartsNotes(viewer.userId) : Promise.resolve(null),
    canRequestParts ? loadCostCenters(places.scope) : Promise.resolve(null),
    canRequestParts ? loadSpareParts() : Promise.resolve(null),
  ])
  // «Para este equipo» (formato 17): sólo de los equipos de las OT en que se puede pedir repuestos, y sólo con permiso de pedir.
  const equipmentSpareParts = canRequestParts && workOrderLists
    ? await loadEquipmentSpareParts(workOrderLists.workOrders.filter((order) => order.status === "asignada" || order.status === "en_ejecucion").map((order) => order.vehicleId))
    : null
  // Todas las pautas vivas, no sólo las asignadas: «Elegir otra pauta» y los equipos de otras faenas las necesitan.
  const schedules = await getCurrentScheduleSnapshots(scheduleRows.map((row) => row.id))
  // Pautas que cada equipo puede usar (formato 12): la misma regla que el registro y el término de la OT.
  const pools = await schedulePools(db, fleet.map((row) => row.vehicleId))
  const brief = (entries: Array<{ id: string; name: string }>) => entries.map((entry) => ({ id: entry.id, name: entry.name }))

  return {
    version,
    generatedAt: new Date().toISOString(),
    user: { id: viewer.userId, name: context.userName, worksiteIds: places.mine.map((row) => row.id), canRequestParts, canAdjustMilestone: viewer.permissions.includes("mant:schedules:manage") },
    worksites: places.mine,
    equipment: fleet.map((row) => withAllowedSchedules(toCatalogEquipment(row), pools)),
    schedules,
    brands: brief(catalogs.brands),
    workshops: brief(catalogs.workshops),
    ownWorkshops: ownWorkshops.map((workshop) => ({ id: workshop.id, name: workshop.name, worksiteId: workshop.worksiteId, worksiteName: workshop.worksiteName })),
    drivers: brief(catalogs.drivers),
    workTypes: brief(catalogs.workTypes),
    oils: brief(catalogs.oils),
    mechanics: mechanics.filter((mechanic) => mechanic.id !== viewer.userId),
    myRecords,
    observations,
    ...(workOrderLists ?? {}),
    ...(ownRequests ? { ownRequests } : {}),
    ...(correctionSeeds ? { correctionSeeds } : {}),
    ...(ownPartsNotes ? { ownPartsNotes } : {}),
    ...(partsCostCenters ? { costCenters: partsCostCenters } : {}),
    ...(spareParts ? { spareParts } : {}),
    ...(equipmentSpareParts && Object.keys(equipmentSpareParts).length > 0 ? { equipmentSpareParts } : {}),
  }
}

/** `alcance=todos`: equipos activos FUERA de las faenas de quien pide, sin historial. */
export async function buildOthersCatalog(viewer: MantViewer, knownVersion?: string): Promise<MantCatalogOthers> {
  const version = knownVersion ?? await catalogVersion(viewer, "todos")
  const places = await resolveWorksites(viewer)
  // APP-6: una cuenta que no es global y no tiene faenas no tiene «otras» faenas con las que comparar: sin esta guarda
  // recibía la flota completa (todas las faenas eran «ajenas» para ella).
  if (!viewer.isGlobal && places.mine.length === 0) return { version, equipment: [] }
  const mineIds = new Set(places.mine.map((row) => row.id))
  const otherIds = places.all.map((row) => row.id).filter((id) => !mineIds.has(id))
  // Con `[]` `loadFleet` no devuelve filas: un rol global sin faenas ya recibió todo en `mias`.
  const fleet = otherIds.length ? await loadFleet({ scope: otherIds, includeRetired: false }) : []
  const pools = await schedulePools(db, fleet.map((row) => row.vehicleId))
  const equipment = fleet.map((row): CatalogOtherEquipment => ({
    ...withAllowedSchedules(toCatalogEquipment(row), pools),
    recentPreventives: [],
    workshop: null,
  }))
  return { version, equipment }
}
