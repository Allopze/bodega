/**
 * GET /api/prevencion/pdtp/evaluacion-anual/evidence/[name]
 *
 * Sirve el respaldo firmado de una evaluación anual (`storage/pdtp-eval-evidence/`).
 * El archivo debe estar referenciado por una evaluación (`indicatorsSnapshot.signedBackup.path`)
 * y quien lo pide necesita ver el PDTP con alcance total: la evaluación es del programa
 * completo, no de una faena. Igualdad exacta con la ruta, nunca `LIKE`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { eq, or, sql } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { resolvePdtpEvalEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import { pdtpAnnualEvaluations } from "@/db/schema"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"

const PREFIX = "storage/pdtp-eval-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:pdtp:view")) return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  // Evaluación del programa completo: con alcance parcial no se abre (mismo criterio que firmarla).
  if (resolveWorksiteScope(session).mode !== "all") return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

  const { name } = await params
  const absolutePath = resolvePdtpEvalEvidenceFile(`${PREFIX}${name}`)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  try {
    const storedPath = `${PREFIX}${name}`
    const [found] = await db.select({ id: pdtpAnnualEvaluations.id }).from(pdtpAnnualEvaluations)
      .where(or(
        eq(pdtpAnnualEvaluations.signedBackupPath, storedPath),
        sql`${pdtpAnnualEvaluations.indicatorsSnapshot} -> 'signedBackup' ->> 'path' = ${storedPath}`,
      ))
      .limit(1)
    if (!found) return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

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
    logger.error("[prevencion/pdtp/evaluacion-anual/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
