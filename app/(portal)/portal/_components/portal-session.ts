import { after } from "next/server"
import { notFound, redirect } from "next/navigation"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { clients } from "@/db/schema"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { CLIENT_PORTAL_HOME } from "@/lib/auth/client-portal"
import { sectionsFor, type PortalBlock, type PortalSectionKey } from "@/lib/client-portal/blocks"
import { logger } from "@/lib/logger"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { getPortalBlocks } from "@/lib/services/client-portal/settings"
import type { ClientScope } from "@/lib/services/client-portal/scope"
import { recordPortalVisit, type PortalVisit } from "@/lib/services/client-portal/visits"

export interface PortalAccess {
  userName: string
  clientName: string
  /** Todo lo que el portal consulta parte de aquí: el mandante sale de la sesión, nunca de la URL. */
  scope: ClientScope & { clientIds: [string] }
  /** Módulo apagado o mandante inactivo: se explica en vez de mostrar datos. */
  closed: boolean
  /** Lo que Chome definió que este mandante vea. Ninguno con el portal cerrado. */
  blocks: PortalBlock[]
  /** Anota lo que la persona abrió. Se llama cuando ya se sabe que existe y es suyo: el id llega por la URL. */
  visited: (visit: Omit<PortalVisit, "userId" | "clientId">) => void
}

/** Puerta de cada página del portal. Alguien de Chome que llega aquí va a la pantalla que muestra lo mismo. */
export async function requireClientPortal(): Promise<PortalAccess> {
  const session = await auth()
  if (!session) redirect("/login")
  const { clientId } = session.user
  if (!clientId) redirect(can(session, "mandantes:view") ? "/mandantes" : "/forbidden")

  const [[client], operational, blocks] = await Promise.all([
    db.select({ name: clients.name, isActive: clients.isActive }).from(clients).where(eq(clients.id, clientId)).limit(1),
    isRouteOperational(CLIENT_PORTAL_HOME),
    getPortalBlocks(clientId),
  ])
  const closed = !operational || !client?.isActive
  return {
    userName: session.user.name ?? session.user.email ?? "",
    clientName: client?.name ?? "",
    scope: { clientIds: [clientId], worksites: "all" },
    closed,
    blocks: closed ? [] : blocks,
    // Después de responder: anotar la visita no puede demorar ni botar la página.
    visited: (visit) => after(() => recordPortalVisit({ ...visit, userId: session.user.id, clientId }).catch((error) => {
      logger.error("[portal] no se pudo anotar la visita", error)
    })),
  }
}

/**
 * Puerta de una sección. La que Chome no le muestra a este mandante responde como si no existiera; la portada, en cambio,
 * lo lleva a la primera que sí ve.
 */
export async function requirePortalSection(section: PortalSectionKey): Promise<PortalAccess> {
  const access = await requireClientPortal()
  if (access.closed) return access
  const visible = sectionsFor(access.blocks)
  if (!visible.some(({ key }) => key === section)) {
    if (section !== "equipos") notFound()
    if (visible[0]) redirect(visible[0].href)
    return access
  }
  access.visited({ page: section })
  return access
}
