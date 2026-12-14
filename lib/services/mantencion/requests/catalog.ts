import { and, desc, eq } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, mantMechanicRequests, mantWorkOrders } from "@/db/schema"
import type { CatalogMechanicRequest, CorrectionTarget } from "@/lib/mantencion/contracts"
import { openCorrectionRequestSql } from "./open"

/**
 * Mis pedidos a la jefatura que siguen abiertos (`MantCatalog.ownRequests`):
 *  - los de OT cuya orden sigue «por asignar» (lo que la jefatura ya asignó, anuló o cerró sale solo de aquí: la OT asignada aparece
 *    en `workOrders` y deja de ser «Esperando OT»);
 *  - las correcciones que pedí y siguen abiertas (`openCorrectionRequestSql`: el registro sin revisar ni anular, el ingreso sin
 *    corregir, la nota con líneas por resolver). Es lo que dice «Corrección pedida» en el registro, la OT y la nota.
 * Acotado a los más recientes: un mecánico no acumula decenas de pedidos abiertos, y un catálogo que creciera sin freno engordaría cada
 * descarga del teléfono.
 */

/** Tope de pedidos abiertos que viajan en el catálogo. */
export const OWN_REQUESTS_LIMIT = 50

async function openWorkOrderRequests(userId: string): Promise<CatalogMechanicRequest[]> {
  const rows = await db
    .select({
      id: mantMechanicRequests.id,
      createdAt: mantMechanicRequests.createdAt,
      text: mantMechanicRequests.text,
      workOrderId: mantMechanicRequests.workOrderId,
      workOrderFolio: mantWorkOrders.folio,
      vehicleId: mantMechanicRequests.vehicleId,
      snapshot: mantWorkOrders.equipmentSnapshot,
      vehicleCode: fuelVehicles.code,
      vehiclePlate: fuelVehicles.plate,
    })
    .from(mantMechanicRequests)
    .innerJoin(mantWorkOrders, eq(mantWorkOrders.id, mantMechanicRequests.workOrderId))
    .leftJoin(fuelVehicles, eq(fuelVehicles.id, mantMechanicRequests.vehicleId))
    .where(and(
      eq(mantMechanicRequests.requestedByUserId, userId),
      eq(mantMechanicRequests.kind, "work_order"),
      eq(mantWorkOrders.status, "solicitada"),
    ))
    .orderBy(desc(mantMechanicRequests.createdAt), desc(mantMechanicRequests.id))
    .limit(OWN_REQUESTS_LIMIT)
  return rows.map((row) => ({
    id: row.id,
    kind: "work_order" as const,
    createdAt: new Date(row.createdAt).toISOString(),
    text: row.text,
    workOrderId: row.workOrderId,
    workOrderFolio: row.workOrderFolio,
    vehicleId: row.vehicleId,
    // Como se firmó la OT; el equipo vivo es el respaldo si el resumen no lo trae.
    equipmentCode: row.snapshot?.code ?? row.vehicleCode ?? null,
    equipmentPlate: row.snapshot?.plate ?? row.vehiclePlate ?? null,
    target: null,
  }))
}

async function openCorrectionRequests(userId: string): Promise<CatalogMechanicRequest[]> {
  const rows = await db
    .select({
      id: mantMechanicRequests.id,
      createdAt: mantMechanicRequests.createdAt,
      text: mantMechanicRequests.text,
      workOrderId: mantMechanicRequests.workOrderId,
      workOrderFolio: mantWorkOrders.folio,
      vehicleId: mantMechanicRequests.vehicleId,
      vehicleCode: fuelVehicles.code,
      vehiclePlate: fuelVehicles.plate,
      targetType: mantMechanicRequests.targetType,
      targetId: mantMechanicRequests.targetId,
    })
    .from(mantMechanicRequests)
    .leftJoin(mantWorkOrders, eq(mantWorkOrders.id, mantMechanicRequests.workOrderId))
    .leftJoin(fuelVehicles, eq(fuelVehicles.id, mantMechanicRequests.vehicleId))
    .where(and(eq(mantMechanicRequests.requestedByUserId, userId), openCorrectionRequestSql()))
    .orderBy(desc(mantMechanicRequests.createdAt), desc(mantMechanicRequests.id))
    .limit(OWN_REQUESTS_LIMIT)
  return rows.flatMap((row) => (row.targetType && row.targetId
    ? [{
      id: row.id,
      kind: "correction" as const,
      createdAt: new Date(row.createdAt).toISOString(),
      text: row.text,
      workOrderId: row.workOrderId,
      workOrderFolio: row.workOrderFolio,
      vehicleId: row.vehicleId,
      equipmentCode: row.vehicleCode ?? null,
      equipmentPlate: row.vehiclePlate ?? null,
      target: { type: row.targetType as CorrectionTarget, id: row.targetId },
    }]
    : []))
}

export async function loadOwnRequests(userId: string): Promise<CatalogMechanicRequest[]> {
  const [orders, corrections] = await Promise.all([openWorkOrderRequests(userId), openCorrectionRequests(userId)])
  return [...orders, ...corrections]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, OWN_REQUESTS_LIMIT)
}
