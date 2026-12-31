import { NextResponse } from "next/server"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { reportFileResponse } from "@/lib/services/client-portal/report-response"
import { readReportFile } from "@/lib/services/client-portal/reports"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** Archivo de un informe para Chome, también los retirados, dentro de las faenas de quien lo pide. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "mandantes:view")) return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  const { id } = await params
  return reportFileResponse(() => readReportFile(id, { worksites: serviceWorksiteScope(session) }))
}
