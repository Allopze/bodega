/**
 * Historial de versiones y firmas del programa (PRG-18, art. 8 inc. 3 y FUF 10 g):
 * cada revisión del año con su fecha de activación y las decisiones de
 * aprobación (quién, qué paso, cuándo).
 */
import { asc, eq } from "drizzle-orm"
import { db } from "@/db"
import { pdtpApprovalDecisions, pdtpPrograms, users } from "@/db/schema"

export type PdtpProgramVersionHistoryRow = {
  programId: string
  version: number
  status: string
  createdAt: string
  activatedAt: string | null
  decisions: Array<{
    stepLabel: string
    decision: "approved" | "rejected"
    actorName: string
    decidedAt: string
    actingAs: string | null
    contentVersion: number
  }>
}

export async function listPdtpProgramVersionHistory(programId: string): Promise<PdtpProgramVersionHistoryRow[]> {
  const [program] = await db.select({ year: pdtpPrograms.year }).from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
  if (!program) return []
  const versions = await db.select({
    id: pdtpPrograms.id,
    version: pdtpPrograms.version,
    status: pdtpPrograms.status,
    createdAt: pdtpPrograms.createdAt,
    activatedAt: pdtpPrograms.activatedAt,
  }).from(pdtpPrograms).where(eq(pdtpPrograms.year, program.year)).orderBy(asc(pdtpPrograms.version))

  const decisions = await db.select({
    programId: pdtpApprovalDecisions.programId,
    stepLabel: pdtpApprovalDecisions.stepLabel,
    stepOrder: pdtpApprovalDecisions.stepOrder,
    decision: pdtpApprovalDecisions.decision,
    actorName: users.name,
    decidedAt: pdtpApprovalDecisions.decidedAt,
    actingAs: pdtpApprovalDecisions.actingAs,
    contentVersion: pdtpApprovalDecisions.contentVersion,
  }).from(pdtpApprovalDecisions)
    .innerJoin(users, eq(users.id, pdtpApprovalDecisions.actorUserId))
    .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpApprovalDecisions.programId))
    .where(eq(pdtpPrograms.year, program.year))
    .orderBy(asc(pdtpApprovalDecisions.decidedAt))

  return versions.map((version) => ({
    programId: version.id,
    version: version.version,
    status: version.status,
    createdAt: version.createdAt,
    activatedAt: version.activatedAt,
    decisions: decisions
      .filter((decision) => decision.programId === version.id)
      .map((decision) => ({
        stepLabel: decision.stepLabel,
        decision: decision.decision as "approved" | "rejected",
        actorName: decision.actorName,
        decidedAt: decision.decidedAt,
        actingAs: decision.actingAs,
        contentVersion: decision.contentVersion,
      })),
  }))
}
