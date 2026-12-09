"use server"

import { z } from "zod"
import { mapRiskPosition } from "@/lib/services/miper/positions"
import { guarded } from "../action-guard"

const mapSchema = z.object({
  matrixId: z.string().min(1),
  riskPositionId: z.string().min(1),
  /** `null` quita la asociación. */
  workerPositionId: z.string().min(1).nullable(),
})

/**
 * Asocia un puesto de la MIPER con un cargo de la nómina (vista «Por puesto»).
 * Mismo permiso que editar la MIPER; el servicio comprueba además el alcance de
 * la faena y que el puesto sea de ella.
 */
export async function mapRiskPositionAction(input: unknown) {
  return guarded("prevention:risk:edit", input, (access) => mapRiskPosition(mapSchema.parse(input), access), { success: "Puesto actualizado" })
}
