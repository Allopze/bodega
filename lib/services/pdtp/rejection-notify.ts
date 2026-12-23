import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { pdtpActivities, pdtpPrograms, users, worksites } from "@/db/schema"
import { logger } from "@/lib/logger"
import { notifySafeWithRetry } from "@/lib/services/notification-create"
import { getUserIdsWithPermission } from "@/lib/services/notification-targeting"
import { MONTH_NAMES } from "@/lib/utils"

/**
 * Aviso a quien registró una ejecución cuando se la rechazan.
 *
 * El rechazo devuelve la semana a quien la registró, pero nadie se lo decía: se
 * enteraba si volvía a abrir la planilla. El aviso va sólo a la campana, sin
 * correo (decisión del usuario, 2026-12-22), y lleva a la pantalla donde esa
 * persona puede corregir y volver a enviar.
 *
 * Lo que llegó desde otro módulo (`origin = 'integration'`) no avisa, aunque lleve
 * el autor del hecho de origen (PRV-02): esa persona no lo registró en el PDTP y
 * tampoco puede corregirlo desde aquí.
 */
export type RejectedPdtpExecution = {
  id: string
  activityId: string
  worksiteId: string
  year: number
  month: number
  week: number
  obligationId: string | null
  origin: string
  executedByUserId: string | null
  rejectedByUserId: string | null
  rejectedAt: string | null
  rejectionReason: string | null
}

/** El motivo completo (hasta 1000 caracteres) se lee en la planilla; la campana lleva lo que cabe. */
const MAX_REASON_LENGTH = 280

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

/**
 * Dónde se corrige. Un caso a demanda se reporta de nuevo en su bandeja; una
 * semana, en Actividades. Quien sólo deja constancias no entra a Actividades.
 */
export function rejectedPdtpExecutionHref(input: {
  execution: Pick<RejectedPdtpExecution, "activityId" | "worksiteId" | "year" | "month" | "week" | "obligationId">
  programId: string
  activityName: string
  canUseSheet: boolean
}): string {
  const { execution } = input
  if (execution.obligationId) {
    return `/prevencion/pdtp/obligaciones?${new URLSearchParams({ faena: execution.worksiteId, q: input.activityName })}`
  }
  if (!input.canUseSheet) {
    return `/prevencion/constancias?${new URLSearchParams({ faena: execution.worksiteId, actividad: execution.activityId })}`
  }
  return `/prevencion/pdtp/actividades?${new URLSearchParams({
    programa: input.programId,
    faena: execution.worksiteId,
    vista: "semana",
    anio: String(execution.year),
    mes: String(execution.month),
    semana: String(execution.week),
    actividad: execution.activityId,
  })}`
}

/** Se llama después del commit: un rechazo revertido no puede dejar un aviso. */
export async function notifyPdtpExecutionRejected(execution: RejectedPdtpExecution): Promise<void> {
  const recipientId = execution.executedByUserId
  if (execution.origin === "integration" || !recipientId || recipientId === execution.rejectedByUserId) return
  try {
    const [[context], [recipient], reviewer, sheetUserIds] = await Promise.all([
      db.select({
        programId: pdtpPrograms.id,
        n: pdtpActivities.n,
        activityName: pdtpActivities.activity,
        worksiteName: worksites.name,
      }).from(pdtpActivities)
        .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpActivities.programId))
        .innerJoin(worksites, eq(worksites.id, execution.worksiteId))
        .where(eq(pdtpActivities.id, execution.activityId))
        .limit(1),
      db.select({ id: users.id }).from(users).where(and(eq(users.id, recipientId), eq(users.isActive, true))).limit(1),
      execution.rejectedByUserId
        ? db.select({ name: users.name }).from(users).where(eq(users.id, execution.rejectedByUserId)).limit(1)
        : Promise.resolve([]),
      getUserIdsWithPermission("prevention:pdtp:execute"),
    ])
    if (!context || !recipient) return
    const reviewerName = reviewer[0]?.name
    const when = execution.obligationId ? "" : ` (${MONTH_NAMES[execution.month - 1]}, semana ${execution.week})`
    const reason = shorten(execution.rejectionReason?.trim() ?? "", MAX_REASON_LENGTH)
    await notifySafeWithRetry({
      userId: recipientId,
      type: "pdtp_execution_rejected",
      title: `Rechazaron tu registro de la actividad N°${context.n}${when}`,
      // El motivo va primero: es lo que hay que resolver, y la campana corta el texto.
      body: [
        `${reviewerName ? `Motivo de ${reviewerName}` : "Motivo"}: ${reason}${/[.!?…]$/.test(reason) ? "" : "."}`,
        `${context.activityName} · ${context.worksiteName}.`,
        "Corrígelo y vuelve a enviarlo.",
      ].join(" "),
      entityType: "pdtp_execution",
      entityId: execution.id,
      entityHref: rejectedPdtpExecutionHref({
        execution,
        programId: context.programId,
        activityName: context.activityName,
        canUseSheet: sheetUserIds.includes(recipientId),
      }),
      // La misma fila se corrige y puede rechazarse otra vez: cada rechazo avisa una vez.
      dedupeKey: `pdtp-rechazo:${execution.id}:${execution.rejectedAt ?? ""}`,
      bellOnly: true,
    })
  } catch (error) {
    logger.error({ err: error, executionId: execution.id }, "[pdtp] no se pudo avisar el rechazo de la ejecución")
  }
}
