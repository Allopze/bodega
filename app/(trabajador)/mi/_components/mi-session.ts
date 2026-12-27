import { redirect } from "next/navigation"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { loadHrActor } from "@/lib/services/hr/actor"

/** Puerta de cada página de `/mi`. El módulo apagado ya lo corta el proxy. */
export async function requireMi() {
  const session = await auth()
  if (!session) redirect("/login")
  if (!can(session, "rrhh:self:use")) redirect("/forbidden")
  return { session, actor: await loadHrActor(session) }
}
