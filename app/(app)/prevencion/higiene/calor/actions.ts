"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { recordHeatAlert, saveHeatPlan, type HeatAccess } from "@/lib/services/prevention-heat"
import type { ActionState } from "@/lib/validation/prevention"

const PATH = "/prevencion/higiene/calor"

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): HeatAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

async function run(access: HeatAccess, operation: (access: HeatAccess) => Promise<unknown>): Promise<ActionState> {
  try {
    await operation(access)
    revalidatePath(PATH)
    // El plan siembra el agente «Calor (TGBH)» en el catálogo de higiene.
    revalidatePath("/prevencion/higiene")
    return { ok: true }
  } catch (error) {
    return actionErrorResult(error, "No se pudo guardar el registro de calor.")
  }
}

/** Plan de calor de una faena y temporada (art. 98 bis DS 594). */
export async function saveHeatPlanAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:heat:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => saveHeatPlan(input, access))
}

/** Registro diario de la alerta consultada (art. 98 bis, letra a). */
export async function recordHeatAlertAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:heat:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordHeatAlert(input, access))
}
