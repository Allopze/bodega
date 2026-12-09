/**
 * GET /api/prevencion/permisos/izaje/evidence/[name]
 *
 * Sirve el certificado de un accesorio de izaje (dominio `lifting`,
 * `storage/lifting-evidence/`). El nombre se valida contra traversal, el
 * archivo debe estar referenciado por un accesorio registrado (igualdad exacta
 * con la ruta, nunca `LIKE`) y la persona debe tener alcance sobre su faena.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { auth } from "@/lib/auth/auth"
import { can, canAccessWorksite } from "@/lib/auth/can"
import { resolveLiftingEvidenceFile } from "@/lib/storage/config"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"
import { findAccessoryByCertificatePath } from "@/lib/services/prevention-lifting"

const LIFTING_EVIDENCE_PREFIX = "storage/lifting-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:permits:view")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const { name } = await params
  const absolutePath = resolveLiftingEvidenceFile(`${LIFTING_EVIDENCE_PREFIX}${name}`)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  try {
    const accessory = await findAccessoryByCertificatePath(`${LIFTING_EVIDENCE_PREFIX}${name}`)
    if (!accessory || !accessory.worksiteId || !canAccessWorksite(session, accessory.worksiteId)) {
      return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })
    }

    const buffer = await fs.readFile(absolutePath)
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": inferEvidenceContentType(name),
        "Cache-Control": "private, max-age=300",
        ...UNTRUSTED_FILE_HEADERS,
      },
    })
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })
    }
    logger.error("[prevencion/permisos/izaje/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
