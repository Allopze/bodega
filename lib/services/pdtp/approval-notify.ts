import { logger } from "@/lib/logger"
import { notifyManyUser } from "@/lib/services/notification-create"
import { getUserIdsWithPermission } from "@/lib/services/notification-targeting"
import { displayApprovalStepLabel } from "@/lib/prevention/pdtp/approval-step-label"

/**
 * PD-3 (A12): aviso al siguiente aprobador del programa.
 *
 * Al enviar el programa a revisión, y cada vez que se aprueba un paso, quien
 * tiene el paso siguiente se enteraba por casualidad: ninguna pantalla ni correo
 * le decía que el programa lo esperaba, y la espera sólo la veía el cron semanal
 * semanas después. Este aviso va a quien PUEDE resolver el paso (con su permiso y
 * sin quien la segregación le impide firmarlo), DESPUÉS del commit
 * (`notifyAfterCommit` en el llamador) y con el mismo formato de `dedupeKey` que
 * `runPdtpSignaturePendingReminders` (`pdtp-firma-pendiente:<entidad>:<id>:<estado>:<escalón>`).
 *
 * Sin duplicar con el cron: el cron recorre planes de emergencia, matrices MIPER y
 * versiones documentales, no los programas (`entityType: "pdtp_program"`), y su
 * escalón nunca coincide con el de este aviso inicial (`<paso>-v<versión>`).
 * Quien hoy no tiene a quién avisar queda en el log, como en el cron.
 */
export type ApprovalStepRow = {
  code: string
  label: string
  stepOrder: number
  isRequired: boolean
  requiredPermission: string
  /** `jsonb` en la tabla: llega como `unknown`; se lee como la lista de reglas que es. */
  segregationRules: unknown
}

type ApprovalDecisionRow = { stepCode: string; decision: string; actorUserId: string }

export type PdtpPendingApprovalArgs = {
  program: {
    id: string
    title: string
    contentVersion: number
    elaboratedByUserId: string | null
    reviewStartedByUserId: string | null
  }
  steps: readonly ApprovalStepRow[]
  /** Las decisiones de la versión vigente, incluida la que acaba de tomarse. */
  decisions: readonly ApprovalDecisionRow[]
  /** Quien acaba de actuar (envió a revisión o aprobó el paso anterior): ya lo sabe. */
  actorUserId: string
}

/** El primer paso obligatorio sin aprobar, en el orden del flujo; `null` si ya no falta ninguno. */
export function nextPendingApprovalStep<T extends Pick<ApprovalStepRow, "code" | "stepOrder" | "isRequired">>(
  steps: readonly T[],
  decisions: readonly Pick<ApprovalDecisionRow, "stepCode" | "decision">[],
): T | null {
  const approved = new Set(decisions.filter((item) => item.decision === "approved").map((item) => item.stepCode))
  return [...steps]
    .sort((left, right) => left.stepOrder - right.stepOrder)
    .find((step) => step.isRequired && !approved.has(step.code)) ?? null
}

/**
 * Por qué la segregación no deja a esta persona resolver el paso: `reason` es el
 * error que devuelve el servidor y `ownReason` lo que lee ella en la ficha.
 */
export type SegregationConflict = { userId: string; reason: string; ownReason: string }

/**
 * Quienes, aunque tengan el permiso del paso, no pueden resolverlo por la
 * segregación configurada, con su motivo. Es la ÚNICA regla: la decisión
 * (`decidePdtpApprovalStep`), los botones de la ficha, el aviso (PD-3) y el
 * «Lo puede hacer» de la pantalla (PD-2, `loadPdtpEmptyReason`) la comparten,
 * para no mandar a nadie a una acción que el servidor le niega.
 */
export function segregationConflicts(
  step: ApprovalStepRow,
  args: { program: Pick<PdtpPendingApprovalArgs["program"], "elaboratedByUserId" | "reviewStartedByUserId"> } & Pick<PdtpPendingApprovalArgs, "steps" | "decisions">,
): SegregationConflict[] {
  const conflicts: SegregationConflict[] = []
  const block = (userId: string | null | undefined, reason: string, own: string) => {
    if (userId) conflicts.push({ userId, reason, ownReason: `${own}, así que este paso lo aprueba otra persona.` })
  }
  const actorOf = (code: string) => args.decisions.find((item) => item.stepCode === code)?.actorUserId
  const ordered = [...args.steps].sort((left, right) => left.stepOrder - right.stepOrder)
  const rules = Array.isArray(step.segregationRules) ? (step.segregationRules as string[]) : []
  for (const rule of rules) {
    if (rule === "not_elaborator") {
      block(args.program.elaboratedByUserId, `La persona que elaboró el programa no puede resolver el paso ${step.label}.`, "Tú elaboraste este programa")
      // PREV-M05: quien lo envió a revisión tampoco. Sin esto, un prevencionista
      // que no lo creó podía editarlo, enviarlo y aprobarlo él mismo.
      block(args.program.reviewStartedByUserId, `La persona que envió el programa a revisión no puede resolver el paso ${step.label}.`, "Tú enviaste este programa a revisión")
    } else if (rule === "different_from_previous") {
      const previous = [...ordered].reverse().find((item) => item.stepOrder < step.stepOrder)
      if (previous) block(actorOf(previous.code), `${previous.label} y ${step.label} deben ser resueltos por personas distintas.`, "Tú ya aprobaste el paso anterior")
    } else if (rule.startsWith("different_from_step:")) {
      const comparedCode = rule.slice("different_from_step:".length)
      block(actorOf(comparedCode), `Los pasos ${comparedCode} y ${step.label} deben ser resueltos por personas distintas.`, "Tú ya aprobaste otro paso")
    }
  }
  return conflicts
}

export function segregatedUserIds(...args: Parameters<typeof segregationConflicts>): Set<string> {
  return new Set(segregationConflicts(...args).map((conflict) => conflict.userId))
}

export async function notifyPdtpPendingApproval(args: PdtpPendingApprovalArgs): Promise<void> {
  const step = nextPendingApprovalStep(args.steps, args.decisions)
  // Ya no falta ninguna firma: sigue la activación, no un aprobador.
  if (!step) return
  const stepRow = args.steps.find((item) => item.code === step.code)!
  const blocked = segregatedUserIds(stepRow, args)
  const recipients = (await getUserIdsWithPermission(stepRow.requiredPermission))
    .filter((userId) => userId !== args.actorUserId && !blocked.has(userId))
  const stepLabel = displayApprovalStepLabel(stepRow)
  if (recipients.length === 0) {
    logger.warn(
      { programId: args.program.id, stepCode: stepRow.code, permission: stepRow.requiredPermission },
      "[pdtp-firma-pendiente] Programa esperando un paso que nadie puede dar.",
    )
    return
  }
  await notifyManyUser(recipients, {
    type: "system_alert",
    title: "Hay un registro de Prevención esperando tu firma",
    body: `El programa de trabajo preventivo «${args.program.title}» espera tu paso: ${stepLabel}.`,
    entityType: "pdtp_program",
    entityId: args.program.id,
    entityHref: `/prevencion/pdtp/${args.program.id}`,
    // Mismo formato que el cron; el escalón es el paso y la versión del contenido:
    // una revisión nueva (v+1 tras un rechazo) es una espera nueva y avisa de nuevo.
    dedupeKey: `pdtp-firma-pendiente:pdtp_program:${args.program.id}:in_review:${stepRow.code}-v${args.program.contentVersion}`,
  })
}
