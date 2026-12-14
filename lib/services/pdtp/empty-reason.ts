import { logger } from "@/lib/logger"
import { listPermissionHolders } from "@/lib/services/permission-holders"
import { describePdtpEmptyReason, type PdtpEmptyReason } from "@/lib/prevention/pdtp/empty-reason"
import { displayApprovalStepLabel } from "@/lib/prevention/pdtp/approval-step-label"
import { listPdtpApprovalProgress } from "./approval-flow"
import { segregatedUserIds } from "./approval-notify"

const SUBMIT_REVIEW_PERMISSION = "prevention:pdtp:submit_review"
const ACTIVATE_PERMISSION = "prevention:pdtp:activate"
const APPROVE_EXECUTIONS_PERMISSION = "prevention:pdtp:approve"

type NextStep = {
  label: string
  requiredPermission: string
  /** Quienes tienen el permiso pero la segregación del paso les impide darlo (sólo en revisión). */
  blockedUserIds: readonly string[]
}

/**
 * PD-2 (A12): el paso que falta para que el programa acredite (o para que lo
 * registrado cuente), con el permiso real que lo da.
 *
 * En revisión sale de los pasos de aprobación del propio programa
 * (`requiredPermission` de cada uno), no de una lista fija: el flujo es
 * configurable (`replacePdtpApprovalSteps`). Los bloqueados por segregación salen
 * de la misma regla que el aviso (`segregatedUserIds`): borrador y rechazado no
 * excluyen a nadie.
 */
async function resolveNextStep(
  program: { id: string; status: string },
  pendingExecutions: number,
): Promise<NextStep | null> {
  if (program.status === "draft") return { label: "enviarlo a revisión", requiredPermission: SUBMIT_REVIEW_PERMISSION, blockedUserIds: [] }
  if (program.status === "rejected") {
    return { label: "corregirlo y enviarlo de nuevo a revisión", requiredPermission: SUBMIT_REVIEW_PERMISSION, blockedUserIds: [] }
  }
  if (program.status === "in_review") {
    const { program: row, steps } = await listPdtpApprovalProgress(program.id)
    const pending = steps.find((step) => step.isRequired && step.decision?.decision !== "approved")
    if (pending) {
      const decisions = steps.flatMap((step) => step.decision ? [step.decision] : [])
      return {
        label: `el paso «${displayApprovalStepLabel(pending)}»`,
        requiredPermission: pending.requiredPermission,
        blockedUserIds: [...segregatedUserIds(pending, {
          program: {
            id: row.id,
            title: row.title,
            contentVersion: row.contentVersion,
            elaboratedByUserId: row.elaboratedByUserId,
            reviewStartedByUserId: row.reviewStartedByUserId,
          },
          steps,
          decisions,
        })],
      }
    }
    // Todos los pasos firmados y el programa sigue en revisión: falta activarlo.
    return { label: "activarlo", requiredPermission: ACTIVATE_PERMISSION, blockedUserIds: [] }
  }
  if (program.status === "active" && pendingExecutions > 0) {
    return { label: "aprobar las ejecuciones registradas", requiredPermission: APPROVE_EXECUTIONS_PERMISSION, blockedUserIds: [] }
  }
  return null
}

/**
 * Por qué el indicador del programa está vacío o en cero, o `null` si hay avance
 * acreditado. Nunca rechaza: es una ayuda de lectura y no debe tumbar el tablero.
 */
export async function loadPdtpEmptyReason(args: {
  year: number
  program: { id: string; status: string } | null
  planned: number
  executed: number
  pendingExecutions: number
  viewerPermissions?: readonly string[] | null
}): Promise<PdtpEmptyReason | null> {
  // Con avance acreditado no hay nada que explicar.
  if (args.planned > 0 && args.executed > 0 && args.program && ["active", "closed", "archived"].includes(args.program.status)) return null
  try {
    const nextStep = args.program ? await resolveNextStep(args.program, args.pendingExecutions) : null
    const holders = nextStep
      ? await listPermissionHolders({
          permission: nextStep.requiredPermission,
          excludeUserIds: nextStep.blockedUserIds,
          limit: 3,
        })
      : null
    return describePdtpEmptyReason({
      ...args,
      nextStep: nextStep ? { label: nextStep.label, requiredPermission: nextStep.requiredPermission } : null,
      holders: holders
        ? {
            names: holders.holders.map((holder) => holder.name),
            more: Math.max(0, holders.othersCount - holders.holders.length),
            permissionDescription: holders.permissionDescription,
            blockedBySegregation: holders.excludedCount > 0,
          }
        : null,
    })
  } catch (err) {
    logger.error({ err, programId: args.program?.id }, "[pdtp/empty-reason] No se pudo explicar el indicador vacío.")
    return null
  }
}
