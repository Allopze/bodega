import { and, eq, inArray, isNull, max, sql } from "drizzle-orm"
import { logger } from "@/lib/logger"
import { db } from "@/db"
import {
  preventionCommitteeElections,
  preventionCommitteeMeetingSuggestions,
  preventionCommitteeMeetings,
  preventionCommitteeProgramActivities,
  preventionCommitteePrograms,
  preventionCommittees,
} from "@/db/schema"
import { assessMeetingCadence, isMandateExpired } from "@/lib/prevention/cphs"
import { activityDeadline } from "@/lib/prevention/cphs-program"
import { assessDtRegistration } from "@/lib/prevention/cphs-election"
import { EXTRAORDINARY_MEETING_REASON_LABEL, type ExtraordinaryMeetingReason } from "@/lib/prevention/cphs-deliveries"
import { expireLapsedCommittees } from "@/lib/services/prevention-cphs"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import { sweepPreventiveOrganizationObligations } from "@/lib/services/pdtp-adapters/preventive-organization-connector"
import {
  createNotifications,
  getUserIdsWithPermissionForWorksite,
} from "@/lib/services/notifications"
import { formatDate, todayInChile } from "@/lib/utils"

export interface CphsReminderResult {
  expiredCommittees: number
  mandateWarnings: number
  cadenceWarnings: number
  overdueActivities: number
  /** Actas de elección sin registrar en la DT a 5 o 1 día hábil del plazo, o ya vencidas. */
  dtRegistrationWarnings: number
  /** Sesiones convocadas cuya acta sigue sin cerrarse a 3 o 7 días de su fecha (PV-10, F58). */
  minutesReminders: number
  /** Reuniones extraordinarias sin citar ni descartar a 3 o 7 días de nacer la sugerencia (PV-10, F47). */
  suggestionReminders: number
  notifiedUsers: number
  /**
   * Obligaciones de la N°11 abiertas por el barrido de organización preventiva:
   * faenas cuya dotación exige comité o delegado y no lo tienen.
   */
  preventiveOrganization: { evaluated: number; opened: number; alreadyOpen: number; skipped: number; errors: number }
  /** Entidades omitidas por error, para que una corrida degradada sea visible. */
  errors: number
}

/** Registro del acta en la DT (art. 36 DS 44): avisa a 5 y a 1 día hábil del vencimiento, y todos los días hábiles de atraso, por mes. */
const DT_REGISTRATION_WARNING_BUSINESS_DAYS = [5, 1] as const

/** Una sesión sin acta o una reunión extraordinaria sin decidir recuerda a los 3 y a los 7 días (PV-10). */
const PENDING_REMINDER_DAYS = [3, 7] as const

/** El umbral más alto que ya se cruzó: a 5 días avisa «3», a 12 avisa «7». Cada umbral se avisa una sola vez. */
export function selectPendingReminderThreshold(daysPending: number): 3 | 7 | null {
  return [...PENDING_REMINDER_DAYS].reverse().find((days) => daysPending >= days) ?? null
}

/** Días corridos entre dos fechas civiles `YYYY-MM-DD`. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Avisos escalonados: a 60, 30 y 7 días el mensaje cambia y el dedupe también. */
const MANDATE_WARNING_DAYS = [60, 30, 7] as const

function addDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00.000Z`)
  result.setUTCDate(result.getUTCDate() + days)
  return result.toISOString().slice(0, 10)
}

export function selectMandateWarningThreshold(mandateEndsOn: string, today: string): 60 | 30 | 7 | null {
  return [...MANDATE_WARNING_DAYS]
    .reverse()
    .find((days) => mandateEndsOn <= addDays(today, days)) ?? null
}

/**
 * Job diario del comité paritario. Cubre tres deberes que hasta ahora sólo se
 * veían entrando a la pantalla: renovar el mandato antes de que venza, sesionar
 * cada mes y ejecutar el programa de trabajo.
 *
 * También es el único llamador de `expireLapsedCommittees`, que existía sin que
 * nadie la invocara fuera de su test: sin esto un comité con mandato vencido se
 * quedaba en `active` para siempre.
 */
export async function runPreventionCphsReminders(): Promise<CphsReminderResult> {
  // Contador de entidades omitidas por error: viaja en el JSON del cron para
  // que una corrida degradada sea visible en vez de parecer exitosa.
  let errors = 0
  const { expired } = await expireLapsedCommittees()

  // Después de vencer los mandatos, no antes: la brecha se evalúa contra la
  // verdad post-vencimiento. Y antes del corte por "no hay comités", porque una
  // faena sin ningún comité es justamente el caso que este barrido busca.
  const preventiveOrganization = await sweepPreventiveOrganizationObligations()

  const committees = await db.select({
    id: preventionCommittees.id,
    name: preventionCommittees.name,
    worksiteId: preventionCommittees.worksiteId,
    mandateEndsOn: preventionCommittees.mandateEndsOn,
  }).from(preventionCommittees).where(eq(preventionCommittees.status, "active"))

  const today = todayInChile()
  const now = new Date().toISOString()
  const notified = new Set<string>()
  let mandateWarnings = 0
  let cadenceWarnings = 0
  let overdueActivities = 0
  let dtRegistrationWarnings = 0
  let minutesReminders = 0
  let suggestionReminders = 0

  if (committees.length === 0) {
    return { expiredCommittees: expired, mandateWarnings, cadenceWarnings, overdueActivities, dtRegistrationWarnings, minutesReminders, suggestionReminders, notifiedUsers: 0, preventiveOrganization, errors }
  }

  const committeeIds = committees.map((row) => row.id)

  // Una consulta por faena, no una por comité: varias faenas repiten manager.
  const managersByWorksite = new Map<string, string[]>()
  await Promise.all([...new Set(committees.map((row) => row.worksiteId))].map(async (worksiteId) => {
    managersByWorksite.set(worksiteId, await getUserIdsWithPermissionForWorksite("prevention:cphs:manage", worksiteId))
  }))

  const [lastMeetings, activities, pendingElections] = await Promise.all([
    // `heldAt` y no `closedAt`: la cadencia mide cuándo SESIONÓ el comité, no
    // cuándo se firmó el acta. Con `closedAt` este job y la pantalla (que ya
    // usaba `heldAt`) contestaban distinto sobre el mismo comité — el acta de
    // enero firmada en marzo lo daba al día en marzo.
    db.select({
      committeeId: preventionCommitteeMeetings.committeeId,
      lastHeldAt: max(preventionCommitteeMeetings.heldAt),
    })
      .from(preventionCommitteeMeetings)
      .where(and(
        inArray(preventionCommitteeMeetings.committeeId, committeeIds),
        eq(preventionCommitteeMeetings.status, "closed"),
      ))
      .groupBy(preventionCommitteeMeetings.committeeId),
    db.select({
      activity: preventionCommitteeProgramActivities,
      programYear: preventionCommitteePrograms.year,
      committeeId: preventionCommitteePrograms.committeeId,
    })
      .from(preventionCommitteeProgramActivities)
      .innerJoin(preventionCommitteePrograms, eq(preventionCommitteePrograms.id, preventionCommitteeProgramActivities.programId))
      .where(and(
        inArray(preventionCommitteePrograms.committeeId, committeeIds),
        eq(preventionCommitteePrograms.status, "active"),
        eq(preventionCommitteeProgramActivities.status, "planned"),
      )),
    db.select().from(preventionCommitteeElections).where(and(
      inArray(preventionCommitteeElections.committeeId, committeeIds),
      isNull(preventionCommitteeElections.dtRegisteredOn),
    )),
  ])
  const lastBy = new Map(lastMeetings.map((row) => [row.committeeId, row.lastHeldAt]))
  const committeeById = new Map(committees.map((committee) => [committee.id, committee]))

  for (const committee of committees) {
    try {
      const managers = managersByWorksite.get(committee.worksiteId) ?? []
      if (managers.length === 0) continue
      const href = `/prevencion/cphs/${committee.id}`

      // El umbral más cercano que ya se cruzó manda: a 25 días avisa "30", no "60".
      const threshold = selectMandateWarningThreshold(committee.mandateEndsOn, today)
      if (threshold && !isMandateExpired(committee.mandateEndsOn, today)) {
        mandateWarnings++
        managers.forEach((id) => notified.add(id))
        await createNotifications(managers, {
          type: "system_alert",
          title: `Mandato del comité por vencer: ${committee.name}`,
          body: `El mandato termina el ${committee.mandateEndsOn}. Convoca la elección de la nueva directiva antes de esa fecha.`,
          entityType: "prevention_committee",
          entityId: committee.id,
          entityHref: href,
          dedupeKey: `cphs-mandate:${committee.id}:${committee.mandateEndsOn}:${threshold}`,
        })
      }

      const cadence = assessMeetingCadence(lastBy.get(committee.id) ?? null, now)
      if (cadence.overdue) {
        cadenceWarnings++
        managers.forEach((id) => notified.add(id))
        await createNotifications(managers, {
          type: "system_alert",
          title: `El comité no sesiona hace dos meses o más: ${committee.name}`,
          body: "El comité debe sesionar al menos una vez al mes. Convoca la sesión ordinaria pendiente.",
          entityType: "prevention_committee",
          entityId: committee.id,
          entityHref: href,
          // Por mes: reavisa cada mes que siga sin sesionar, no todos los días.
          dedupeKey: `cphs-cadence:${committee.id}:${today.slice(0, 7)}`,
        })
      }
    } catch (error) {
      errors++
      logger.error("[prevention-cphs-reminders] entidad omitida por error", error)
    }
  }

  for (const row of activities) {
    try {
      if (activityDeadline(row.activity, row.programYear) >= today) continue
      const committee = committeeById.get(row.committeeId)
      if (!committee) continue
      const managers = managersByWorksite.get(committee.worksiteId) ?? []
      if (managers.length === 0) continue

      overdueActivities++
      managers.forEach((id) => notified.add(id))
      await createNotifications(managers, {
        type: "system_alert",
        title: `Actividad del programa atrasada: ${row.activity.title}`,
        body: `La actividad venció el ${activityDeadline(row.activity, row.programYear)} y sigue planificada. Ciérrala con su evidencia o cancélala con motivo.`,
        entityType: "prevention_committee_program_activity",
        entityId: row.activity.id,
        entityHref: `/prevencion/cphs/${committee.id}/programa?programa=${row.activity.programId}`,
        dedupeKey: `cphs-activity:${row.activity.id}:${today.slice(0, 7)}`,
      })
    } catch (error) {
      errors++
      logger.error("[prevention-cphs-reminders] entidad omitida por error", error)
    }
  }

  for (const election of pendingElections) {
    try {
      const committee = committeeById.get(election.committeeId)
      if (!committee) continue
      const managers = managersByWorksite.get(committee.worksiteId) ?? []
      if (managers.length === 0) continue
      const assessment = assessDtRegistration({ dueOn: election.dtRegistrationDueOn, registeredOn: null, today })
      if (assessment.status === "sin_plazo") {
        // Sin fecha válida no hay umbral que cruzar: se omite esta elección, no la corrida.
        logger.warn(`[prevention-cphs-reminders] elección ${election.id} con plazo DT ilegible («${election.dtRegistrationDueOn}»): sin aviso.`)
        continue
      }
      const threshold = assessment.status === "vencido"
        ? "vencido"
        : DT_REGISTRATION_WARNING_BUSINESS_DAYS.filter((days) => (assessment.businessDaysLeft ?? Infinity) <= days).at(-1)
      if (threshold === undefined) continue

      dtRegistrationWarnings++
      managers.forEach((id) => notified.add(id))
      await createNotifications(managers, {
        type: "system_alert",
        title: assessment.status === "vencido"
          ? `Acta del comité sin registrar en la DT, plazo vencido: ${committee.name}`
          : `Registra el acta del comité en la DT antes del ${election.dtRegistrationDueOn}: ${committee.name}`,
        body: "El acta de elección se registra en la web de la Dirección del Trabajo dentro de 15 días hábiles desde la elección (art. 36 DS 44).",
        entityType: "prevention_committee",
        entityId: committee.id,
        entityHref: `/prevencion/cphs/${committee.id}`,
        dedupeKey: threshold === "vencido"
          ? `cphs-dt-registration:${election.id}:vencido:${today.slice(0, 7)}`
          : `cphs-dt-registration:${election.id}:${threshold}`,
      })
    } catch (error) {
      errors++
      logger.error("[prevention-cphs-reminders] entidad omitida por error", error)
    }
  }

  // PV-10: lo que la cola de «Mis pendientes» ya muestra (`operational-work-queue-cphs.ts`) recuerda también por aviso a los 3 y
  // a los 7 días. A quien convoca el comité (`cphs_manage`: local primero), con la misma `dedupeKey` por umbral.
  const [pendingMinutes, pendingSuggestions] = await Promise.all([
    db.select({
      id: preventionCommitteeMeetings.id,
      code: preventionCommitteeMeetings.code,
      committeeId: preventionCommitteeMeetings.committeeId,
      // El día de Chile de la sesión, calculado en la base: el texto de un instante cambia con la zona del proceso.
      scheduledOn: sql<string>`to_char(${preventionCommitteeMeetings.scheduledFor} at time zone 'America/Santiago', 'YYYY-MM-DD')`,
    })
      .from(preventionCommitteeMeetings)
      .where(and(
        inArray(preventionCommitteeMeetings.committeeId, committeeIds),
        eq(preventionCommitteeMeetings.status, "scheduled"),
        sql`${preventionCommitteeMeetings.scheduledFor} <= now()`,
      )),
    db.select({
      id: preventionCommitteeMeetingSuggestions.id,
      committeeId: preventionCommitteeMeetingSuggestions.committeeId,
      reason: preventionCommitteeMeetingSuggestions.reason,
      createdOn: sql<string>`to_char(${preventionCommitteeMeetingSuggestions.createdAt} at time zone 'America/Santiago', 'YYYY-MM-DD')`,
    })
      .from(preventionCommitteeMeetingSuggestions)
      .where(and(
        inArray(preventionCommitteeMeetingSuggestions.committeeId, committeeIds),
        isNull(preventionCommitteeMeetingSuggestions.resolvedMeetingId),
        isNull(preventionCommitteeMeetingSuggestions.dismissedAt),
      )),
  ])
  const ownersByWorksite = new Map<string, Promise<string[]>>()
  const ownersOf = (worksiteId: string) => {
    let owners = ownersByWorksite.get(worksiteId)
    if (!owners) { owners = resolveWorksiteOwners("cphs_manage", worksiteId); ownersByWorksite.set(worksiteId, owners) }
    return owners
  }

  for (const row of pendingMinutes) {
    try {
      const committee = committeeById.get(row.committeeId)
      if (!committee) continue
      const daysPending = daysBetween(row.scheduledOn, today)
      const threshold = selectPendingReminderThreshold(daysPending)
      if (threshold === null) continue
      const recipients = await ownersOf(committee.worksiteId)
      if (recipients.length === 0) continue

      minutesReminders++
      recipients.forEach((id) => notified.add(id))
      await createNotifications(recipients, {
        type: "system_alert",
        title: `Falta cerrar el acta de la sesión ${row.code} del ${formatDate(row.scheduledOn)}`,
        body: `La sesión se convocó para esa fecha y su acta sigue sin cerrarse (${daysPending} días). Ciérrala con la asistencia y los acuerdos, o cancela la convocatoria si no se realizó (art. 39 DS 44).`,
        entityType: "prevention_committee_meeting",
        entityId: row.id,
        entityHref: `/prevencion/cphs/${committee.id}#sesiones`,
        dedupeKey: `cphs-minutes-due:${row.id}:${threshold}`,
      })
    } catch (error) {
      errors++
      logger.error("[prevention-cphs-reminders] entidad omitida por error", error)
    }
  }

  for (const row of pendingSuggestions) {
    try {
      const committee = committeeById.get(row.committeeId)
      if (!committee) continue
      const daysPending = daysBetween(row.createdOn, today)
      const threshold = selectPendingReminderThreshold(daysPending)
      if (threshold === null) continue
      const recipients = await ownersOf(committee.worksiteId)
      if (recipients.length === 0) continue

      suggestionReminders++
      recipients.forEach((id) => notified.add(id))
      await createNotifications(recipients, {
        type: "system_alert",
        title: `Reunión extraordinaria sin decidir: ${EXTRAORDINARY_MEETING_REASON_LABEL[row.reason as ExtraordinaryMeetingReason] ?? row.reason}`,
        body: `Hace ${daysPending} días que el comité debe citarla o descartarla con motivo (art. 39 DS 44).`,
        entityType: "prevention_committee",
        entityId: committee.id,
        entityHref: `/prevencion/cphs/${committee.id}#reuniones-pendientes`,
        dedupeKey: `cphs-suggestion-due:${row.id}:${threshold}`,
      })
    } catch (error) {
      errors++
      logger.error("[prevention-cphs-reminders] entidad omitida por error", error)
    }
  }

  return {
    expiredCommittees: expired,
    mandateWarnings,
    cadenceWarnings,
    overdueActivities,
    dtRegistrationWarnings,
    minutesReminders,
    suggestionReminders,
    notifiedUsers: notified.size,
    preventiveOrganization,
    errors
  }
}
