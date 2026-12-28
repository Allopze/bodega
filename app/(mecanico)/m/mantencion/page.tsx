import type { Metadata, Viewport } from "next"
import { redirect } from "next/navigation"
import { can, requirePermission } from "@/lib/auth/can"
import { MantApp } from "@/components/mantencion/app/mant-app"
import { mantAppOtHref, validOtParam } from "@/lib/mantencion/app-links"
import { BUILD_ID } from "@/lib/build-info"
import { hasMyHr } from "@/lib/services/hr/actor"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { MANT_APP_METADATA, MANT_APP_VIEWPORT } from "./app-metadata"

export const dynamic = "force-dynamic"

export const metadata: Metadata = MANT_APP_METADATA
export const viewport: Viewport = MANT_APP_VIEWPORT

/**
 * Esta página sólo entrega QUIEN es el usuario, si se le ofrece `/mi` y la versión: ningún dato de
 * negocio. El service worker guarda este HTML para abrir la app sin señal, y
 * los equipos, pautas y registros viajan por la API con la credencial de
 * dispositivo y viven en IndexedDB del teléfono.
 *
 * `renderedAt` deja al cliente distinguir un HTML recién salido del servidor
 * (la sesión es la de ahora) de uno que salió del caché sin señal (la sesión es
 * la de la última vez que hubo señal y no debe decidir nada).
 */
export default async function MantencionAppPage({ searchParams }: { searchParams: Promise<{ ot?: string | string[] }> }) {
  let session
  try {
    session = await requirePermission("mant:app:use")
  } catch {
    // Sin acceso a la app: su propio login lo explica (no el /forbidden de la plataforma).
    // El `?ot=` (sólo con forma de id de OT) sobrevive al login: el aviso de la OT abre esa OT al entrar.
    redirect(mantAppOtHref(validOtParam((await searchParams).ot), "/m/mantencion/entrar"))
  }
  const { id, name, email, sessionIssuedAt } = session.user
  // Si la consulta falla, el enlace no se ofrece y la app abre igual.
  const myHr = can(session, "rrhh:self:use") && await isRouteOperational("/mi") && await hasMyHr(id).catch(() => false)
  return (
    <MantApp
      // `issuedAt`: hora de emisión de la sesión. Un ingreso nuevo con la misma cuenta trae otra hora y gana (APP-1).
      sessionUser={{ id, name: name?.trim() || email?.trim() || "Mecánico", email: email ?? "", issuedAt: sessionIssuedAt }}
      appVersion={BUILD_ID.slice(0, 40)}
      renderedAt={new Date().toISOString()}
      myHr={myHr}
    />
  )
}
