/**
 * GET /api/prevencion/firmas/[name]
 *
 * Sirve la imagen de una firma o el escaneo de un impreso firmado
 * (`storage/signature-evidence/`). Sólo si una firma registrada lo referencia
 * y su faena está en el alcance de quien la pide (sin faena: alcance total),
 * para que no se pueda descargar adivinando el nombre. Mismo contrato que
 * `/api/prevencion/cgrd/evidence/[name]`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { eq, or } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { canAny } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { resolveSignatureEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import { preventionSignatures } from "@/db/schema"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { SIGNATURE_VIEW_PERMISSIONS, canViewSignatureSubject } from "@/lib/prevention/signatures"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"

const PREFIX = "storage/signature-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!canAny(session, ...SIGNATURE_VIEW_PERMISSIONS)) return NextResponse.json({ error: "Sin permisos" }, { status: 403 })

  const { name } = await params
  const storedPath = `${PREFIX}${name}`
  const absolutePath = resolveSignatureEvidenceFile(storedPath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  const scope = resolveWorksiteScope(session)
  if (scope.mode === "none") return NextResponse.json({ error: "Firma no encontrada" }, { status: 404 })

  try {
    const rows = await db.select({ worksiteId: preventionSignatures.worksiteId, subjectType: preventionSignatures.subjectType }).from(preventionSignatures)
      .where(or(eq(preventionSignatures.imagePath, storedPath), eq(preventionSignatures.paperEvidencePath, storedPath)))
      .limit(20)
    // Alcance de faena y, además, permiso para ver ESE documento firmado.
    const visible = rows.some((row) =>
      (scope.mode === "all" || (row.worksiteId !== null && scope.ids.includes(row.worksiteId)))
      && canViewSignatureSubject(session.user.permissions, row.subjectType))
    if (!visible) return NextResponse.json({ error: "Firma no encontrada" }, { status: 404 })

    const buffer = await fs.readFile(absolutePath)
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": inferEvidenceContentType(name),
        "Cache-Control": "private, max-age=300",
        ...UNTRUSTED_FILE_HEADERS,
      },
    })
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return NextResponse.json({ error: "Firma no encontrada" }, { status: 404 })
    logger.error("[prevencion/firmas GET]", error)
    return NextResponse.json({ error: "Error al servir la firma" }, { status: 500 })
  }
}
