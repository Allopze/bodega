import { createHash } from "node:crypto"
import { sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core"
import { db } from "@/db"
import {
  costCenters,
  fuelEquipmentTypes, fuelVehicles, mantBrands, mantDrivers, mantEquipmentProfiles, mantOils, mantRecordObservations,
  mantMechanicRequests, mantPartsAllocations, mantPartsAllocationSources, mantPartsNoteEvents, mantPartsNoteItems, mantPartsNotes, purchaseOrders,
  purchaseRequestItems, purchaseRequests,
  mantRecordMilestones, mantRecords, mantRecordVoids, mantSchedules, mantScheduleVersions, mantWorkOrderEvents, mantWorkOrderItems, mantWorkOrders, mantWorkshops,
  mantWorkshopUpdates, mantWorkTypes, products, receipts, rolePermissions, userPermissions, userRoles, users, worksites, worksiteUsers,
} from "@/db/schema"
import { OT_PERMISSIONS } from "@/lib/mantencion/work-order-states"
import { NP_PERMISSIONS } from "./parts-notes/access"
import { ORDER_PENDING_STATUSES } from "./parts-notes/overview"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { todayInChile } from "@/lib/utils"
import type { MantViewer } from "./access"

/**
 * Versión (ETag) del catálogo de la app: una huella barata de «¿cambió algo que
 * este mecánico vería?». Una sola consulta de agregados (máximo de las marcas de
 * tiempo y conteo de cada tabla que alimenta el catálogo), más lo propio de la
 * persona (sus faenas y permisos) y la fecha de hoy, porque los días detenido y
 * el «sin actualizar» del taller cambian con el calendario aunque no cambie
 * ninguna fila.
 *
 * Es una heurística de caché: un falso «cambió» sólo cuesta una descarga de
 * más; un falso «no cambió» no puede ocurrir mientras cada tabla de abajo
 * actualice su marca de tiempo al editarse (el conteo cubre los borrados).
 */

/** Súbelo cuando cambie la FORMA de la respuesta del catálogo: invalida las cachés de los teléfonos. */
// 4 (2026-11): `equipment[].workshop.workOrderId`, para abrir la OT del equipo en taller.
// 5 (2026-11-22): estado `sin_preventiva` y `equipment[].lastPreventive.origin/evidence` (preventiva
//    declarada anterior a la plataforma, Trinorma).
// 6 (2026-11-26): `workOrders[].partsNotes` y `partsAvailable` (notas de pedido y repuestos reservados por OT, ADR
//    mantención 0001).
// 7 (2026-11-27): `ownPartsNotes` (mis notas de pedido, con y sin OT), `costCenters` y `user.canRequestParts` (notas de
//    pedido sin OT desde el teléfono, ADR 0001).
// 8 (2026-11-27): `spareParts` (repuestos activos del catálogo para buscarlos al pedir; sólo con `mant:np:create`).
// 9 (2026-11-29): `workOrders[].currentWorksiteName` y `outOfWorksite` según la faena ACTUAL del equipo (no la de imputación),
//    y `myRecords[].workOrderId` para «Crear registro corregido» con su OT (UI-APP-11, UI-APP-12).
// 10 (2026-11-30): hitos de la preventiva (UI-PAN-6). `equipment[].milestone` y `recentPreventives[].milestone`, y
//    `user.canAdjustMilestone`; sobre todo, `nextReading` / `nextIntervalValue` / `state` cambian de valor (la próxima sale
//    del hito siguiente al cubierto, no de la lectura redondeada) SIN que ninguna fila de `mant_records` se toque: sin este
//    bump la huella no cambiaría y los teléfonos seguirían con el estado viejo.
// 11 (2026-12): `equipment[].features` (características del equipo, matrices de pautas): decide qué puntos de la pauta le tocan.
//    Un cambio de características sube `mant_equipment_profiles.updated_at`, que ya es una fuente de la huella.
// 12 (2026-12): `equipment[].allowedScheduleIds`, las pautas que el equipo puede usar (la suya y las de su tipo). La app elige
//    la pauta entre ellas; sin el campo ofrece sólo la propia. Las pautas y los tipos ya alimentan la huella (`mant_schedules`,
//    `mant_equipment_profiles`, `fuel_vehicles`), así que un cambio de pauta de un equipo del tipo sube la versión.
// 13 (2026-12-14): `partsNotes[].statusSince` y `partsNotes[].estimatedDelivery` (cuándo llega una nota de pedido, MEC-NP-1); la
//    fecha sale de `purchase_orders` y el «desde cuándo» de `mant_parts_note_events`, ahora fuentes de la huella.
// 14 (2026-12-14): `ownRequests` (mis pedidos de OT «por asignar», MEC-OT-REQ): «Esperando OT» en el inicio de la app. La fuente es
//    `mant_mechanic_requests` (alta de un pedido) más `mant_work_orders` (que la OT salga de «por asignar» ya es una fuente de la huella).
// 15 (2026-12-14): `ownRequests` suma las correcciones que pedí y siguen abiertas (`kind: "correction"` con `target`, MEC-COR-1): «Corrección
//    pedida» en el registro, el ingreso y la nota. «Abierta» se deduce del estado del destino (registro, OT, nota), ya fuentes de la huella.
// 16 (2026-12-14): `correctionSeeds` (los datos de mis registros anulados en los últimos 14 días, sin fotos, para rehacerlos precargados,
//    MEC-COR-3). Una anulación sube `mant_records.updated_at` y suma una fila en `mant_record_voids` (fuente de la huella desde ahora); su
//    corrección (un registro nuevo que la nombra con `corrects_record_id`) sube `mant_records.received_at`. La ventana de 14 días cambia con el
//    calendario, y `todayInChile()` ya es parte de la huella.
// 17 (2026-12-14): `equipmentSpareParts` (los repuestos ya comprados para el equipo de cada OT abierta, «Para este equipo» al pedir
//    repuestos, MEC-APP-3). Sale de las solicitudes de un equipo y de sus OC emitidas: las OC pendientes ya eran fuente de la huella
//    (`purchaseOrders`, por donde entra una compra nueva), y desde este formato también lo son las solicitudes con equipo
//    (`purchaseRequestItems`, `purchaseRequests`), porque cancelar o rechazar la solicitud saca el repuesto de la lista aunque la OC
//    siga emitida.
// 18 (2026-12-17): `ownWorkshops` (talleres propios con su faena), `workOrders[].executionWorksiteId/Name` y `entry.workshopName` sin el
//    texto de relleno; `workshops` deja fuera los propios. Sus fuentes ya alimentan la huella: `mant_workshops` (alta, edición, desactivación,
//    tipo y faena del taller: toda edición del catálogo sella `updated_at`) y `worksites` (el nombre de la faena del taller y su
//    cierre, que deja de ofrecer sus talleres propios: `setWorksiteActive` sella `updated_at`).
export const CATALOG_FORMAT = 18

/** Tabla, sus marcas de tiempo y, si el catálogo sólo trae un subconjunto de sus filas, el filtro que lo define. */
type Source = readonly [AnyPgTable, readonly AnyPgColumn[], SQL?]

const SOURCES: readonly Source[] = [
  [mantRecords, [mantRecords.receivedAt, mantRecords.updatedAt]],
  // Hitos de las preventivas (formato 10): una confirmación de jefatura o el backfill cambian la próxima del equipo sin tocar el registro firmado.
  [mantRecordMilestones, [mantRecordMilestones.updatedAt, mantRecordMilestones.createdAt]],
  // Anulaciones (formato 16): el registro anulado de los últimos 14 días es la fuente de «Crear registro corregido» precargado.
  [mantRecordVoids, [mantRecordVoids.createdAt]],
  [mantWorkshopUpdates, [mantWorkshopUpdates.receivedAt]],
  // Órdenes de trabajo (2026-11): lo que el mecánico ve de sus OT. Formato 3: sin las «por asignar» (ya no se toman).
  [mantWorkOrders, [mantWorkOrders.updatedAt]],
  [mantWorkOrderItems, [mantWorkOrderItems.markedAt, mantWorkOrderItems.createdAt]],
  [mantWorkOrderEvents, [mantWorkOrderEvents.createdAt]],
  // Mis pedidos de OT y de corrección (formatos 14 y 15): un pedido nuevo cambia lo que el mecánico ve («Esperando OT»).
  [mantMechanicRequests, [mantMechanicRequests.createdAt]],
  [mantRecordObservations, [mantRecordObservations.createdAt, mantRecordObservations.respondedAt]],
  // Notas de pedido y reservas por OT (formato 6): una NP nueva o resuelta, o un repuesto que llega, cambia lo que el mecánico ve.
  [mantPartsNotes, [mantPartsNotes.updatedAt]],
  [mantPartsNoteItems, [mantPartsNoteItems.createdAt, mantPartsNoteItems.resolvedAt]],
  // «Desde cuándo» y «cuándo llega» (formato 13): el último evento de la nota y la OC que la compra (fecha estimada y estado).
  [mantPartsNoteEvents, [mantPartsNoteEvents.createdAt]],
  // Sólo las OC que cuentan para `estimatedDelivery` (no borradas, en un estado que aún espera entrega: `ORDER_PENDING_STATUSES`): editar
  // cualquier otra OC de cualquier faena no obliga a los teléfonos a bajar el catálogo. Una OC que entra o sale del conjunto cambia el
  // conteo o el máximo de `updated_at` (todo cambio de estado lo sella), así que sigue invalidando.
  [purchaseOrders, [purchaseOrders.updatedAt], sql`${purchaseOrders.deletedAt} is null and ${purchaseOrders.status} in (${sql.join(ORDER_PENDING_STATUSES.map((status) => sql`${status}`), sql`, `)})`],
  // «Para este equipo» (formato 17): una solicitud de repuestos para un equipo que se crea, se cancela o se rechaza mueve la lista aunque la OC
  // que la compró no cambie. Sólo las líneas con equipo (`vehicle_id`) y las solicitudes que tienen alguna, para que el resto de las
  // solicitudes (EPP, insumos, servicios: la mayoría) no obligue a los teléfonos a bajar el catálogo. Ambas tablas sellan `updated_at` con
  // un disparador en cada UPDATE.
  [purchaseRequestItems, [purchaseRequestItems.updatedAt], sql`${purchaseRequestItems.vehicleId} is not null`],
  [purchaseRequests, [purchaseRequests.updatedAt], sql`exists (select 1 from ${purchaseRequestItems} where ${purchaseRequestItems.requestId} = ${purchaseRequests.id} and ${purchaseRequestItems.vehicleId} is not null)`],
  [mantPartsAllocations, [mantPartsAllocations.updatedAt]],
  [mantPartsAllocationSources, [mantPartsAllocationSources.createdAt]],
  // «Llegó 2 de 5» de una línea SIN OT sale de lo que la faena recibió de la OC (`quantity_received`): una recepción (o su
  // anulación) lo mueve sin tocar la nota si su estado no cambia, y esas tablas no tienen marca de tiempo propia.
  [receipts, [receipts.receivedAt, receipts.voidedAt]],
  // Centros de costo del cargo de una línea sin OT.
  [costCenters, [costCenters.updatedAt]],
  // Repuestos activos del catálogo (formato 8): sólo ellos alimentan el buscador de «Pedir repuestos». El filtro evita que
  // editar un EPP o un insumo (miles de filas en `products`) obligue a todos los teléfonos a bajar el catálogo de nuevo;
  // pasar un repuesto a inactivo cambia el conteo, y editarlo (nombre, N° de parte, unidad) mueve `updated_at`.
  [products, [products.updatedAt], sql`${products.isSparePart} and ${products.isActive}`],
  [mantEquipmentProfiles, [mantEquipmentProfiles.updatedAt]],
  [fuelVehicles, [fuelVehicles.updatedAt]],
  [fuelEquipmentTypes, [fuelEquipmentTypes.updatedAt]],
  [worksites, [worksites.updatedAt]],
  [mantBrands, [mantBrands.updatedAt]],
  [mantWorkshops, [mantWorkshops.updatedAt]],
  [mantWorkTypes, [mantWorkTypes.updatedAt]],
  [mantOils, [mantOils.updatedAt]],
  [mantDrivers, [mantDrivers.updatedAt]],
  [mantSchedules, [mantSchedules.updatedAt]],
  [mantScheduleVersions, [mantScheduleVersions.createdAt]],
  // La lista de «otros mecánicos» depende de quién tiene la app y en qué faena.
  [users, [users.updatedAt]],
  [worksiteUsers, []],
  [userRoles, []],
  [rolePermissions, []],
  [userPermissions, []],
]

function aggregate([table, columns, filter]: Source): SQL {
  const stamps = columns.map((column) => sql`coalesce(max(${column})::text, '')`)
  const where = filter ? sql` where ${filter}` : sql``
  return sql`(select ${sql.join([...stamps, sql`count(*)::text`], sql` || '|' || `)} from ${table}${where})`
}

function driverRows<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows?: T[] }).rows) ?? []
}

export type CatalogScope = "mias" | "todos"

export async function catalogVersion(viewer: MantViewer, scope: CatalogScope): Promise<string> {
  const result = await db.execute(sql`select ${sql.join(SOURCES.map(aggregate), sql` || '#' || `)} as fingerprint`)
  const fingerprint = driverRows<{ fingerprint: string }>(result)[0]?.fingerprint ?? ""
  // Apagar el submódulo de OT cambia lo que el catálogo trae sin tocar ninguna fila.
  const otEnabled = viewer.permissions.includes(OT_PERMISSIONS.execute) && await isRouteOperational("/mantencion/ot")
  const own = [
    CATALOG_FORMAT,
    otEnabled ? "ot" : "sin-ot",
    // Sólo con `mant:np:create` el catálogo trae los repuestos: quitar o dar el permiso cambia lo que baja.
    viewer.permissions.includes(NP_PERMISSIONS.create) ? "np" : "sin-np",
    scope,
    viewer.userId,
    viewer.isGlobal ? "global" : "faena",
    [...viewer.worksiteIds].sort().join(","),
    todayInChile(),
  ].join("#")
  return createHash("sha256").update(`${fingerprint}##${own}`).digest("hex").slice(0, 32)
}

/** `If-None-Match` puede traer varios valores, comillas y el prefijo débil `W/` (un proxy que comprime lo agrega). */
export function etagMatches(ifNoneMatch: string | null, version: string): boolean {
  if (!ifNoneMatch) return false
  return ifNoneMatch.split(",").some((candidate) => candidate.trim().replace(/^W\//, "").replace(/^"|"$/g, "") === version)
}
