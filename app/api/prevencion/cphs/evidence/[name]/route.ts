/**
 * GET /api/prevencion/cphs/evidence/[name]
 *
 * Sirve un archivo del dominio `cphs` (`storage/cphs-evidence/`). El nombre se
 * valida contra traversal y el archivo debe estar referenciado por una
 * elección del comité, un integrante (curso de orientación) o un Delegado de
 * SST dentro del alcance de faenas del usuario: no se descarga adivinando el
 * nombre. Igualdad exacta con la ruta, nunca `LIKE`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { and, eq, inArray, type SQL } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope, type WorksiteScope } from "@/lib/auth/scope"
import { resolveCphsEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import {
  preventionCommitteeElections,
  preventionCommitteeMembers,
  preventionCommittees,
  preventionWorksiteDelegates,
} from "@/db/schema"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"

const CPHS_EVIDENCE_PREFIX = "storage/cphs-evidence/"

function scoped(match: SQL, column: Parameters<typeof inArray>[0], scope: WorksiteScope): SQL {
  if (scope.mode === "all") return match
  return and(match, inArray(column, scope.ids))!
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:cphs:view")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const { name } = await params
  const absolutePath = resolveCphsEvidenceFile(`${CPHS_EVIDENCE_PREFIX}${name}`)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  const scope = resolveWorksiteScope(session)
  if (scope.mode === "none") return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

  try {
    const storedPath = `${CPHS_EVIDENCE_PREFIX}${name}`
    const [elections, members, delegates] = await Promise.all([
      db.select({ id: preventionCommitteeElections.id }).from(preventionCommitteeElections)
        .innerJoin(preventionCommittees, eq(preventionCommitteeElections.committeeId, preventionCommittees.id))
        .where(scoped(eq(preventionCommitteeElections.minutesPath, storedPath), preventionCommittees.worksiteId, scope)).limit(1),
      db.select({ id: preventionCommitteeMembers.id }).from(preventionCommitteeMembers)
        .innerJoin(preventionCommittees, eq(preventionCommitteeMembers.committeeId, preventionCommittees.id))
        .where(scoped(eq(preventionCommitteeMembers.orientationCoursePath, storedPath), preventionCommittees.worksiteId, scope)).limit(1),
      db.select({ id: preventionWorksiteDelegates.id }).from(preventionWorksiteDelegates)
        .where(scoped(eq(preventionWorksiteDelegates.assemblyMinutesPath, storedPath), preventionWorksiteDelegates.worksiteId, scope)).limit(1),
    ])
    if (!(elections[0] ?? members[0] ?? delegates[0])) {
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
    logger.error("[prevencion/cphs/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
