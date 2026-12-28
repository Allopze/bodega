import { NextResponse } from "next/server"
import { auth } from "@/lib/auth/auth"
import { requireAnyPermission } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import { trustedAuditIp } from "@/lib/security/login-rate-limit-ip"
import { HrError, loadHrActor } from "@/lib/services/hr/actor"
import { readHrDocument } from "@/lib/services/hr/documents"
import { encodeContentDisposition } from "@/lib/utils"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const ALLOWED_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"])
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }

/** Lo negado y lo inexistente responden igual. */
const notFound = () => NextResponse.json({ error: "Documento no encontrado" }, { status: 404, headers: PRIVATE_HEADERS })

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!await auth()) return NextResponse.json({ error: "No autenticado" }, { status: 401, headers: PRIVATE_HEADERS })
  let session
  try { session = await requireAnyPermission(["rrhh:self:use", "rrhh:documents:view"]) }
  catch { return notFound() }
  const { id } = await context.params
  try {
    const file = await readHrDocument(await loadHrActor(session), id, {
      ip: trustedAuditIp(request.headers),
      userAgent: request.headers.get("user-agent"),
    })
    if (!ALLOWED_TYPES.has(file.mimeType)) return notFound()
    return new Response(new Uint8Array(file.buffer), {
      headers: {
        ...PRIVATE_HEADERS,
        "Content-Type": file.mimeType,
        "Content-Disposition": encodeContentDisposition(file.fileName, "inline"),
      },
    })
  } catch (error) {
    if (error instanceof HrError) return notFound()
    logger.error("[rrhh/documentos] no se pudo entregar el documento", { documentId: id }, error)
    return NextResponse.json({ error: "No se pudo abrir el documento. Inténtalo de nuevo." }, { status: 500, headers: PRIVATE_HEADERS })
  }
}
