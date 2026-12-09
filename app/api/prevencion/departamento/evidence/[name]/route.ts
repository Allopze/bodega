/**
 * GET /api/prevencion/departamento/evidence/[name]
 *
 * Sirve la constancia de inscripción SEREMI de un experto (dominio `expert`,
 * `storage/expert-evidence/`). El nombre se valida contra traversal y el
 * archivo debe estar referenciado por un experto registrado: no se descarga
 * adivinando el nombre. Igualdad exacta con la ruta, nunca `LIKE`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { eq } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveExpertEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import { preventionExperts } from "@/db/schema"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"

const EXPERT_EVIDENCE_PREFIX = "storage/expert-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:cphs:view") && !can(session, "prevention:department:manage")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const { name } = await params
  const absolutePath = resolveExpertEvidenceFile(`${EXPERT_EVIDENCE_PREFIX}${name}`)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  try {
    const [expert] = await db.select({ id: preventionExperts.id }).from(preventionExperts)
      .where(eq(preventionExperts.seremiRegistrationPath, `${EXPERT_EVIDENCE_PREFIX}${name}`)).limit(1)
    if (!expert) return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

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
    logger.error("[prevencion/departamento/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
