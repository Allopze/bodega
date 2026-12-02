import { and, eq, isNull } from "drizzle-orm"
import type { DB, Tx } from "@/db"
import { fuelVehicleOperationalIntervals, fuelVehicles } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"

/**
 * Cambia el estado operativo de un activo y conserva el intervalo histórico.
 *
 * No valida permisos: cada caso de uso debe comprobarlos antes de entrar. Vive
 * fuera del agregado de Flota para que Inspecciones y Combustibles reutilicen
 * esta operación transaccional sin formar ciclos de imports.
 *
 * `at` (opcional) fecha el cambio; por defecto, ahora. Lo usa la baja con fecha
 * pasada: el quiebre debe caer después del inicio del intervalo vigente, y quien
 * llama lo valida antes (`lib/services/fleet-decommission.ts`).
 *
 * Cada cambio deja `recordAudit` en la misma transacción (2026-12-02). `auditState` añade
 * datos al estado nuevo auditado (la baja agrega `isActive` y la fecha); si trae `isActive`, el
 * estado previo auditado lleva el `isActive` anterior.
 */
export async function setVehicleOperationalStatus(
  client: DB | Tx,
  args: {
    vehicleId: string
    status: string
    reason: string
    actorUserId: string
    actorEmail?: string | null
    at?: string
    auditState?: Record<string, unknown>
  },
) {
  const changedAt = args.at ?? new Date().toISOString()
  const [previous] = await client.select({ status: fuelVehicles.operationalStatus, code: fuelVehicles.code, isActive: fuelVehicles.isActive })
    .from(fuelVehicles).where(eq(fuelVehicles.id, args.vehicleId)).limit(1)
  await client.update(fuelVehicles)
    .set({ operationalStatus: args.status, updatedAt: changedAt })
    .where(eq(fuelVehicles.id, args.vehicleId))
  await client.update(fuelVehicleOperationalIntervals)
    .set({ endedAt: changedAt })
    .where(and(
      eq(fuelVehicleOperationalIntervals.vehicleId, args.vehicleId),
      isNull(fuelVehicleOperationalIntervals.endedAt),
    ))
  await client.insert(fuelVehicleOperationalIntervals).values({
    id: nanoid(),
    vehicleId: args.vehicleId,
    status: args.status,
    startedAt: changedAt,
    reason: args.reason,
    changedBy: args.actorUserId,
  })
  await recordAudit({
    userId: args.actorUserId,
    userEmail: args.actorEmail ?? undefined,
    action: "status_change",
    entityType: "fuel_vehicle",
    entityId: args.vehicleId,
    entityCode: previous?.code ?? undefined,
    // Si el cambio también toca `isActive` (baja, reactivación), el estado previo lo dice: la auditoría
    // muestra el antes y el después del mismo dato.
    oldState: {
      operationalStatus: previous?.status ?? null,
      ...(args.auditState && "isActive" in args.auditState ? { isActive: previous?.isActive ?? null } : {}),
    },
    newState: { operationalStatus: args.status, ...args.auditState, reason: args.reason },
    reason: args.reason,
  }, client)
}
