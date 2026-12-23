"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { guardPermission } from "@/lib/auth/can"
import { canAccessWorksiteOrDepot } from "@/lib/auth/scope"
import { logger } from "@/lib/logger"
import { revalidateVehicleFicha } from "@/lib/routing/revalidate-vehicle-ficha"
import { decommissionVehicle, reactivateVehicle, type DecommissionResult } from "@/lib/services/fleet-decommission"

/**
 * Baja y reactivación de un equipo desde su ficha (2026-12-02). Cada acción exige su permiso en el servidor
 * (`flota:decommission` o `flota:reactivate`) y el alcance de la faena del equipo; el servicio valida el motivo,
 * la fecha y el estado, y escribe la auditoría. Ocultar el botón en la UI no es la autorización.
 */

const PATH = "/flota"

const idSchema = z.string().trim().min(1).max(64)
const decommissionSchema = z.object({
  vehicleId: idSchema,
  reason: z.string().max(1000),
  effectiveOn: z.string().max(10),
})
const reactivateSchema = z.object({
  vehicleId: idSchema,
  reason: z.string().max(1000),
})

function afterChange(vehicleId: string): void {
  revalidatePath(PATH)
  revalidatePath("/mantencion/equipos")
  revalidateVehicleFicha(vehicleId)
}

export async function decommissionVehicleAction(input: unknown): Promise<DecommissionResult> {
  const { session, error } = await guardPermission("flota:decommission", PATH)
  if (error) return error
  const parsed = decommissionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "Los datos de la baja no son válidos. Recarga la página e inténtalo de nuevo." }
  try {
    const result = await decommissionVehicle(
      { userId: session.user.id, email: session.user.email ?? null },
      parsed.data,
      { canAccess: (worksiteId) => canAccessWorksiteOrDepot(session, worksiteId) },
    )
    if (result.ok) afterChange(parsed.data.vehicleId)
    return result
  } catch (err) {
    logger.error("[decommissionVehicleAction]", err)
    return { ok: false, message: "No se pudo dar de baja el equipo. Inténtalo de nuevo." }
  }
}

export async function reactivateVehicleAction(input: unknown): Promise<DecommissionResult> {
  const { session, error } = await guardPermission("flota:reactivate", PATH)
  if (error) return error
  const parsed = reactivateSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "Los datos de la reactivación no son válidos. Recarga la página e inténtalo de nuevo." }
  try {
    const result = await reactivateVehicle(
      { userId: session.user.id, email: session.user.email ?? null },
      parsed.data,
      { canAccess: (worksiteId) => canAccessWorksiteOrDepot(session, worksiteId) },
    )
    if (result.ok) afterChange(parsed.data.vehicleId)
    return result
  } catch (err) {
    logger.error("[reactivateVehicleAction]", err)
    return { ok: false, message: "No se pudo reactivar el equipo. Inténtalo de nuevo." }
  }
}
