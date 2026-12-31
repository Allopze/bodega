import { redirect } from "next/navigation"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { getMyHrState, type MyHrState } from "@/lib/services/hr/absences"
import { loadHrActor } from "@/lib/services/hr/actor"

/**
 * Puerta de cada página de `/mi`. Con `states`, a quien esa pantalla no le sirve lo devuelve al inicio, que le dice por
 * qué. El módulo apagado ya lo corta el proxy.
 */
export async function requireMi(states?: readonly MyHrState[]) {
  const session = await auth()
  if (!session) redirect("/mi/entrar")
  if (!can(session, "rrhh:self:use")) redirect("/forbidden")
  const actor = await loadHrActor(session)
  if (states && !states.includes(await getMyHrState(actor))) redirect("/mi")
  return { session, actor }
}
