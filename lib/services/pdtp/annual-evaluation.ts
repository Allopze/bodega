/**
 * lib/services/pdtp/annual-evaluation.ts
 *
 * Evaluación anual del programa de trabajo preventivo (PRG-05, art. 14 DS 44:
 * «evaluación al menos anual, incluida la eficacia»).
 *
 * ## Qué es
 *
 * Una fila por programa y año (`pdtp_annual_evaluations`) con:
 *
 * - el cumplimiento **por objetivo**: meta, logro y «¿se cumplió?» (sí, parcial
 *   o no) con un comentario;
 * - los indicadores del año (`indicatorsSnapshot`), recalculados en cada
 *   guardado y **fijos desde la firma** (firmar guarda primero). Se calculan con `getPdtpManagementReport`, la misma función del reporte de
 *   gestión y de los cierres mensuales: no hay otro cálculo;
 * - las conclusiones (≥ 20 caracteres) y las **medidas de mejora** (qué,
 *   quién, para cuándo) con las que parte el programa del año siguiente;
 * - el experto en prevención vigente al guardar (`expertId`) y la firma de
 *   quien cierra el año (`signedByUserId`, `signedAt`).
 *
 * ## Quién firma
 *
 * La firma la pone quien puede cerrar el año: `prevention:pdtp:lifecycle:manage`,
 * el mismo permiso que gobierna `closePdtpProgramYear`. Una evaluación firmada
 * no se modifica.
 *
 * ## Respaldo firmado (opcional)
 *
 * La tabla no tiene columna para el archivo del respaldo, así que su ruta vive
 * dentro de `indicatorsSnapshot.signedBackup`. El archivo se sube al dominio de
 * evidencia `pdtp_eval`; se reclama (`claimPreventionEvidenceUpload`) con la
 * primera faena operativa del programa, porque el dominio exige una faena y la
 * evaluación es del programa completo.
 */

import { and, asc, eq, inArray, isNotNull } from "drizzle-orm"
import { z } from "zod"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpActivities,
  pdtpAnnualEvaluations,
  pdtpObjectives,
  pdtpPrograms,
  preventionExperts,
  users,
  worksites,
  type PdtpAnnualEvaluation,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import {
  PDTP_EVALUATION_CONCLUSIONS_MIN,
  PDTP_EVALUATION_MET_LABEL,
  PDTP_EVALUATION_MET_VALUES,
  type PdtpEvaluationMet,
} from "@/lib/prevention/pdtp-evaluation"
import { nanoid } from "@/lib/id"
import { pdtpReportActivityStatus } from "@/lib/prevention/pdtp"
import { claimPreventionEvidenceUpload } from "@/lib/services/prevention-evidence-upload"
import { getActiveExpert } from "@/lib/services/prevention-experts"
import { addPdtpChangeLogEntry, type WorksiteScope } from "./helpers"
import { getPdtpManagementReport, summarizePdtpActivityCounts, type PdtpActivityCounts } from "./management-report"
import { listPdtpProgramOperatingWorksiteIds } from "./worksites"

type Client = DB | Tx

export { PDTP_EVALUATION_MET_VALUES, PDTP_EVALUATION_MET_LABEL, PDTP_EVALUATION_CONCLUSIONS_MIN, type PdtpEvaluationMet }

/** Permiso que firma la evaluación: el mismo que gobierna `closePdtpProgramYear`. */
export const PDTP_EVALUATION_SIGN_PERMISSION = "prevention:pdtp:lifecycle:manage"

/**
 * La firma no se puede deshacer: no se ofrece ni se acepta sin nada que evaluar.
 * Las retiradas cuentan: se trabajaron parte del año, y sin firma no se cierra.
 */
export const PDTP_EVALUATION_NO_ACTIVITIES_MESSAGE = "No se puede firmar: el programa no tiene actividades que evaluar."

export const pdtpAnnualEvaluationInputSchema = z.object({
  programId: z.string().min(1, "Programa requerido"),
  objectives: z.array(z.object({
    objectiveId: z.string().min(1).nullable(),
    label: z.string().trim().min(1, "El objetivo necesita un nombre").max(300),
    target: z.string().trim().max(200).nullable().optional().transform((value) => value || null),
    achieved: z.string().trim().max(200).nullable().optional().transform((value) => value || null),
    met: z.enum(PDTP_EVALUATION_MET_VALUES).nullable().optional().transform((value) => value ?? null),
    comment: z.string().trim().max(1000).nullable().optional().transform((value) => value || null),
  })).max(100),
  conclusions: z.string().trim()
    .min(PDTP_EVALUATION_CONCLUSIONS_MIN, `Las conclusiones deben tener al menos ${PDTP_EVALUATION_CONCLUSIONS_MIN} caracteres`)
    .max(5000),
  improvements: z.array(z.object({
    description: z.string().trim().min(3, "Describe la medida de mejora").max(1000),
    ownerName: z.string().trim().max(200).nullable().optional().transform((value) => value || null),
    dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida").nullable().optional().transform((value) => value || null),
  })).max(100),
  /** Ruta de un archivo subido al dominio `pdtp_eval`: respaldo firmado, opcional. */
  signedBackupPath: z.string().min(1).nullable().optional(),
})

export type PdtpAnnualEvaluationInput = z.input<typeof pdtpAnnualEvaluationInputSchema>

/* ── Indicadores del año, congelados ─────────────────────────────────────── */

export type PdtpEvaluationWorksiteIndicators = {
  worksiteId: string
  worksiteName: string
  planned: number
  executed: number
  percent: number | null
  activities: number
  meetingTarget: number
}

export type PdtpEvaluationIndicatorsSnapshot = {
  generatedAt: string
  year: number
  programVersion: number | null
  /** Meta de cumplimiento configurada en el programa (0-1). */
  target: number
  counts: PdtpActivityCounts
  planned: number
  executed: number
  percent: number | null
  worksites: PdtpEvaluationWorksiteIndicators[]
  /** Por objetivo, sumado entre faenas. `null` = actividades sin objetivo declarado. */
  objectives: Array<{ objectiveId: string | null; planned: number; executed: number; percent: number | null }>
  signedBackup?: { path: string; attachedAt: string }
}

function ratio(executed: number, planned: number): number | null {
  return planned > 0 ? Math.round((executed / planned) * 100) / 100 : null
}

function percentLabel(value: number | null): string | null {
  return value === null ? null : `${Math.round(value * 100)} %`
}

/**
 * Calcula los indicadores del año con el reporte de gestión (todo el año, una
 * faena a la vez) y los devuelve junto con el borrador por objetivo que
 * precarga el formulario. Las actividades retiradas no entran al cálculo del
 * logro (PRG-17: se rotulan, no se cuentan como atrasadas).
 */
export async function buildPdtpAnnualEvaluationSuggestion(
  programId: string,
  scope: WorksiteScope,
): Promise<{
  indicators: PdtpEvaluationIndicatorsSnapshot
  objectives: Array<{ objectiveId: string | null; label: string; target: string | null; achieved: string | null; met: PdtpEvaluationMet | null; comment: string | null }>
} | null> {
  const [program] = await db.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
  if (!program) return null

  const operatingIds = await listPdtpProgramOperatingWorksiteIds(programId)
  const worksiteIds = scope === "all" ? operatingIds : operatingIds.filter((id) => scope.includes(id))
  const worksiteRows = worksiteIds.length === 0 ? [] : await db.select({ id: worksites.id, name: worksites.name })
    .from(worksites).where(inArray(worksites.id, worksiteIds)).orderBy(asc(worksites.name))
  const nameById = new Map(worksiteRows.map((row) => [row.id, row.name]))

  const objectiveRows = await db.select().from(pdtpObjectives)
    .where(eq(pdtpObjectives.programId, programId))
    .orderBy(asc(pdtpObjectives.displayOrder), asc(pdtpObjectives.code))

  const perWorksite: PdtpEvaluationWorksiteIndicators[] = []
  const perObjective = new Map<string | null, { planned: number; executed: number }>()
  let counts: PdtpActivityCounts = summarizePdtpActivityCounts([])
  let totalPlanned = 0
  let totalExecuted = 0

  for (const worksiteId of worksiteIds) {
    const report = await getPdtpManagementReport({
      programId,
      worksiteId,
      scope,
      filters: { monthFrom: 1, monthTo: 12 },
    })
    if (!report) continue
    counts = report.counts
    const current = report.activities.filter((row) => !row.retired)
    const planned = current.reduce((sum, row) => sum + row.planned, 0)
    const executed = current.reduce((sum, row) => sum + row.executed, 0)
    totalPlanned += planned
    totalExecuted += executed
    for (const row of current) {
      const entry = perObjective.get(row.objectiveId) ?? { planned: 0, executed: 0 }
      entry.planned += row.planned
      entry.executed += row.executed
      perObjective.set(row.objectiveId, entry)
    }
    // Sin nada planificado en la faena (excluida, o todo antes de su ingreso) no
    // hay meta que cumplir: contarla la daba por incumplida (F132).
    const measured = current.filter((row) => pdtpReportActivityStatus(row) !== "no_plan")
    perWorksite.push({
      worksiteId,
      worksiteName: nameById.get(worksiteId) ?? worksiteId,
      planned,
      executed,
      percent: ratio(executed, planned),
      activities: measured.length,
      meetingTarget: measured.filter((row) => row.meetsTarget).length,
    })
  }

  const indicators: PdtpEvaluationIndicatorsSnapshot = {
    generatedAt: new Date().toISOString(),
    year: program.year,
    programVersion: program.version,
    target: program.complianceTarget,
    counts,
    planned: totalPlanned,
    executed: totalExecuted,
    percent: ratio(totalExecuted, totalPlanned),
    worksites: perWorksite,
    objectives: [...perObjective.entries()].map(([objectiveId, value]) => ({
      objectiveId,
      planned: value.planned,
      executed: value.executed,
      percent: ratio(value.executed, value.planned),
    })),
  }

  const targetLabel = percentLabel(program.complianceTarget)
  const draft = objectiveRows.map((objective) => {
    const value = perObjective.get(objective.id)
    const percent = value ? ratio(value.executed, value.planned) : null
    return {
      objectiveId: objective.id as string | null,
      label: `${objective.code} · ${objective.name}`,
      target: targetLabel,
      achieved: percentLabel(percent),
      met: (percent !== null && percent >= program.complianceTarget ? "si" : null) as PdtpEvaluationMet | null,
      comment: null,
    }
  })
  const unassigned = perObjective.get(null)
  if (unassigned && unassigned.planned > 0) {
    const percent = ratio(unassigned.executed, unassigned.planned)
    draft.push({
      objectiveId: null,
      label: "Actividades sin objetivo declarado",
      target: targetLabel,
      achieved: percentLabel(percent),
      met: percent !== null && percent >= program.complianceTarget ? "si" : null,
      comment: null,
    })
  }
  return { indicators, objectives: draft }
}

/* ── Lectura ─────────────────────────────────────────────────────────────── */

export async function getPdtpAnnualEvaluation(programId: string, client: Client = db): Promise<PdtpAnnualEvaluation | null> {
  const [row] = await client.select().from(pdtpAnnualEvaluations)
    .where(eq(pdtpAnnualEvaluations.programId, programId)).limit(1)
  return row ?? null
}

/** La evaluación con los nombres de quien la firmó y del experto vigente al guardarla. */
export async function getPdtpAnnualEvaluationView(programId: string): Promise<{
  evaluation: PdtpAnnualEvaluation
  signerName: string | null
  expertName: string | null
} | null> {
  const evaluation = await getPdtpAnnualEvaluation(programId)
  if (!evaluation) return null
  const [signer] = evaluation.signedByUserId
    ? await db.select({ name: users.name }).from(users).where(eq(users.id, evaluation.signedByUserId)).limit(1)
    : []
  const [expert] = evaluation.expertId
    ? await db.select({ fullName: preventionExperts.fullName }).from(preventionExperts).where(eq(preventionExperts.id, evaluation.expertId)).limit(1)
    : []
  return { evaluation, signerName: signer?.name ?? null, expertName: expert?.fullName ?? null }
}

/**
 * ¿El año tiene una evaluación firmada? Se busca entre TODAS las versiones del
 * año: el programa activo puede ser una v2 y la evaluación haberse guardado
 * sobre la v1 (o al revés). Lo usa `closePdtpProgramYear`.
 */
export async function getSignedPdtpEvaluationForYear(year: number, client: Client = db): Promise<PdtpAnnualEvaluation | null> {
  const [row] = await client.select().from(pdtpAnnualEvaluations)
    .where(and(eq(pdtpAnnualEvaluations.year, year), isNotNull(pdtpAnnualEvaluations.signedAt)))
    .limit(1)
  return row ?? null
}

export function pdtpEvaluationHref(programId: string): string {
  return `/prevencion/pdtp/${programId}/evaluacion-anual`
}

/** Mensaje que ve quien intenta cerrar el año sin evaluación firmada. */
export function pdtpEvaluationRequiredMessage(year: number, programId: string): string {
  return `Falta la evaluación anual firmada del programa ${year} (art. 14 DS 44). Complétala y fírmala en ${pdtpEvaluationHref(programId)} antes de cerrar el año.`
}

/* ── Escritura ───────────────────────────────────────────────────────────── */

function assertGlobalScope(scope: WorksiteScope) {
  // Evalúa el programa completo, no una faena: mismo criterio que cerrar el año.
  if (scope !== "all") throw new Error("Se requiere alcance global de faenas para evaluar el programa del año.")
}

/**
 * Guarda (o actualiza) el borrador de la evaluación. Congela los indicadores en
 * este momento. Una evaluación firmada no se modifica.
 */
export async function savePdtpAnnualEvaluation(
  rawInput: PdtpAnnualEvaluationInput,
  userId: string,
  scope: WorksiteScope,
): Promise<PdtpAnnualEvaluation> {
  assertGlobalScope(scope)
  const input = pdtpAnnualEvaluationInputSchema.parse(rawInput)
  const suggestion = await buildPdtpAnnualEvaluationSuggestion(input.programId, scope)
  if (!suggestion) throw new Error("Programa PDTP no encontrado.")
  const [operatingWorksiteId] = await listPdtpProgramOperatingWorksiteIds(input.programId)

  return db.transaction(async (tx) => {
    const [program] = await tx.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, input.programId)).limit(1).for("update")
    if (!program) throw new Error("Programa PDTP no encontrado.")
    const [existing] = await tx.select().from(pdtpAnnualEvaluations)
      .where(eq(pdtpAnnualEvaluations.programId, program.id)).limit(1).for("update")
    if (existing?.signedAt) throw new Error("La evaluación de este año ya está firmada y no se puede modificar.")

    const expert = await getActiveExpert(tx)
    const now = new Date().toISOString()

    const indicators: PdtpEvaluationIndicatorsSnapshot = { ...suggestion.indicators }
    const previousBackup = (existing?.indicatorsSnapshot as Partial<PdtpEvaluationIndicatorsSnapshot> | undefined)?.signedBackup
    if (input.signedBackupPath) {
      if (previousBackup?.path !== input.signedBackupPath) {
        if (!operatingWorksiteId) throw new Error("El programa no tiene faenas operativas a las que ligar el respaldo.")
        await claimPreventionEvidenceUpload(tx, {
          path: input.signedBackupPath,
          domain: "pdtp_eval",
          worksiteId: operatingWorksiteId,
          userId,
        })
      }
      indicators.signedBackup = { path: input.signedBackupPath, attachedAt: previousBackup?.path === input.signedBackupPath ? previousBackup.attachedAt : now }
    } else if (previousBackup) {
      // Sin ruta nueva se conserva el respaldo ya adjunto.
      indicators.signedBackup = previousBackup
    }

    const values = {
      objectives: input.objectives,
      indicatorsSnapshot: indicators,
      conclusions: input.conclusions,
      improvements: input.improvements,
      expertId: expert?.id ?? null,
      // Tanda 3: la ruta vive en su columna; el jsonb conserva `attachedAt`.
      signedBackupPath: indicators.signedBackup?.path ?? existing?.signedBackupPath ?? null,
      updatedAt: now,
    }
    let saved: PdtpAnnualEvaluation
    if (existing) {
      const [updated] = await tx.update(pdtpAnnualEvaluations).set(values)
        .where(eq(pdtpAnnualEvaluations.id, existing.id)).returning()
      saved = updated!
    } else {
      const [inserted] = await tx.insert(pdtpAnnualEvaluations).values({
        id: nanoid(),
        programId: program.id,
        year: program.year,
        createdByUserId: userId,
        createdAt: now,
        ...values,
      }).returning()
      saved = inserted!
    }

    await addPdtpChangeLogEntry(
      program.id, program.version, userId, "lifecycle",
      null,
      { evaluationId: saved.id, year: program.year },
      `Evaluación anual ${program.year} ${existing ? "actualizada" : "iniciada"} (borrador).`,
      tx,
    )
    await recordAudit({
      userId,
      action: existing ? "update" : "create",
      entityType: "pdtp_annual_evaluation",
      entityId: saved.id,
      entityCode: String(program.year),
      newState: { programId: program.id, draft: true },
    }, tx)
    return saved
  })
}

/**
 * Firma la evaluación: queda inmutable y habilita el cierre del año. Exige
 * haber guardado antes (con indicadores y conclusiones) y que el programa tenga
 * o haya tenido alguna actividad.
 */
export async function signPdtpAnnualEvaluation(
  input: { programId: string },
  userId: string,
  scope: WorksiteScope,
): Promise<PdtpAnnualEvaluation> {
  assertGlobalScope(scope)
  return db.transaction(async (tx) => {
    const [program] = await tx.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, input.programId)).limit(1).for("update")
    if (!program) throw new Error("Programa PDTP no encontrado.")
    const [evaluation] = await tx.select().from(pdtpAnnualEvaluations)
      .where(eq(pdtpAnnualEvaluations.programId, program.id)).limit(1).for("update")
    if (!evaluation) throw new Error("Guarda la evaluación antes de firmarla.")
    if (evaluation.signedAt) return evaluation
    const [activity] = await tx.select({ id: pdtpActivities.id }).from(pdtpActivities)
      .where(eq(pdtpActivities.programId, program.id)).limit(1)
    if (!activity) throw new Error(PDTP_EVALUATION_NO_ACTIVITIES_MESSAGE)

    const expert = await getActiveExpert(tx)
    const now = new Date().toISOString()
    const [signed] = await tx.update(pdtpAnnualEvaluations).set({
      signedByUserId: userId,
      signedAt: now,
      expertId: expert?.id ?? evaluation.expertId,
      updatedAt: now,
    }).where(and(eq(pdtpAnnualEvaluations.id, evaluation.id))).returning()

    await addPdtpChangeLogEntry(
      program.id, program.version, userId, "lifecycle",
      { signedAt: null },
      { signedAt: now, evaluationId: evaluation.id },
      `Evaluación anual ${program.year} firmada.`,
      tx,
    )
    await recordAudit({
      userId,
      action: "close",
      entityType: "pdtp_annual_evaluation",
      entityId: evaluation.id,
      entityCode: String(program.year),
      newState: { signedAt: now, programId: program.id },
    }, tx)
    return signed!
  })
}
