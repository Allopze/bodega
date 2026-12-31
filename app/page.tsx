import { redirect } from "next/navigation"
import { auth } from "@/lib/auth/auth"
import { CLIENT_PORTAL_HOME, isClientPortalSession } from "@/lib/auth/client-portal"
import { isFieldMechanic, isSelfServiceOnly } from "@/lib/auth/field-landing"
import { MANT_APP_PATH } from "@/lib/mantencion/app-links"
import { isRouteOperational } from "@/lib/services/module-toggles"

// El proxy resuelve la sesión (sin ella, esta ruta va al login). Con sesión, el mecánico de campo entra directo a su
// app (M10), quien sólo ve lo suyo de RR. HH. a `/mi`, y el resto al tablero. La redirección vive aquí y NO en /dashboard: «Ir a la plataforma», en la cuenta de
// la app, abre el tablero y no debe rebotar de vuelta.
export const dynamic = "force-dynamic"

export default async function RootPage() {
  const session = await auth()
  if (isClientPortalSession(session)) redirect(CLIENT_PORTAL_HOME)
  // Con Mantención apagada la app no existe: el proxy lo mandaría a «módulo inactivo» en vez de al tablero.
  if (isFieldMechanic(session) && (await isRouteOperational(MANT_APP_PATH))) redirect(MANT_APP_PATH)
  if (isSelfServiceOnly(session) && (await isRouteOperational("/mi"))) redirect("/mi")
  redirect("/dashboard")
}
