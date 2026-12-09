export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { recordAudit } from "@/lib/audit"
import { parseFolderMandante } from "@/lib/prevention/legal-folder"
import { recordDocumentDownload } from "@/lib/services/prevention-documents-library"
import {
  buildLegalFolderZip,
  LegalFolderError,
  loadLegalFolder,
  type LegalFolderAccess,
} from "@/lib/services/prevention-legal-folder-export"
import { logger } from "@/lib/logger"
import { encodeContentDisposition } from "@/lib/utils"

/**
 * «Descargar carpeta» (GOB-05): ZIP con el índice en Excel y los archivos
 * vigentes de la faena. Mismo permiso que gobierna hoy la carpeta legal y la
 * descarga masiva (`prevention:docs:view`), acotado al alcance de faenas.
 */
export async function GET(request: Request) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:docs:view")) return NextResponse.json({ error: "Sin permisos" }, { status: 403 })

  const params = new URL(request.url).searchParams
  const worksiteId = params.get("faena")?.trim()
  if (!worksiteId) return NextResponse.json({ error: "Elige la faena de la carpeta" }, { status: 400 })

  const access: LegalFolderAccess = { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
  try {
    const folder = await loadLegalFolder({ worksiteId, mandante: parseFolderMandante(params.get("mandante")), access })
    const zip = await buildLegalFolderZip(folder, access)
    // Se audita lo ENTREGADO, no lo pedido: mismo criterio de la descarga masiva.
    await Promise.all(zip.included.map((entry) => recordDocumentDownload({
      documentId: entry.documentId, versionId: entry.versionId, userId: session.user.id, source: "carpeta-fiscalizacion",
    }).catch((error) => logger.warn("[carpeta] no se pudo auditar la descarga", { documentId: entry.documentId, error }))))
    await recordAudit({
      userId: session.user.id, userEmail: session.user.email ?? undefined, action: "export",
      entityType: "prevention_legal_folder", entityId: worksiteId,
      newState: { mandante: folder.mandante, exigencies: folder.exigencies.length, files: zip.included.length, skipped: zip.skipped.length },
      reason: "Descarga de la carpeta para fiscalización o mandante",
    })
    return new Response(new Uint8Array(zip.bytes), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": encodeContentDisposition(zip.fileName, "attachment"),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    if (error instanceof LegalFolderError) return NextResponse.json({ error: error.message }, { status: 404 })
    logger.error("[carpeta] no se pudo armar la carpeta", { error })
    return NextResponse.json({ error: "No se pudo armar la carpeta" }, { status: 500 })
  }
}
