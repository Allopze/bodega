export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { can, guardPermission } from "@/lib/auth/can"
import { isGlobalRole } from "@/lib/auth/scope"
import { readShot } from "@/lib/fleet/tolls/queries"
import { fileDisposition, UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { encodeContentDisposition } from "@/lib/utils"

/**
 * GET /api/peajes/consultas/[id]/captura: la pantalla del portal donde se detuvo una consulta. Puede mostrar datos
 * de la cuenta de la empresa, así que sólo la ve quien administra Peajes en todas las faenas, y no se guarda en caché.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await guardPermission("peajes:manage")
  if (error || !can(session, "peajes:view") || !isGlobalRole(session) || !(await isRouteOperational("/peajes/portales")))
    return new NextResponse("No autorizado", { status: 403 })
  const { id } = await params
  const image = await readShot(id)
  if (!image) return new NextResponse("No encontrada", { status: 404 })
  return new Response(new Uint8Array(image), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Disposition": encodeContentDisposition(`portal-${id}.jpg`, fileDisposition("image/jpeg", false)),
      "Cache-Control": "private, no-store",
      ...UNTRUSTED_FILE_HEADERS,
    },
  })
}
