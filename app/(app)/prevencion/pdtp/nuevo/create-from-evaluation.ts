"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { ZodError } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { logger } from "@/lib/logger"
import { getPdtpAnnualEvaluation } from "@/lib/services/pdtp/annual-evaluation"
import { createAnnualPdtpProgram, upsertPdtpObjective } from "@/lib/services/prevention-pdtp"
import type { ActionState } from "@/lib/validation/prevention"
import { pdtpProgramCreateSchema } from "@/lib/validation/prevention"
import { formatDate } from "@/lib/utils"
import { evaluationImprovementObjectiveName } from "./evaluation-improvements"
import { readNewProgramWorksiteIds } from "./new-program-worksites"

const REVALIDATE = "/prevencion/pdtp"

/**
 * PRG-05 (cierre): crea el programa del año igual que `createPdtpProgramAction`
 * y, además, convierte en objetivos del programa nuevo las medidas de mejora de
 * la evaluación anual firmada que la persona confirmó una por una (casillas
 * `improvement`). Nada se crea sin confirmación: sin casillas marcadas, el
 * resultado es el mismo que el de la acción de siempre.
 *
 * El texto de las medidas se lee de la evaluación en el servidor; del navegador
 * sólo llegan los números de las confirmadas.
 */
export async function createPdtpProgramFromEvaluationAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState & { programId?: string }> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error
  const session = guard.session

  let programId: string
  try {
    const parsed = pdtpProgramCreateSchema.parse({
      year: formData.get("year"),
      origin: formData.get("origin") || undefined,
      sourceProgramId: formData.get("sourceProgramId") || undefined,
    })
    // PRG-16: las faenas elegidas se aplican en la transacción que crea el programa.
    const worksiteScope = resolveWorksiteScope(session)
    const worksiteIds = readNewProgramWorksiteIds(formData)
    const result = await createAnnualPdtpProgram({
      year: parsed.year,
      userId: session.user.id,
      source: parsed.origin === "previous_program" && parsed.sourceProgramId
        ? { kind: "previous_program", programId: parsed.sourceProgramId }
        : parsed.origin === "base" ? { kind: "base" } : undefined,
      ...(worksiteIds.length > 0 ? { worksiteIds, worksiteScope: worksiteScope.mode === "all" ? "all" as const : worksiteScope.ids } : {}),
    })
    if (!result.created) {
      return {
        ok: false,
        message: `El programa ${parsed.year} ya existe (v${result.program.version}); no se creó otro.`,
        programId: result.programId,
      }
    }
    programId = result.programId

    const picked = formData.getAll("improvement").map((value) => Number(value)).filter((value) => Number.isInteger(value) && value >= 0)
    const fromProgramId = String(formData.get("fromEvaluationProgramId") ?? "")
    if (picked.length > 0 && fromProgramId) {
      const evaluation = await getPdtpAnnualEvaluation(fromProgramId)
      const improvements = evaluation?.signedAt && Array.isArray(evaluation.improvements)
        ? evaluation.improvements as Array<{ description?: unknown; ownerName?: unknown; dueOn?: unknown }>
        : []
      let sequence = 0
      for (const index of [...new Set(picked)].sort((a, b) => a - b)) {
        const improvement = improvements[index]
        if (!improvement || typeof improvement.description !== "string") continue
        sequence += 1
        try {
          await upsertPdtpObjective({
            programId,
            code: `MEJ-${String(sequence).padStart(2, "0")}`,
            name: evaluationImprovementObjectiveName({
              description: improvement.description,
              ownerName: typeof improvement.ownerName === "string" ? improvement.ownerName : null,
              dueOn: typeof improvement.dueOn === "string" ? formatDate(improvement.dueOn) : null,
            }),
          }, session.user.id)
        } catch (error) {
          // El programa ya existe: una medida que no se pudo cargar no lo deshace.
          // Queda en el log y se puede agregar a mano desde Objetivos.
          logger.error({ error, programId, index }, "[pdtp-nuevo] No se pudo crear el objetivo desde la evaluación anual.")
        }
      }
    }
  } catch (error) {
    if (error instanceof ZodError) {
      return { ok: false, message: "Revisa los campos marcados.", fieldErrors: error.flatten().fieldErrors as Record<string, string[]> }
    }
    return actionErrorResult(error, "No se pudo completar la acción. Intenta nuevamente.")
  }
  revalidatePath(REVALIDATE)
  redirect(`${REVALIDATE}/${programId}/editar`)
}
