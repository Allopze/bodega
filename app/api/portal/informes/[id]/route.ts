import { after, NextResponse } from "next/server"
import { auth } from "@/lib/auth/auth"
import { logger } from "@/lib/logger"
import { reportFileResponse } from "@/lib/services/client-portal/report-response"
import { readReportFile } from "@/lib/services/client-portal/reports"
import { recordPortalVisit } from "@/lib/services/client-portal/visits"
import { getPortalBlocks } from "@/lib/services/client-portal/settings"
import { isRouteOperational } from "@/lib/services/module-toggles"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** Archivo de un informe para la gente del mandante. Uno ajeno, retirado o inexistente responde igual: 404. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  const { clientId, id: userId } = session.user
  if (!clientId) return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  // A una cuenta externa el proxy no le aplica el interruptor del módulo: lo hace cada puerta del portal.
  if (!await isRouteOperational("/api/portal")) return NextResponse.json({ error: "Portal no disponible" }, { status: 503 })

  if (!(await getPortalBlocks(clientId)).includes("informes")) return NextResponse.json({ error: "Informe no encontrado" }, { status: 404 })

  const { id } = await params
  return reportFileResponse(() => readReportFile(id, { portalClientId: clientId }), () => {
    after(() => recordPortalVisit({ userId, clientId, page: "informe", targetId: id }).catch((error) => {
      logger.error("[portal] no se pudo anotar la apertura del informe", error)
    }))
  })
}
