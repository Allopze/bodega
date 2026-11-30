/** Compartido por el alta, la edición y el estado: actor, faena actual, auditoría y permisos del traslado. */

import { eq } from "drizzle-orm"
import { type Tx } from "@/db"
import { fuelVehicles } from "@/db/schema"
import { type EquipmentFields, type MantActor } from "../equipment-history"

/**
 * El formulario de equipo no crea faenas: el equipo se asigna a una que ya existe. Antes ofrecía «Nueva faena…» y,
 * tras la unificación de faenas, reabría el riesgo de duplicados («Santa Fe» frente a «Santa Fé»). Una faena nueva se
 * crea en Administración › Faenas. (La importación desde Excel conserva su propia vía, con casilla de confirmación.)
 */
export const NEW_WORKSITE_NOT_ALLOWED = "No puedes crear faenas nuevas desde un equipo: elige una de las faenas existentes. Las faenas nuevas se crean en Administración › Faenas."

/** Faena actual del vehículo: la del ANTERIOR estado, antes de aplicar cambios. */
export async function currentWorksiteId(client: Pick<Tx, "select">, vehicleId: string): Promise<string | null> {
  const [row] = await client.select({ worksiteId: fuelVehicles.worksiteId }).from(fuelVehicles).where(eq(fuelVehicles.id, vehicleId)).limit(1)
  return row?.worksiteId ?? null
}

export function auditState(fields: EquipmentFields) {
  return { ...fields } as Record<string, unknown>
}

/** Permiso de la flota que mueve un equipo entre faenas («Trasladar equipos»). */
export const TRANSFER_PERMISSION = "flota:transfer"

/**
 * Quien escribe un equipo. `permissions` son los permisos de su cuenta, tal como los da la sesión: cambiar la faena
 * de un equipo de la flota exige `flota:transfer` (FLO-1). Sin ellos, quien no los trae no puede trasladar.
 */
export interface EquipmentActor extends MantActor {
  permissions?: readonly string[]
}
