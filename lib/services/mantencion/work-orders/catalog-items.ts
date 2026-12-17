import { and, asc, desc, eq, gte, inArray, or } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { db } from "@/db"
import { fuelVehicles, mantRecords, mantWorkOrderEvents, mantWorkOrderItems, mantWorkOrders, users, worksites } from "@/db/schema"
import type { CatalogWorkOrder } from "@/lib/mantencion/contracts"
import type { OtItemDone, OtItemKind, OtItemOrigin, OtStatus, OtWorkshopKind } from "@/lib/mantencion/work-order-states"
import { workshopDisplayName } from "@/lib/mantencion/workshops"
import type { MantViewer } from "../access"
import { loadCatalogPartsForWorkOrders } from "../parts-notes/overview"
import { currentUnitsOf } from "./current-unit"

/**
 * Órdenes de trabajo del catálogo de la app: las asignadas a mí (abiertas y las
 * cerradas de los últimos 7 días). El mecánico no toma OT: se las asignan.
 * Cada una trae el resumen del equipo, porque puede ser de una faena cuyo
 * equipo no está en mi catálogo, sus notas de pedido (sin las anuladas) y los
 * repuestos reservados para ella y sin usar.
 */

const CLOSED_WINDOW_DAYS = 7
const OPEN_FOR_ME = ["asignada", "en_ejecucion", "trabajo_terminado", "recepcionada"] as const

const iso = (value: string) => new Date(value).toISOString()

interface CatalogWorkOrderRow {
  ot: typeof mantWorkOrders.$inferSelect
  worksiteName: string
  /** Nombre de la faena de ejecución (`execution_worksite_id`), si la OT tiene una. */
  executionWorksiteName: string | null
  assignedToName: string | null
}

async function hydrate(viewer: MantViewer, rows: CatalogWorkOrderRow[]): Promise<CatalogWorkOrder[]> {
  if (rows.length === 0) return []
  const ids = rows.map((row) => row.ot.id)
  const [items, returns, records, parts] = await Promise.all([
    db.select().from(mantWorkOrderItems).where(inArray(mantWorkOrderItems.workOrderId, ids))
      .orderBy(asc(mantWorkOrderItems.kind), asc(mantWorkOrderItems.sortOrder), asc(mantWorkOrderItems.createdAt)),
    db.select({ workOrderId: mantWorkOrderEvents.workOrderId, type: mantWorkOrderEvents.type, reason: mantWorkOrderEvents.reason, createdAt: mantWorkOrderEvents.createdAt })
      .from(mantWorkOrderEvents)
      .where(and(inArray(mantWorkOrderEvents.workOrderId, ids), inArray(mantWorkOrderEvents.type, ["rejected", "reopened"])))
      .orderBy(desc(mantWorkOrderEvents.createdAt)),
    db.select({ id: mantRecords.id, workOrderId: mantRecords.workOrderId, folio: mantRecords.folio, kind: mantRecords.kind, signedAt: mantRecords.signedAt, receivedAt: mantRecords.receivedAt })
      .from(mantRecords)
      .where(and(inArray(mantRecords.workOrderId, ids), eq(mantRecords.status, "vigente")))
      .orderBy(asc(mantRecords.signedAt)),
    // Notas de pedido y repuestos reservados de TODAS mis OT, en pocas consultas (ADR mantención 0001).
    loadCatalogPartsForWorkOrders(ids),
  ])
  // Lo recibido «desde el último rechazo» (o reapertura): es lo que habilita terminar de nuevo.
  // Reloj del servidor (`received_at`), el mismo del evento; `signed_at` es del teléfono.
  const lastReturn = new Map<string, { type: string; reason: string | null; createdAt: string }>()
  for (const event of returns) if (!lastReturn.has(event.workOrderId)) lastReturn.set(event.workOrderId, event)

  // La unidad de la lectura de ingreso es la VIGENTE del equipo, no la sellada al crear la OT (OT-15).
  const units = await currentUnitsOf(rows.map((row) => row.ot.vehicleId))
  // La faena VIGENTE del equipo (UI-APP-12): un traslado la cambia; la de imputación de la OT no.
  const worksitesNow = await currentWorksitesOf(rows.map((row) => row.ot.vehicleId))
  return rows.map(({ ot, worksiteName, executionWorksiteName, assignedToName }): CatalogWorkOrder => {
    const current = worksitesNow.get(ot.vehicleId)
    const currentWorksiteId = current?.worksiteId ?? ot.worksiteId
    const back = lastReturn.get(ot.id)
    // La última devolución a taller trae su motivo al teléfono: un rechazo o una reapertura (OT-6).
    const returned = back && ot.status === "en_ejecucion" ? back : null
    return {
      id: ot.id,
      folio: ot.folio,
      status: ot.status as OtStatus,
      vehicleId: ot.vehicleId,
      equipmentCode: ot.equipmentSnapshot.code,
      equipmentPlate: ot.equipmentSnapshot.plate,
      equipmentType: ot.equipmentSnapshot.type,
      unit: units.get(ot.vehicleId) ?? ot.equipmentSnapshot.unit,
      worksiteId: ot.worksiteId,
      worksiteName,
      currentWorksiteName: current?.worksiteName ?? worksiteName,
      outOfWorksite: !viewer.isGlobal && !viewer.worksiteIds.includes(currentWorksiteId),
      // Dónde se ejecuta (formato 18): el ingreso propio preselecciona el taller de esa faena y avisa si el elegido es de otra.
      executionWorksiteId: ot.executionWorksiteId ?? null,
      executionWorksiteName: ot.executionWorksiteId ? executionWorksiteName : null,
      repair: ot.repair,
      maintenance: ot.maintenance,
      requestDate: ot.requestDate,
      requesterName: ot.requesterName,
      repairDescription: ot.repairDescription,
      actionType: ot.actionType,
      closureRulesVersion: ot.closureRulesVersion,
      diagnosis: ot.diagnosis,
      workPerformed: ot.workPerformed,
      observations: ot.observations,
      assignedToUserId: ot.assignedToUserId,
      assignedToName,
      entry: ot.workshopEntryAt && ot.workshopKind && ot.estimatedDeliveryDate
        ? {
          workshopKind: ot.workshopKind as OtWorkshopKind,
          // Un ingreso propio sin taller guarda el texto de relleno «Taller interno»: al teléfono le llega sin nombre (formato 18).
          workshopName: workshopDisplayName({ workshopKind: ot.workshopKind as OtWorkshopKind, workshopId: ot.workshopId, workshopName: ot.workshopName }),
          workshopManagerName: ot.workshopManagerName,
          operatorName: ot.operatorName,
          entryAt: iso(ot.workshopEntryAt),
          odometer: ot.entryOdometer,
          hourmeter: ot.entryHourmeter,
          estimatedDeliveryDate: ot.estimatedDeliveryDate,
        }
        : null,
      exitAt: ot.workshopExitAt ? iso(ot.workshopExitAt) : null,
      items: items.filter((item) => item.workOrderId === ot.id).map((item) => ({
        id: item.id,
        kind: item.kind as OtItemKind,
        origin: item.origin as OtItemOrigin,
        description: item.description,
        done: item.done as OtItemDone | null,
        note: item.note,
      })),
      partsNotes: parts.notes.get(ot.id) ?? [],
      partsAvailable: parts.available.get(ot.id) ?? [],
      lastRejection: returned ? { count: ot.rejectionCount, reason: returned.reason ?? "", at: iso(returned.createdAt) } : null,
      linkedRecords: records
        .filter((record) => record.workOrderId === ot.id && (!back || new Date(record.receivedAt).getTime() > new Date(back.createdAt).getTime()))
        .map((record) => ({ id: record.id, folio: record.folio, kind: record.kind as "P" | "C", signedAt: iso(record.signedAt) })),
    }
  })
}

/** La faena vigente de cada equipo (`fuel_vehicles.worksite_id`) y su nombre. Un equipo que ya no existe no aparece. */
async function currentWorksitesOf(vehicleIds: readonly string[]): Promise<Map<string, { worksiteId: string | null; worksiteName: string | null }>> {
  const found = new Map<string, { worksiteId: string | null; worksiteName: string | null }>()
  if (vehicleIds.length === 0) return found
  const rows = await db
    .select({ id: fuelVehicles.id, worksiteId: fuelVehicles.worksiteId, worksiteName: worksites.name })
    .from(fuelVehicles)
    .leftJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .where(inArray(fuelVehicles.id, [...vehicleIds]))
  for (const row of rows) found.set(row.id, { worksiteId: row.worksiteId, worksiteName: row.worksiteName })
  return found
}

export async function loadCatalogWorkOrders(viewer: MantViewer): Promise<{ workOrders: CatalogWorkOrder[] }> {
  const closedSince = new Date(Date.now() - CLOSED_WINDOW_DAYS * 86_400_000).toISOString()
  const assignee = users
  const executionWorksite = alias(worksites, "catalog_execution_worksite")
  const mine = await db.select({ ot: mantWorkOrders, worksiteName: worksites.name, executionWorksiteName: executionWorksite.name, assignedToName: assignee.name }).from(mantWorkOrders)
    .innerJoin(worksites, eq(worksites.id, mantWorkOrders.worksiteId))
    .leftJoin(executionWorksite, eq(executionWorksite.id, mantWorkOrders.executionWorksiteId))
    .leftJoin(assignee, eq(assignee.id, mantWorkOrders.assignedToUserId))
    .where(and(
      eq(mantWorkOrders.assignedToUserId, viewer.userId),
      or(
        inArray(mantWorkOrders.status, [...OPEN_FOR_ME]),
        and(eq(mantWorkOrders.status, "cerrada"), gte(mantWorkOrders.closedAt, closedSince)),
      ),
    ))
    .orderBy(asc(mantWorkOrders.createdAt), asc(mantWorkOrders.id))
  return { workOrders: await hydrate(viewer, mine) }
}
