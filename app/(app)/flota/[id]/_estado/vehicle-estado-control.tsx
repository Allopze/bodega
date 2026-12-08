import { and, eq, isNull } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicleOperationalIntervals, fuelVehicles } from "@/db/schema"
import { formatDate } from "@/lib/utils"

/**
 * Línea de estado de la ficha (2026-12-02): si el equipo está dado de baja, desde cuándo y por qué. Es sólo texto:
 * «Dar de baja» y «Reactivar equipo» viven en «Más acciones» de la cabecera de todas las pestañas (UIUX-198,
 * `VehicleFichaMoreActions`). El estado de mantención o reparación lo marca la OT en taller. Sin baja, no dibuja nada.
 */
export async function VehicleFichaEstado({ vehicleId }: { vehicleId: string }) {
  const [vehicle] = await db.select({ status: fuelVehicles.operationalStatus })
    .from(fuelVehicles)
    .where(eq(fuelVehicles.id, vehicleId))
    .limit(1)
  if (vehicle?.status !== "baja") return null

  const [open] = await db.select({ startedAt: fuelVehicleOperationalIntervals.startedAt, reason: fuelVehicleOperationalIntervals.reason })
    .from(fuelVehicleOperationalIntervals)
    .where(and(eq(fuelVehicleOperationalIntervals.vehicleId, vehicleId), isNull(fuelVehicleOperationalIntervals.endedAt)))
    .limit(1)

  return (
    <p className="mb-3 text-sm text-[var(--color-text-muted)]">
      Dado de baja desde <span className="font-medium text-[var(--color-text)]">{open ? formatDate(open.startedAt) : "fecha sin registrar"}</span>
      {open?.reason ? <>. Motivo: <span className="text-[var(--color-text)]">{open.reason}</span></> : null}
    </p>
  )
}
