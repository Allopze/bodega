import { and, eq, isNull } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicleOperationalIntervals, fuelVehicles } from "@/db/schema"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { formatDate, todayInChile } from "@/lib/utils"
import { VehicleEstadoActions } from "./vehicle-estado-actions"

/**
 * Línea de estado de la ficha (2026-12-02): si el equipo está dado de baja, desde cuándo y por qué, y las
 * acciones que el usuario puede usar (dar de baja, o reactivar si es administrador). El estado de mantención o
 * reparación lo marca la OT en taller: aquí no se cambia. Sin permiso y sin baja, no dibuja nada.
 */
export async function VehicleFichaEstado({ vehicleId }: { vehicleId: string }) {
  const session = await auth()
  const [vehicle] = await db.select({ code: fuelVehicles.code, status: fuelVehicles.operationalStatus })
    .from(fuelVehicles)
    .where(eq(fuelVehicles.id, vehicleId))
    .limit(1)
  if (!vehicle) return null

  const isBaja = vehicle.status === "baja"
  const canDecommission = !isBaja && can(session, "flota:decommission")
  const canReactivate = isBaja && can(session, "flota:reactivate")
  if (!canDecommission && !canReactivate && !isBaja) return null

  const [open] = isBaja
    ? await db.select({ startedAt: fuelVehicleOperationalIntervals.startedAt, reason: fuelVehicleOperationalIntervals.reason })
      .from(fuelVehicleOperationalIntervals)
      .where(and(eq(fuelVehicleOperationalIntervals.vehicleId, vehicleId), isNull(fuelVehicleOperationalIntervals.endedAt)))
      .limit(1)
    : []
  const code = vehicle.code ?? "el equipo"

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-[var(--color-text-muted)]">
      {isBaja ? (
        <span>
          Dado de baja desde <span className="font-medium text-[var(--color-text)]">{open ? formatDate(open.startedAt) : "fecha sin registrar"}</span>
          {open?.reason ? <>. Motivo: <span className="text-[var(--color-text)]">{open.reason}</span></> : null}
        </span>
      ) : null}
      {canDecommission || canReactivate ? (
        <VehicleEstadoActions
          vehicleId={vehicleId}
          code={code}
          today={todayInChile()}
          canDecommission={canDecommission}
          canReactivate={canReactivate}
        />
      ) : null}
    </div>
  )
}
