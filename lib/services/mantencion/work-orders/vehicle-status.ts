import { and, eq, isNull, ne } from "drizzle-orm"
import type { Tx } from "@/db"
import { fuelVehicleOperationalIntervals, fuelVehicles, mantWorkOrders } from "@/db/schema"
import { setVehicleOperationalStatus } from "@/lib/services/fleet-operational-status"

/**
 * Estado operacional del equipo según sus OT en taller (2026-12-02). El estado NO se elige a mano: lo
 * deriva la OT abierta en taller (`en_ejecucion`).
 *
 * - Una OT correctiva en taller → `reparacion`.
 * - Una OT preventiva, predictiva o sin tipo (OT anteriores) en taller → `mantencion`. La predictiva se
 *   trata como mantención (decisión del encargo, 2026-12-02).
 * - Ninguna en taller → `operativo`.
 * - Si hay una correctiva y una preventiva a la vez, manda la reparación.
 * - `baja` es terminal aquí: una OT no cambia un equipo dado de baja.
 *
 * Los llamadores (`ingreso`, `recepcion`, `salida`, `anulacion`) actualizan la OT en su misma transacción
 * antes de llamar a estas funciones, así que la derivación lee el estado ya escrito.
 *
 * Al salir de taller se devuelve a `operativo` SÓLO si el intervalo abierto lo abrió una OT (el motivo
 * empieza con su folio). Un estado puesto por otro motivo no se toca. Corre con el equipo ya bloqueado.
 */

/** `OT-BIO-0001: …` — el motivo con que esta plataforma marca los intervalos que abre una OT. */
const OT_REASON = /^OT-[A-Z0-9]+-\d+:/

export type WorkshopVehicleStatus = "operativo" | "mantencion" | "reparacion"

/** Estado que impone una OT en taller según su tipo. Preventiva, predictiva y sin tipo son mantención. */
export function vehicleStatusForWorkOrderType(actionType: string | null | undefined): "mantencion" | "reparacion" {
  return actionType === "correctiva" ? "reparacion" : "mantencion"
}

/** Estado del equipo según las OT que tiene en taller. Con una correctiva, manda la reparación. */
export function derivedVehicleStatus(inWorkshop: ReadonlyArray<{ actionType: string | null }>): WorkshopVehicleStatus {
  if (inWorkshop.length === 0) return "operativo"
  return inWorkshop.some((order) => vehicleStatusForWorkOrderType(order.actionType) === "reparacion") ? "reparacion" : "mantencion"
}

interface Args {
  vehicleId: string
  folio: string
  actorUserId: string
}

/**
 * Lleva el estado del equipo a lo que dicen sus OT en taller. Devuelve si cambió.
 * Reglas de transición:
 * - desde `operativo`: a `mantencion` o `reparacion` según la derivación;
 * - desde `mantencion`: a `reparacion` si entra una correctiva (cualquier origen);
 * - desde `reparacion`: a `mantencion` sólo si la reparación era de una OT (no un estado puesto a mano);
 * - a `operativo` sólo si el intervalo abierto lo abrió una OT y ya no queda ninguna en taller.
 */
async function syncFromWorkOrders(
  tx: Tx,
  args: Args & { reason: string; excludeWorkOrderId?: string },
): Promise<boolean> {
  const [vehicle] = await tx.select({ status: fuelVehicles.operationalStatus })
    .from(fuelVehicles).where(eq(fuelVehicles.id, args.vehicleId)).limit(1)
  const current = vehicle?.status ?? null
  // Un equipo dado de baja no vuelve a taller por una OT; su estado sólo cambia con la reactivación.
  if (current === null || current === "baja") return false

  const [open] = await tx
    .select({ reason: fuelVehicleOperationalIntervals.reason })
    .from(fuelVehicleOperationalIntervals)
    .where(and(eq(fuelVehicleOperationalIntervals.vehicleId, args.vehicleId), isNull(fuelVehicleOperationalIntervals.endedAt)))
    .limit(1)
  const ownedByOt = Boolean(open?.reason && OT_REASON.test(open.reason))

  const inWorkshop = await tx
    .select({ actionType: mantWorkOrders.actionType })
    .from(mantWorkOrders)
    .where(and(
      eq(mantWorkOrders.vehicleId, args.vehicleId),
      eq(mantWorkOrders.status, "en_ejecucion"),
      args.excludeWorkOrderId ? ne(mantWorkOrders.id, args.excludeWorkOrderId) : undefined,
    ))
  const desired = derivedVehicleStatus(inWorkshop)
  if (desired === current) return false

  const workshopStatus = current === "mantencion" || current === "reparacion"
  const allowed =
    (desired === "operativo" && ownedByOt && workshopStatus) ||
    (desired === "mantencion" && (current === "operativo" || (current === "reparacion" && ownedByOt))) ||
    (desired === "reparacion" && (current === "operativo" || current === "mantencion"))
  if (!allowed) return false

  await setVehicleOperationalStatus(tx, {
    vehicleId: args.vehicleId,
    status: desired,
    reason: `${args.folio}: ${args.reason}`,
    actorUserId: args.actorUserId,
  })
  return true
}

/** Ingreso (o reingreso) a taller: el estado pasa a mantención o reparación según el tipo de la OT. */
export async function markVehicleInWorkshop(tx: Tx, args: Args & { reason?: string }): Promise<boolean> {
  return syncFromWorkOrders(tx, { ...args, reason: args.reason ?? "Ingreso a taller" })
}

/** Salida de taller (o anulación en taller): vuelve a `operativo` si ya no queda ninguna OT en taller. */
export async function markVehicleOutOfWorkshop(tx: Tx, args: Args & { workOrderId: string; reason?: string }): Promise<boolean> {
  return syncFromWorkOrders(tx, { ...args, reason: args.reason ?? "Salida de taller", excludeWorkOrderId: args.workOrderId })
}
