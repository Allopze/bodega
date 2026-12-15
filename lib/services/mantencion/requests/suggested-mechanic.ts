import { and, eq, inArray } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { mantMechanicRequests } from "@/db/schema"

/**
 * A quién sugerir al asignar una OT que el mecánico pidió desde la app (MEC-OT-REQ, decisión D26 del 2026-12-14).
 *
 * La OT sigue «por asignar» y la asigna la jefatura: nada cambia de estado ni de quién actúa. Lo único que se abarata es el
 * diálogo de «Asignar», que viene con quien la pidió ya elegido, para que la jefatura lo confirme con un toque (o elija a otro).
 *
 * La fuente es el pedido (`mant_mechanic_requests`, `kind = 'work_order'`), NO `mant_work_orders.requested_by_user_id`: éste
 * también es quien dio de alta la OT en la web (la jefatura), y esa no se sugiere a sí misma. Una OT nace de a lo más un pedido
 * (índice único), así que cada OT tiene a lo más un sugerido.
 *
 * Devuelve `ot → usuario` sólo de las OT que nacieron de un pedido. Que ese usuario siga activo y pueda ejecutar OT lo decide quien
 * lo muestra (el diálogo sólo preselecciona a quien está en la lista de asignables).
 */
export async function suggestedMechanicsForOrders(
  workOrderIds: readonly string[],
  client: Pick<Tx, "select"> = db,
): Promise<Map<string, string>> {
  if (workOrderIds.length === 0) return new Map()
  const rows = await client
    .select({ workOrderId: mantMechanicRequests.workOrderId, userId: mantMechanicRequests.requestedByUserId })
    .from(mantMechanicRequests)
    .where(and(eq(mantMechanicRequests.kind, "work_order"), inArray(mantMechanicRequests.workOrderId, [...workOrderIds])))
  const byOrder = new Map<string, string>()
  for (const row of rows) if (row.workOrderId) byOrder.set(row.workOrderId, row.userId)
  return byOrder
}
