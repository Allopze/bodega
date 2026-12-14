import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import {
  preventionCapaActions,
  preventionCommitteeAgreements,
  preventionCommitteeAttendance,
  preventionCommitteeCommissionMembers,
  preventionCommitteeCommissions,
  preventionCommitteeElections,
  preventionCommitteeMeetingSuggestions,
  preventionCommitteeMeetings,
  preventionCommitteeMembers,
  preventionCommitteeProgramActivities,
  preventionCommitteePrograms,
  preventionCommittees,
  preventionCourseAttendees,
  preventionCourseSessions,
  preventionIncidents,
  preventionManagementReviews,
  preventionSignatures,
  users,
  workers,
  worksites,
} from "@/db/schema"
import { nextCodeTx } from "@/lib/code-sequences"
import { logger } from "@/lib/logger"
import { nanoid } from "@/lib/id"
import {
  CPHS_NOT_FOUND,
  cphsScopeCondition,
  nowIso,
  recordGovernanceHistory,
  requireCphsAccess,
  scopeAllows,
  type CphsAccess,
  type CphsClient,
} from "@/lib/services/prevention-cphs-access"
import {
  assessCommitteeParity,
  assessMeetingCadence,
  assessQuorum,
  isMandateExpired,
  REPRESENTATION_LABELS,
} from "@/lib/prevention/cphs"
import { createCapaActionWithClient } from "@/lib/services/prevention-capa"
import { completeProgramActivityWithClient } from "@/lib/services/prevention-cphs-program"
import { getUserIdsWithPermission } from "@/lib/services/notification-targeting"
import { onCphsCommitteeConstituted, onManagementReviewClosed } from "@/lib/services/pdtp-adapters/pdtp-accreditation-connectors"
import { onPreventiveOrganizationSatisfied } from "@/lib/services/pdtp-adapters/preventive-organization-connector"
import { recordPdtpFulfillmentRevocation } from "@/lib/services/pdtp/fulfillment"
import { addDaysToPlainDate, codeYear, formatDate, todayInChile } from "@/lib/utils"
import {
  assessDtRegistration,
  dtRegistrationDueOn,
  maxMandateEndsOn,
  validateElectionResults,
} from "@/lib/prevention/cphs-election"
import {
  CPHS_SIGNED_MINUTES_PATH,
  ELECTION_CONVENING_DAYS,
  ELECTION_MODALITIES,
  formatNegligenceAgreement,
  incidentIdFromTriggerRef,
  meetingRequiresSignedMinutes,
  NEGLIGENCE_DECISIONS,
} from "@/lib/prevention/cphs"
import { signatureCaptureSchema } from "@/lib/prevention/signatures"
import { civilDate, isCivilDate } from "@/lib/validation/dates"
import { noticeMeetingConvened } from "@/lib/services/prevention-cphs-meeting-notices"
import { recordPostAccidentMeetingFromCommittee, type PostAccidentOutcome } from "@/lib/services/prevention-incident-post-accident-meeting"
import { claimPreventionEvidenceUpload } from "@/lib/services/prevention-evidence-upload"
import { captureSignature } from "@/lib/services/prevention-signatures"
import {
  dismissMeetingSuggestion as dismissSuggestionRow,
  EXTRAORDINARY_MEETING_REASONS,
  insertManualDelivery,
  COMMITTEE_DELIVERY_KINDS,
  listCommitteeDeliveries,
  listPendingMeetingSuggestions,
  resolveMeetingSuggestion,
} from "@/lib/services/prevention-cphs-deliveries"

const NOT_FOUND = CPHS_NOT_FOUND
const requireAccess = requireCphsAccess
const scopeCondition = cphsScopeCondition
const history = recordGovernanceHistory

export type { CphsAccess }

/* ── Comité ───────────────────────────────────────────────────────────────── */

const committeeSchema = z.object({
  worksiteId: z.string().min(1),
  name: z.string().trim().min(3).max(200),
  constitutedOn: civilDate("Indica la fecha de constitución del comité."),
  mandateEndsOn: civilDate("Indica la fecha en que termina el mandato."),
  meetingDayOfMonth: z.number().int().min(1).max(28).nullable().optional(),
}).superRefine((value, ctx) => {
  // Con una fecha vacía o inexistente ya salió el aviso del propio campo: comparar o sumar años sobre ella lanzaba «Fecha inválida».
  if (!isCivilDate(value.constitutedOn) || !isCivilDate(value.mandateEndsOn)) return
  if (value.mandateEndsOn <= value.constitutedOn) {
    ctx.addIssue({ code: "custom", path: ["mandateEndsOn"], message: "El término del mandato debe ser posterior a la constitución." })
  } else if (value.mandateEndsOn > maxMandateEndsOn(value.constitutedOn)) {
    ctx.addIssue({ code: "custom", path: ["mandateEndsOn"], message: `El mandato dura 2 años: el término no puede pasar del ${maxMandateEndsOn(value.constitutedOn)}.` })
  }
})

export async function constituteCommittee(input: unknown, access: CphsAccess) {
  const data = committeeSchema.parse(input)
  requireAccess(access, "prevention:cphs:manage", data.worksiteId)

  const [created] = await db.insert(preventionCommittees).values({
    id: `cphs-${nanoid()}`,
    worksiteId: data.worksiteId,
    name: data.name,
    constitutedOn: data.constitutedOn,
    mandateEndsOn: data.mandateEndsOn,
    meetingDayOfMonth: data.meetingDayOfMonth ?? null,
    createdByUserId: access.userId,
  }).returning()
  if (!created) throw new Error("No se pudo constituir el comité.")
  await history(db, { entityType: "committee", entityId: created.id, worksiteId: data.worksiteId, changeType: "constituted", reason: `Comité constituido con mandato hasta ${data.mandateEndsOn}`, afterState: created, actorUserId: access.userId })

  // Acredita la N°11 del PDTP en esta faena. Fuera de la transacción y sin
  // propagar el error: el comité ya existe y la acreditación puede reintentarse.
  await onCphsCommitteeConstituted({
    actorUserId: access.userId,
    committeeId: created.id,
    worksiteId: data.worksiteId,
    constitutedOn: data.constitutedOn,
  })
  // Y cierra la obligación abierta por la brecha de organización preventiva, si
  // la había: la acreditación directa de arriba deja la ejecución en la
  // planilla, pero el indicador de plazo de la N°11 sólo mira obligaciones.
  await onPreventiveOrganizationSatisfied({
    worksiteId: data.worksiteId,
    kind: "committee",
    entityId: created.id,
    occurredAt: data.constitutedOn,
    userId: access.userId,
  })
  return created
}

const memberSchema = z.object({
  committeeId: z.string().min(1),
  workerId: z.string().min(1),
  representation: z.enum(["company", "workers"]),
  seat: z.enum(["titular", "suplente"]),
  role: z.enum(["presidente", "secretario", "integrante"]).nullable().optional(),
  electedOn: civilDate("La fecha de elección no es válida.").nullable().optional(),
  hasFuero: z.boolean().default(false),
})

export async function addCommitteeMember(input: unknown, access: CphsAccess) {
  const data = memberSchema.parse(input)
  return db.transaction(async (tx) => {
    const [committee] = await tx.select().from(preventionCommittees)
      .where(eq(preventionCommittees.id, data.committeeId)).limit(1)
    if (!committee) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", committee.worksiteId)
    if (committee.status !== "active") throw new Error("Un comité disuelto o vencido no admite integrantes nuevos.")

    const [worker] = await tx.select().from(workers).where(eq(workers.id, data.workerId)).limit(1)
    if (!worker || !worker.isActive) throw new Error("La persona no existe o está inactiva.")
    if (worker.worksiteId !== committee.worksiteId) {
      throw new Error("El comité representa a un centro de trabajo: no admite integrantes de otra faena.")
    }

    const [created] = await tx.insert(preventionCommitteeMembers).values({
      id: `cphsm-${nanoid()}`,
      committeeId: data.committeeId,
      workerId: data.workerId,
      representation: data.representation,
      seat: data.seat,
      role: data.role ?? "integrante",
      electedOn: data.electedOn ?? null,
      hasFuero: data.hasFuero,
    }).returning()
    if (!created) throw new Error("No se pudo incorporar al integrante.")
    await history(tx, { entityType: "member", entityId: created.id, worksiteId: committee.worksiteId, changeType: "added", reason: `${data.representation} · ${data.seat}`, afterState: created, actorUserId: access.userId })
    return created
  })
}

const dissolveSchema = z.object({
  committeeId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().min(10).max(1000),
})

/**
 * Disolver es distinto de dejar vencer: el mandato vencido se detecta por fecha
 * (`expireLapsedCommittees`), la disolución es un acto con motivo escrito.
 */
export async function dissolveCommittee(input: unknown, access: CphsAccess) {
  const data = dissolveSchema.parse(input)
  let revocation: Parameters<typeof recordPdtpFulfillmentRevocation>[0] | null = null

  const updated = await db.transaction(async (tx) => {
    const [committee] = await tx.select().from(preventionCommittees)
      .where(eq(preventionCommittees.id, data.committeeId)).limit(1)
    if (!committee) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", committee.worksiteId)
    if (committee.status !== "active") throw new Error("El comité ya no está vigente.")
    if (committee.version !== data.expectedVersion) {
      throw new Error("El comité cambió mientras lo editabas. Recarga y reintenta.")
    }

    const [updated] = await tx.update(preventionCommittees).set({
      status: "dissolved",
      dissolvedReason: data.reason,
      dissolvedAt: nowIso(),
      version: committee.version + 1,
      updatedAt: nowIso(),
    }).where(and(
      eq(preventionCommittees.id, data.committeeId),
      eq(preventionCommittees.version, data.expectedVersion),
    )).returning()
    if (!updated) throw new Error("El comité cambió mientras lo editabas. Recarga y reintenta.")

    await history(tx, { entityType: "committee", entityId: updated.id, worksiteId: committee.worksiteId, changeType: "dissolved", reason: data.reason, beforeState: committee, afterState: updated, actorUserId: access.userId })

    // Revertir la N°11: el comité que `onCphsCommitteeConstituted` acreditó al
    // crearse ya no existe. Se dispara DESPUÉS del commit (patrón
    // `cancelTrainingSession`), sin propagar el error.
    revocation = {
      sourceType: "cphs",
      sourceId: updated.id,
      worksiteId: committee.worksiteId,
      revokedBy: access.userId,
      reason: data.reason,
    }
    return updated
  })

  if (revocation) await recordPdtpFulfillmentRevocation(revocation)

  return updated
}

const dtRegistrationSchema = z.object({
  committeeId: z.string().min(1),
  dtRegisteredOn: civilDate("Indica la fecha en que se registró el acta en la Dirección del Trabajo."),
  dtRegistrationReference: z.string().trim().min(3).max(200),
})

/**
 * Registro del acta de constitución ante la Dirección del Trabajo. El acta y el
 * comprobante como archivos se adjuntan por Documentación SST; acá queda el
 * dato verificable (fecha y folio) que la certificación del comité exige.
 */
export async function recordCommitteeDtRegistration(input: unknown, access: CphsAccess) {
  const data = dtRegistrationSchema.parse(input)

  return db.transaction(async (tx) => {
    const [committee] = await tx.select().from(preventionCommittees)
      .where(eq(preventionCommittees.id, data.committeeId)).limit(1)
    if (!committee) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", committee.worksiteId)
    if (data.dtRegisteredOn < committee.constitutedOn) {
      throw new Error("El registro ante la Dirección del Trabajo no puede ser anterior a la constitución del comité.")
    }

    // El plazo de 15 días hábiles corre desde la elección (art. 36 DS 44): si
    // hay una elección sin registrar, este registro la cierra. Antes de ella no
    // puede ser.
    const [pendingElection] = await tx.select().from(preventionCommitteeElections)
      .where(and(
        eq(preventionCommitteeElections.committeeId, data.committeeId),
        isNull(preventionCommitteeElections.dtRegisteredOn),
      ))
      .orderBy(desc(preventionCommitteeElections.heldOn)).limit(1)
    if (pendingElection && data.dtRegisteredOn < pendingElection.heldOn) {
      throw new Error("El registro ante la Dirección del Trabajo no puede ser anterior a la elección.")
    }
    if (data.dtRegisteredOn > todayInChile()) {
      throw new Error("El registro ante la Dirección del Trabajo no puede tener fecha futura.")
    }

    const [updated] = await tx.update(preventionCommittees).set({
      dtRegisteredOn: data.dtRegisteredOn,
      dtRegistrationReference: data.dtRegistrationReference,
      updatedAt: nowIso(),
    }).where(eq(preventionCommittees.id, data.committeeId)).returning()
    if (!updated) throw new Error(NOT_FOUND)
    if (pendingElection) {
      await tx.update(preventionCommitteeElections).set({
        dtRegisteredOn: data.dtRegisteredOn,
        dtReference: data.dtRegistrationReference,
        updatedAt: nowIso(),
      }).where(eq(preventionCommitteeElections.id, pendingElection.id))
    }

    await history(tx, { entityType: "committee", entityId: updated.id, worksiteId: committee.worksiteId, changeType: "dt_registered", reason: `Registrado ante la DT el ${data.dtRegisteredOn} (${data.dtRegistrationReference})`, beforeState: committee, afterState: updated, actorUserId: access.userId })
    return updated
  })
}

const electionSchema = z.object({
  committeeId: z.string().min(1),
  heldOn: civilDate("Indica la fecha de la elección."),
  /** CTL-06: convocatoria (15 días de anticipación), modalidad y designación patronal. */
  convenedOn: civilDate("La fecha de convocatoria no es válida.").nullable().optional(),
  modality: z.enum(ELECTION_MODALITIES).nullable().optional(),
  employerDesignation: z.array(z.object({
    name: z.string().trim().min(3).max(200),
    seat: z.enum(["titular", "suplente"]),
    userId: z.string().min(1).nullable().optional(),
  })).max(12).nullable().optional(),
  /** Acta de la elección: archivo subido al dominio `cphs`. Obligatoria. */
  minutesPath: z.string().regex(/^storage\/cphs-evidence\/[A-Za-z0-9_-]+\.[a-z0-9]+$/, "Sube el acta de la elección."),
  eligibleVoters: z.number().int().min(1, "Indica cuántas personas estaban habilitadas para votar."),
  votesCast: z.number().int().min(0),
  results: z.array(z.object({
    workerId: z.string().min(1),
    votes: z.number().int().min(0),
    seat: z.enum(["titular", "suplente"]),
  })).min(1, "Registra al menos una persona electa."),
})

/**
 * Registra la elección de los representantes de las personas trabajadoras
 * (arts. 26-27 DS 44) y calcula el plazo para inscribir el acta en la web de la
 * DT: 15 días hábiles desde la elección (art. 36 DS 44). El acta es obligatoria.
 */
export async function recordCommitteeElection(input: unknown, access: CphsAccess) {
  const data = electionSchema.parse(input)
  const problem = validateElectionResults({
    eligibleVoters: data.eligibleVoters,
    votesCast: data.votesCast,
    results: data.results.map((row) => ({ ...row, name: "" })),
  })
  if (problem) throw new Error(problem)
  if (data.heldOn > todayInChile()) throw new Error("La elección no puede tener fecha futura.")
  if (data.convenedOn) {
    if (data.convenedOn > data.heldOn) throw new Error("La convocatoria no puede ser posterior a la elección.")
    if (data.convenedOn > addDaysToPlainDate(data.heldOn, -ELECTION_CONVENING_DAYS)) {
      throw new Error(`La convocatoria debe hacerse con ${ELECTION_CONVENING_DAYS} días de anticipación a la elección (arts. 26-27 DS 44).`)
    }
  }

  return db.transaction(async (tx) => {
    const [committee] = await tx.select().from(preventionCommittees)
      .where(eq(preventionCommittees.id, data.committeeId)).limit(1)
    if (!committee) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", committee.worksiteId)
    if (committee.status !== "active") throw new Error("Un comité disuelto o vencido no registra elecciones.")

    const workerIds = data.results.map((row) => row.workerId)
    const workerRows = await tx.select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName, worksiteId: workers.worksiteId })
      .from(workers).where(inArray(workers.id, workerIds))
    const byId = new Map(workerRows.map((row) => [row.id, row]))
    for (const row of data.results) {
      const worker = byId.get(row.workerId)
      if (!worker) throw new Error("Una de las personas electas no existe.")
      if (worker.worksiteId !== committee.worksiteId) throw new Error("Las personas electas deben pertenecer a la faena del comité.")
    }

    await claimPreventionEvidenceUpload(tx, { path: data.minutesPath, domain: "cphs", worksiteId: committee.worksiteId, userId: access.userId })

    const [created] = await tx.insert(preventionCommitteeElections).values({
      id: `cphse-${nanoid()}`,
      committeeId: committee.id,
      heldOn: data.heldOn,
      convenedOn: data.convenedOn ?? null,
      modality: data.modality ?? null,
      employerDesignation: data.employerDesignation?.length
        ? data.employerDesignation.map((row) => ({ name: row.name, seat: row.seat, userId: row.userId ?? null }))
        : null,
      minutesPath: data.minutesPath,
      eligibleVoters: data.eligibleVoters,
      votesCast: data.votesCast,
      results: data.results.map((row) => {
        const worker = byId.get(row.workerId)!
        return { workerId: row.workerId, name: `${worker.lastName}, ${worker.firstName}`, votes: row.votes, seat: row.seat }
      }),
      dtRegistrationDueOn: dtRegistrationDueOn(data.heldOn),
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo registrar la elección.")
    await history(tx, { entityType: "committee", entityId: committee.id, worksiteId: committee.worksiteId, changeType: "election_recorded", reason: `Elección del ${data.heldOn}; acta a registrar en la DT antes del ${created.dtRegistrationDueOn}`, afterState: created, actorUserId: access.userId })
    return created
  })
}

/** Elecciones del comité, la más reciente primero, con el estado de su registro en la DT. */
export async function listCommitteeElections(committeeId: string, access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  const [committee] = await db.select({ worksiteId: preventionCommittees.worksiteId })
    .from(preventionCommittees).where(eq(preventionCommittees.id, committeeId)).limit(1)
  if (!committee || !scopeAllows(access.scope, committee.worksiteId)) return []
  const rows = await db.select().from(preventionCommitteeElections)
    .where(eq(preventionCommitteeElections.committeeId, committeeId))
    .orderBy(desc(preventionCommitteeElections.heldOn), desc(preventionCommitteeElections.createdAt))
  const today = todayInChile()
  return rows.map((row) => ({
    ...row,
    dtAssessment: assessDtRegistration({ dueOn: row.dtRegistrationDueOn, registeredOn: row.dtRegisteredOn, today }),
  }))
}

const orientationSchema = z.object({
  memberId: z.string().min(1),
  courseOn: civilDate("Indica la fecha del curso."),
  /** Certificado o constancia del curso: obligatorio. Sin archivo no se marca cumplido. */
  evidencePath: z.string().regex(/^storage\/cphs-evidence\/[A-Za-z0-9_-]+\.[a-z0-9]+$/, "Sube el certificado del curso."),
})

/** Curso de orientación del integrante (art. 32 DS 44): fecha y archivo, ambos obligatorios. */
export async function recordMemberOrientationCourse(input: unknown, access: CphsAccess) {
  const data = orientationSchema.parse(input)
  if (data.courseOn > todayInChile()) throw new Error("El curso no puede tener fecha futura.")
  return db.transaction(async (tx) => {
    const context = await loadMemberContext(tx, data.memberId)
    requireAccess(access, "prevention:cphs:manage", context.worksiteId)
    if (context.member.status !== "active") throw new Error("El integrante ya no está activo.")
    await claimPreventionEvidenceUpload(tx, { path: data.evidencePath, domain: "cphs", worksiteId: context.worksiteId, userId: access.userId })
    const [updated] = await tx.update(preventionCommitteeMembers).set({
      orientationCourseOn: data.courseOn,
      orientationCoursePath: data.evidencePath,
      updatedAt: nowIso(),
    }).where(eq(preventionCommitteeMembers.id, data.memberId)).returning()
    if (!updated) throw new Error(NOT_FOUND)
    await history(tx, { entityType: "member", entityId: updated.id, worksiteId: context.worksiteId, changeType: "orientation_course", reason: `Curso de orientación del ${data.courseOn}`, beforeState: context.member, afterState: updated, actorUserId: access.userId })
    return updated
  })
}

/**
 * Sesiones de orientación del CPHS (Tanda 1) en las que consta cada integrante:
 * sirven de respaldo sin duplicar el archivo. Devuelve `workerId` → sesión.
 */
export async function listOrientationSessionsByWorker(workerIds: string[]) {
  if (workerIds.length === 0) return new Map<string, { sessionId: string; title: string; endsOn: string }>()
  const rows = await db.select({
    workerId: preventionCourseAttendees.workerId,
    sessionId: preventionCourseSessions.id,
    title: preventionCourseSessions.title,
    // Una sesión cerrada sin fecha de término cuenta desde su inicio.
    endsOn: sql<string>`coalesce(${preventionCourseSessions.endsOn}, ${preventionCourseSessions.startsOn})`,
  })
    .from(preventionCourseAttendees)
    .innerJoin(preventionCourseSessions, eq(preventionCourseSessions.id, preventionCourseAttendees.sessionId))
    .where(and(
      inArray(preventionCourseAttendees.workerId, workerIds),
      eq(preventionCourseSessions.kind, "orientacion_cphs"),
      eq(preventionCourseSessions.status, "cerrada"),
      eq(preventionCourseAttendees.attended, true),
    ))
    .orderBy(desc(sql`coalesce(${preventionCourseSessions.endsOn}, ${preventionCourseSessions.startsOn})`))
  const result = new Map<string, { sessionId: string; title: string; endsOn: string }>()
  for (const row of rows) if (!result.has(row.workerId)) result.set(row.workerId, { sessionId: row.sessionId, title: row.title, endsOn: row.endsOn })
  return result
}

const adoptOrientationSchema = z.object({ memberId: z.string().min(1), sessionId: z.string().min(1) })

/**
 * Toma una sesión de orientación de la Tanda 1 como respaldo del integrante: la
 * fecha es la de la sesión y el archivo es SU certificado (no se copia). Exige
 * sesión cerrada, de la misma faena, con certificado y con el integrante asistente.
 */
export async function adoptOrientationSessionForMember(input: unknown, access: CphsAccess) {
  const data = adoptOrientationSchema.parse(input)
  return db.transaction(async (tx) => {
    const context = await loadMemberContext(tx, data.memberId)
    requireAccess(access, "prevention:cphs:manage", context.worksiteId)
    if (context.member.status !== "active") throw new Error("El integrante ya no está activo.")
    const [row] = await tx.select({ session: preventionCourseSessions, attended: preventionCourseAttendees.attended })
      .from(preventionCourseSessions)
      .innerJoin(preventionCourseAttendees, and(
        eq(preventionCourseAttendees.sessionId, preventionCourseSessions.id),
        eq(preventionCourseAttendees.workerId, context.member.workerId),
      ))
      .where(eq(preventionCourseSessions.id, data.sessionId)).limit(1)
    if (!row || row.session.kind !== "orientacion_cphs" || row.session.status !== "cerrada" || row.session.worksiteId !== context.worksiteId || !row.attended) {
      throw new Error("Esa sesión no acredita la orientación de esta persona.")
    }
    if (!row.session.certificatePath) throw new Error("La sesión no tiene certificado adjunto: súbelo ahí o adjunta el del curso aquí.")
    const [updated] = await tx.update(preventionCommitteeMembers).set({
      orientationCourseOn: row.session.endsOn ?? row.session.startsOn,
      orientationCoursePath: row.session.certificatePath,
      updatedAt: nowIso(),
    }).where(eq(preventionCommitteeMembers.id, data.memberId)).returning()
    if (!updated) throw new Error(NOT_FOUND)
    await history(tx, { entityType: "member", entityId: updated.id, worksiteId: context.worksiteId, changeType: "orientation_course", reason: `Orientación tomada de la sesión ${row.session.title}`, beforeState: context.member, afterState: updated, actorUserId: access.userId })
    return updated
  })
}

const parityNoteSchema = z.object({
  committeeId: z.string().min(1),
  note: z.string().trim().min(10, "Explica la justificación en al menos 10 caracteres.").max(1000),
})

/**
 * Justificación de la paridad de género (art. 29 DS 44): deja constancia de por
 * qué los titulares no incluyen ambos sexos, con fecha y quien la registró. Sin
 * ella la certificación queda «Verificar».
 */
export async function recordCommitteeParityNote(input: unknown, access: CphsAccess) {
  const data = parityNoteSchema.parse(input)
  return db.transaction(async (tx) => {
    const [committee] = await tx.select().from(preventionCommittees)
      .where(eq(preventionCommittees.id, data.committeeId)).limit(1)
    if (!committee) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", committee.worksiteId)
    const [updated] = await tx.update(preventionCommittees).set({
      parityNote: data.note,
      parityNotedAt: nowIso(),
      parityNotedByUserId: access.userId,
      updatedAt: nowIso(),
    }).where(eq(preventionCommittees.id, data.committeeId)).returning()
    if (!updated) throw new Error(NOT_FOUND)
    await history(tx, { entityType: "committee", entityId: updated.id, worksiteId: committee.worksiteId, changeType: "parity_noted", reason: data.note, beforeState: committee, afterState: updated, actorUserId: access.userId })
    return updated
  })
}

const memberExitSchema = z.object({
  memberId: z.string().min(1),
  reason: z.string().trim().min(10).max(1000),
})

/** La renuncia deja el asiento vacante; la paridad pasa a reportarse incumplida. */
export async function resignCommitteeMember(input: unknown, access: CphsAccess) {
  const data = memberExitSchema.parse(input)

  return db.transaction(async (tx) => {
    const context = await loadMemberContext(tx, data.memberId)
    requireAccess(access, "prevention:cphs:manage", context.worksiteId)
    if (context.member.status !== "active") throw new Error("El integrante ya no está activo.")

    // El estado va en el WHERE, no sólo en la guarda de arriba: sin esto,
    // `replaceCommitteeMember` podía ganar la carrera y dejar al integrante en
    // `replaced` con `replacedByMemberId` apuntando al reemplazante, mientras
    // la renuncia quedaba registrada en el historial como si hubiera ocurrido.
    const [updated] = await tx.update(preventionCommitteeMembers).set({
      status: "resigned",
      updatedAt: nowIso(),
    }).where(and(
      eq(preventionCommitteeMembers.id, data.memberId),
      eq(preventionCommitteeMembers.status, "active"),
    )).returning()
    if (!updated) throw new Error("El integrante cambió mientras registrabas la renuncia. Recarga y vuelve a intentarlo.")

    await history(tx, { entityType: "member", entityId: updated.id, worksiteId: context.worksiteId, changeType: "resigned", reason: data.reason, beforeState: context.member, afterState: updated, actorUserId: access.userId })
    return updated
  })
}

const replaceMemberSchema = z.object({
  memberId: z.string().min(1),
  workerId: z.string().min(1),
  reason: z.string().trim().min(10).max(1000),
  electedOn: civilDate("La fecha de elección no es válida.").nullable().optional(),
})

/**
 * El reemplazo hereda representación, asiento y cargo: es la misma silla con
 * otra persona. Cambiarlos a la vez rompería la paridad sin dejar constancia
 * del cambio, así que para eso se renuncia y se incorpora aparte.
 */
export async function replaceCommitteeMember(input: unknown, access: CphsAccess) {
  const data = replaceMemberSchema.parse(input)

  return db.transaction(async (tx) => {
    const context = await loadMemberContext(tx, data.memberId)
    requireAccess(access, "prevention:cphs:manage", context.worksiteId)
    if (context.member.status !== "active") throw new Error("El integrante ya no está activo.")
    if (context.committeeStatus !== "active") throw new Error("Un comité disuelto o vencido no admite reemplazos.")

    const [worker] = await tx.select().from(workers).where(eq(workers.id, data.workerId)).limit(1)
    if (!worker || !worker.isActive) throw new Error("La persona no existe o está inactiva.")
    if (worker.worksiteId !== context.worksiteId) {
      throw new Error("El comité representa a un centro de trabajo: no admite integrantes de otra faena.")
    }
    if (worker.id === context.member.workerId) {
      throw new Error("El reemplazante debe ser una persona distinta.")
    }

    // Primero se libera el asiento: el índice único de integrante activo es
    // parcial sobre (comité, persona), así que el orden importa si la persona
    // entrante ya hubiera pasado por el comité.
    const [replaced] = await tx.update(preventionCommitteeMembers).set({
      status: "replaced",
      updatedAt: nowIso(),
    }).where(and(
      eq(preventionCommitteeMembers.id, data.memberId),
      eq(preventionCommitteeMembers.status, "active"),
      isNull(preventionCommitteeMembers.replacedByMemberId),
    )).returning()
    if (!replaced) throw new Error("El integrante ya no está activo o fue actualizado concurrentemente.")

    const [created] = await tx.insert(preventionCommitteeMembers).values({
      id: `cphsm-${nanoid()}`,
      committeeId: context.member.committeeId,
      workerId: data.workerId,
      representation: context.member.representation,
      seat: context.member.seat,
      role: context.member.role,
      electedOn: data.electedOn ?? null,
      hasFuero: false,
    }).returning()
    if (!created) throw new Error("No se pudo incorporar al reemplazante.")

    await tx.update(preventionCommitteeMembers)
      .set({ replacedByMemberId: created.id })
      .where(eq(preventionCommitteeMembers.id, data.memberId))

    await history(tx, { entityType: "member", entityId: replaced.id, worksiteId: context.worksiteId, changeType: "replaced", reason: data.reason, beforeState: context.member, afterState: created, actorUserId: access.userId })
    return created
  })
}

const cancelMeetingSchema = z.object({
  meetingId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().min(10).max(1000),
})

/** Una convocatoria que no se realizó se cancela con motivo; no se borra. */
export async function cancelCommitteeMeeting(input: unknown, access: CphsAccess) {
  const data = cancelMeetingSchema.parse(input)

  return db.transaction(async (tx) => {
    const [row] = await tx.select({ meeting: preventionCommitteeMeetings, worksiteId: preventionCommittees.worksiteId })
      .from(preventionCommitteeMeetings)
      .innerJoin(preventionCommittees, eq(preventionCommittees.id, preventionCommitteeMeetings.committeeId))
      .where(eq(preventionCommitteeMeetings.id, data.meetingId)).limit(1)
    if (!row) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", row.worksiteId)
    if (row.meeting.status === "closed") throw new Error("Un acta cerrada no se puede cancelar.")
    if (row.meeting.status === "cancelled") throw new Error("La sesión ya está cancelada.")
    if (row.meeting.version !== data.expectedVersion) {
      throw new Error("La sesión cambió mientras la editabas. Recarga y reintenta.")
    }

    const [updated] = await tx.update(preventionCommitteeMeetings).set({
      status: "cancelled",
      cancellationReason: data.reason,
      version: row.meeting.version + 1,
      updatedAt: nowIso(),
    }).where(and(
      eq(preventionCommitteeMeetings.id, data.meetingId),
      eq(preventionCommitteeMeetings.version, data.expectedVersion),
    )).returning()
    if (!updated) throw new Error("La sesión cambió mientras la editabas. Recarga y reintenta.")

    await history(tx, { entityType: "meeting", entityId: updated.id, worksiteId: row.worksiteId, changeType: "cancelled", reason: data.reason, beforeState: row.meeting, afterState: updated, actorUserId: access.userId })
    return updated
  })
}

/* ── Prácticas de madurez (Plata y Oro) ───────────────────────────────────── */

const meetingRefSchema = z.object({ meetingId: z.string().min(1) })

async function loadMeetingContext(client: CphsClient, meetingId: string) {
  const [row] = await client.select({
    meeting: preventionCommitteeMeetings,
    committeeId: preventionCommittees.id,
    worksiteId: preventionCommittees.worksiteId,
  })
    .from(preventionCommitteeMeetings)
    .innerJoin(preventionCommittees, eq(preventionCommittees.id, preventionCommitteeMeetings.committeeId))
    .where(eq(preventionCommitteeMeetings.id, meetingId)).limit(1)
  if (!row) throw new Error(NOT_FOUND)
  return row
}

/** Tabla previa (nivel Plata): deja constancia de que la tabla se envió antes. */
export async function markAgendaSent(input: unknown, access: CphsAccess) {
  const data = meetingRefSchema.parse(input)
  return db.transaction(async (tx) => {
    const context = await loadMeetingContext(tx, data.meetingId)
    requireAccess(access, "prevention:cphs:manage", context.worksiteId)
    if (context.meeting.status !== "scheduled") {
      throw new Error("La tabla se envía antes de la sesión: esta ya no está convocada.")
    }
    if (context.meeting.agendaSentAt) throw new Error("La tabla ya fue enviada.")

    // `agendaSentAt IS NULL` en el WHERE: dos envíos concurrentes pisaban el
    // timestamp del primero, que es la evidencia de convocatoria en plazo.
    const [updated] = await tx.update(preventionCommitteeMeetings)
      .set({ agendaSentAt: nowIso(), updatedAt: nowIso() })
      .where(and(
        eq(preventionCommitteeMeetings.id, data.meetingId),
        isNull(preventionCommitteeMeetings.agendaSentAt),
      )).returning()
    if (!updated) throw new Error("La tabla ya fue enviada.")
    await history(tx, { entityType: "meeting", entityId: updated.id, worksiteId: context.worksiteId, changeType: "agenda_sent", reason: "Tabla enviada a los integrantes antes de la sesión", actorUserId: access.userId })
    return updated
  })
}

const minutesSentSchema = z.object({
  meetingId: z.string().min(1),
  /** Acuse de quien recibe en la gerencia: en pantalla, en papel o «no pudo firmar». */
  receiverSignature: signatureCaptureSchema.nullable().optional(),
})

/**
 * «Entregada a la gerencia»: los acuerdos se comunican por escrito al empleador
 * (FUF 36 [LEY]). Suma el acuse de quien recibe como firma `committee_minutes`
 * (rol `receptor`), en pantalla o en papel.
 */
export async function markMinutesSentToManagement(input: unknown, access: CphsAccess) {
  const data = minutesSentSchema.parse(input)
  return db.transaction(async (tx) => {
    const context = await loadMeetingContext(tx, data.meetingId)
    requireAccess(access, "prevention:cphs:manage", context.worksiteId)
    if (context.meeting.status !== "closed") {
      throw new Error("Sólo se entrega a la gerencia un acta cerrada.")
    }
    if (context.meeting.sentToManagementAt) throw new Error("El acta ya fue entregada a la gerencia.")

    const [updated] = await tx.update(preventionCommitteeMeetings)
      .set({ sentToManagementAt: nowIso(), updatedAt: nowIso() })
      .where(and(eq(preventionCommitteeMeetings.id, data.meetingId), isNull(preventionCommitteeMeetings.sentToManagementAt))).returning()
    if (!updated) throw new Error("El acta ya fue entregada a la gerencia.")
    if (data.receiverSignature) {
      await captureSignature(tx, {
        subjectType: "committee_minutes",
        subjectId: data.meetingId,
        role: "receptor",
        signature: data.receiverSignature,
        worksiteId: context.worksiteId,
        capturedByUserId: access.userId,
      })
    }
    await history(tx, { entityType: "meeting", entityId: updated.id, worksiteId: context.worksiteId, changeType: "sent_to_management", reason: data.receiverSignature ? "Acta entregada a la gerencia con acuse de recibo" : "Acta entregada a la gerencia", actorUserId: access.userId })
    return updated
  })
}

const guestSchema = z.object({
  meetingId: z.string().min(1),
  workerId: z.string().min(1).nullable().optional(),
  guestName: z.string().trim().min(3).max(200).nullable().optional(),
}).superRefine((value, ctx) => {
  if (!value.workerId && !value.guestName) {
    ctx.addIssue({ code: "custom", path: ["guestName"], message: "Indica al trabajador invitado o su nombre." })
  }
})

/**
 * Invitar cada mes a una persona trabajadora que no integra el comité es
 * práctica de nivel Plata. El invitado no cuenta para el quórum: éste se calcula
 * sobre integrantes, no sobre asistentes.
 */
export async function addMeetingGuest(input: unknown, access: CphsAccess) {
  const data = guestSchema.parse(input)
  return db.transaction(async (tx) => {
    const context = await loadMeetingContext(tx, data.meetingId)
    requireAccess(access, "prevention:cphs:manage", context.worksiteId)
    if (context.meeting.status === "closed") throw new Error("La sesión está cerrada y no admite cambios.")
    if (context.meeting.status === "cancelled") throw new Error("La sesión está cancelada y no admite cambios.")

    if (data.workerId) {
      const [worker] = await tx.select().from(workers).where(eq(workers.id, data.workerId)).limit(1)
      if (!worker || !worker.isActive) throw new Error("La persona invitada no existe o está inactiva.")
      if (worker.worksiteId !== context.worksiteId) throw new Error("El invitado debe pertenecer a la faena del comité.")
      const [member] = await tx.select({ id: preventionCommitteeMembers.id })
        .from(preventionCommitteeMembers)
        .where(and(
          eq(preventionCommitteeMembers.committeeId, context.committeeId),
          eq(preventionCommitteeMembers.workerId, data.workerId),
          eq(preventionCommitteeMembers.status, "active"),
        )).limit(1)
      if (member) throw new Error("La persona ya integra el comité: se registra como integrante, no como invitada.")
    }

    const [created] = await tx.insert(preventionCommitteeAttendance).values({
      id: `cphsa-${nanoid()}`,
      meetingId: data.meetingId,
      memberId: null,
      guestWorkerId: data.workerId ?? null,
      guestName: data.workerId ? null : data.guestName!,
      attended: true,
    }).returning()
    if (!created) throw new Error("No se pudo registrar al invitado.")
    return created
  })
}

const commissionSchema = z.object({
  committeeId: z.string().min(1),
  name: z.string().trim().min(3).max(200),
  purpose: z.string().trim().min(10).max(2000),
})

/** Comisiones de trabajo del comité (nivel Plata). */
export async function createCommission(input: unknown, access: CphsAccess) {
  const data = commissionSchema.parse(input)
  return db.transaction(async (tx) => {
    const [committee] = await tx.select().from(preventionCommittees)
      .where(eq(preventionCommittees.id, data.committeeId)).limit(1)
    if (!committee) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", committee.worksiteId)
    if (committee.status !== "active") throw new Error("Un comité disuelto o vencido no admite comisiones nuevas.")

    const [created] = await tx.insert(preventionCommitteeCommissions).values({
      id: `cphscom-${nanoid()}`,
      committeeId: data.committeeId,
      name: data.name,
      purpose: data.purpose,
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo crear la comisión. ¿Ya existe una con ese nombre?")
    await history(tx, { entityType: "commission", entityId: created.id, worksiteId: committee.worksiteId, changeType: "created", reason: data.purpose, afterState: created, actorUserId: access.userId })
    return created
  })
}

const commissionMemberSchema = z.object({
  commissionId: z.string().min(1),
  memberId: z.string().min(1),
})

export async function assignCommissionMember(input: unknown, access: CphsAccess) {
  const data = commissionMemberSchema.parse(input)
  return db.transaction(async (tx) => {
    const [row] = await tx.select({
      commission: preventionCommitteeCommissions,
      worksiteId: preventionCommittees.worksiteId,
      committeeId: preventionCommittees.id,
    })
      .from(preventionCommitteeCommissions)
      .innerJoin(preventionCommittees, eq(preventionCommittees.id, preventionCommitteeCommissions.committeeId))
      .where(eq(preventionCommitteeCommissions.id, data.commissionId)).limit(1)
    if (!row) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", row.worksiteId)

    const [member] = await tx.select({ id: preventionCommitteeMembers.id })
      .from(preventionCommitteeMembers)
      .where(and(
        eq(preventionCommitteeMembers.id, data.memberId),
        eq(preventionCommitteeMembers.committeeId, row.committeeId),
        eq(preventionCommitteeMembers.status, "active"),
      )).limit(1)
    if (!member) throw new Error("La comisión sólo admite integrantes activos de su propio comité.")

    const [created] = await tx.insert(preventionCommitteeCommissionMembers).values({
      id: `cphscm-${nanoid()}`,
      commissionId: data.commissionId,
      memberId: data.memberId,
    }).onConflictDoNothing().returning()
    return created ?? null
  })
}

export async function listCommissions(committeeId: string, access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  const [committee] = await db.select({ worksiteId: preventionCommittees.worksiteId })
    .from(preventionCommittees).where(eq(preventionCommittees.id, committeeId)).limit(1)
  if (!committee) return []
  requireAccess(access, "prevention:cphs:view", committee.worksiteId)

  return db.select({
    commission: preventionCommitteeCommissions,
    memberCount: sql<number>`count(${preventionCommitteeCommissionMembers.id})::int`,
  })
    .from(preventionCommitteeCommissions)
    .leftJoin(preventionCommitteeCommissionMembers, eq(preventionCommitteeCommissionMembers.commissionId, preventionCommitteeCommissions.id))
    .where(and(
      eq(preventionCommitteeCommissions.committeeId, committeeId),
      eq(preventionCommitteeCommissions.isActive, true),
    ))
    .groupBy(preventionCommitteeCommissions.id)
}

async function loadMemberContext(client: CphsClient, memberId: string) {
  const [row] = await client.select({
    member: preventionCommitteeMembers,
    worksiteId: preventionCommittees.worksiteId,
    committeeStatus: preventionCommittees.status,
  })
    .from(preventionCommitteeMembers)
    .innerJoin(preventionCommittees, eq(preventionCommittees.id, preventionCommitteeMembers.committeeId))
    .where(eq(preventionCommitteeMembers.id, memberId)).limit(1)
  if (!row) throw new Error(NOT_FOUND)
  return row
}

/** Estado de validez del comité: paridad, cargos, mandato, cadencia e integrantes. */
export async function getCommitteeStatus(committeeId: string, access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  const [row] = await db.select({ committee: preventionCommittees, worksiteName: worksites.name })
    .from(preventionCommittees)
    .innerJoin(worksites, eq(preventionCommittees.worksiteId, worksites.id))
    .where(eq(preventionCommittees.id, committeeId)).limit(1)
  if (!row || !scopeAllows(access.scope, row.committee.worksiteId)) return null

  const [notedBy] = row.committee.parityNotedByUserId
    ? await db.select({ name: users.name }).from(users).where(eq(users.id, row.committee.parityNotedByUserId)).limit(1)
    : []
  const [memberRows, lastClosed] = await Promise.all([
    db.select({
      member: preventionCommitteeMembers,
      workerFirstName: workers.firstName,
      workerLastName: workers.lastName,
      workerSex: workers.sex,
    })
      .from(preventionCommitteeMembers)
      .innerJoin(workers, eq(preventionCommitteeMembers.workerId, workers.id))
      .where(eq(preventionCommitteeMembers.committeeId, committeeId))
      .orderBy(asc(workers.lastName)),
    db.select({ heldAt: preventionCommitteeMeetings.heldAt })
      .from(preventionCommitteeMeetings)
      .where(and(
        eq(preventionCommitteeMeetings.committeeId, committeeId),
        eq(preventionCommitteeMeetings.status, "closed"),
      ))
      .orderBy(desc(preventionCommitteeMeetings.heldAt)).limit(1),
  ])

  const members = memberRows.map((item) => ({ ...item.member, workerName: `${item.workerLastName}, ${item.workerFirstName}`, workerSex: item.workerSex }))

  return {
    committee: row.committee,
    worksiteName: row.worksiteName,
    members,
    parity: assessCommitteeParity(members.map((member) => ({
      id: member.id,
      representation: member.representation,
      seat: member.seat,
      role: member.role,
      status: member.status,
      sex: member.workerSex,
    })), { parityNote: row.committee.parityNote }),
    parityNote: row.committee.parityNote
      ? { note: row.committee.parityNote, notedAt: row.committee.parityNotedAt, notedByName: notedBy?.name ?? null }
      : null,
    mandateExpired: isMandateExpired(row.committee.mandateEndsOn, todayInChile()),
    cadence: assessMeetingCadence(lastClosed[0]?.heldAt ?? null, nowIso()),
    memberCount: members.filter((member) => member.status === "active").length,
  }
}

/* ── Sesiones ─────────────────────────────────────────────────────────────── */

/** Lo que identifica el tipo de sesión; lo comparten convocar y registrar una ya realizada. */
const meetingKindShape = {
  meetingType: z.enum(["ordinary", "extraordinary"]).default("ordinary"),
  /** Motivo de la reunión extraordinaria (art. 39 DS 44): obligatorio si es extraordinaria. */
  extraordinaryReason: z.enum(EXTRAORDINARY_MEETING_REASONS).nullable().optional(),
  /** Hecho que la gatilló, p. ej. `incident:<id>`. Opcional. */
  triggerRef: z.string().trim().min(1).max(200).nullable().optional(),
  /** Sugerencia pendiente que esta reunión resuelve. */
  suggestionId: z.string().min(1).nullable().optional(),
}

function refineMeetingKind(
  value: { meetingType: "ordinary" | "extraordinary"; extraordinaryReason?: string | null; triggerRef?: string | null; suggestionId?: string | null },
  ctx: z.RefinementCtx,
) {
  if (value.meetingType === "extraordinary" && !value.extraordinaryReason) {
    ctx.addIssue({ code: "custom", path: ["extraordinaryReason"], message: "Indica el motivo de la reunión extraordinaria." })
  }
  if (value.meetingType === "ordinary" && (value.extraordinaryReason || value.triggerRef || value.suggestionId)) {
    ctx.addIssue({ code: "custom", path: ["meetingType"], message: "El motivo y el gatillo sólo aplican a una reunión extraordinaria." })
  }
}

const meetingSchema = z.object({
  committeeId: z.string().min(1),
  scheduledFor: z.iso.datetime({ offset: true }),
  agenda: z.string().trim().min(10).max(5000),
  ...meetingKindShape,
}).superRefine(refineMeetingKind)

export type MeetingInput = z.infer<typeof meetingSchema>

/**
 * Convoca la sesión dentro de la transacción del llamador (CPHS-5 la comparte con el cierre del acta). NO avisa a nadie: el
 * aviso sale después del commit, desde `scheduleCommitteeMeeting`. Quien registra una sesión que ya ocurrió (`recordHeldCommitteeMeeting`)
 * llama esta función y no el aviso: no se convoca a una sesión pasada.
 */
export async function scheduleCommitteeMeetingTx(tx: CphsClient, data: MeetingInput, access: CphsAccess) {
  const [committee] = await tx.select().from(preventionCommittees)
    .where(eq(preventionCommittees.id, data.committeeId)).limit(1)
  if (!committee) throw new Error(NOT_FOUND)
  requireAccess(access, "prevention:cphs:manage", committee.worksiteId)
  if (committee.status !== "active") throw new Error("Un comité disuelto o vencido no puede convocar sesiones.")

  // Una sugerencia ya resuelta o descartada se rechaza ANTES de reservar el folio: el folio es una SEQUENCE nativa y un rechazo
  // posterior dejaría un hueco en la serie. `resolveMeetingSuggestion` sigue siendo la que decide, de forma atómica.
  if (data.suggestionId) {
    const [open] = await tx.select({ id: preventionCommitteeMeetingSuggestions.id }).from(preventionCommitteeMeetingSuggestions).where(and(
      eq(preventionCommitteeMeetingSuggestions.id, data.suggestionId),
      eq(preventionCommitteeMeetingSuggestions.committeeId, data.committeeId),
      isNull(preventionCommitteeMeetingSuggestions.resolvedMeetingId),
      isNull(preventionCommitteeMeetingSuggestions.dismissedAt),
    )).limit(1)
    if (!open) throw new Error("Esa sugerencia ya fue resuelta o descartada.")
  }

  const id = `cphsmt-${nanoid()}`
  // Serie correlativa por año (CPHS-2026-0001), reservada en esta transacción.
  const code = await nextCodeTx(tx, "CPHS", codeYear())
  const [created] = await tx.insert(preventionCommitteeMeetings).values({
    id,
    code,
    committeeId: data.committeeId,
    meetingType: data.meetingType,
    scheduledFor: data.scheduledFor,
    agenda: data.agenda,
    extraordinaryReason: data.extraordinaryReason ?? null,
    triggerRef: data.triggerRef ?? null,
    createdByUserId: access.userId,
  }).returning()
  if (!created) throw new Error("No se pudo convocar la sesión.")

  // Si la reunión nace de una sugerencia (accidente grave o fatal, riesgo
  // grave e inminente), la deja resuelta con el id de esta reunión.
  if (data.suggestionId) {
    const resolved = await resolveMeetingSuggestion(tx, { suggestionId: data.suggestionId, committeeId: data.committeeId, meetingId: id })
    if (!resolved) throw new Error("Esa sugerencia ya fue resuelta o descartada.")
  }

  // Se convoca a todos los integrantes activos; la asistencia se marca al cerrar.
  const members = await tx.select({ id: preventionCommitteeMembers.id })
    .from(preventionCommitteeMembers)
    .where(and(
      eq(preventionCommitteeMembers.committeeId, data.committeeId),
      eq(preventionCommitteeMembers.status, "active"),
    ))
  if (members.length > 0) {
    await tx.insert(preventionCommitteeAttendance).values(members.map((member) => ({
      id: `cphsa-${nanoid()}`,
      meetingId: id,
      memberId: member.id,
    })))
  }

  await history(tx, { entityType: "meeting", entityId: id, worksiteId: committee.worksiteId, changeType: "scheduled", reason: data.agenda.slice(0, 200), afterState: created, actorUserId: access.userId })
  return { created, committee }
}

/**
 * Convoca la sesión y, ya confirmada, avisa a los integrantes con cuenta y `cphs:view` (PV-9b, D9). Devuelve la sesión
 * junto con `notified` y `withoutAccount`: a cuántos se avisó y a quiénes hay que avisarles por fuera.
 */
export async function scheduleCommitteeMeeting(input: unknown, access: CphsAccess) {
  const data = meetingSchema.parse(input)
  const { created, committee } = await db.transaction((tx) => scheduleCommitteeMeetingTx(tx, data, access))
  const convening = await noticeMeetingConvened({ ...created, worksiteId: committee.worksiteId }, access.userId)
  return { ...created, ...convening }
}

/** Lo que se registra al cerrar un acta; también lo pide «Registrar sesión realizada» (CPHS-5). */
const minutesShape = {
  heldAt: z.iso.datetime({ offset: true }),
  minutes: z.string().trim().min(20).max(20_000),
  attendedMemberIds: z.array(z.string().min(1)).default([]),
  excuses: z.array(z.object({ memberId: z.string().min(1), reason: z.string().trim().min(5).max(1000) })).default([]),
  agreements: z.array(z.object({
    description: z.string().trim().min(5).max(3000),
    actionDescription: z.string().trim().min(3).max(3000),
    responsibleUserId: z.string().min(1).nullable().optional(),
    priority: z.enum(["low", "medium", "high", "critical"]).default("medium"),
    targetDate: civilDate("Indica el plazo del acuerdo (una fecha)."),
  })).default([]),
  /**
   * Pronunciamientos sobre negligencia inexcusable (art. 47 DS 44; FUF 38): el
   * comité decide si la hubo. Quedan como acuerdo tipificado del acta, sin CAPA:
   * es una decisión, no una acción.
   */
  /** CTL-09: acta firmada (dominio `cphs`). Obligatoria en reuniones creadas desde el corte. */
  minutesPath: z.string().regex(CPHS_SIGNED_MINUTES_PATH, "Sube el acta firmada.").nullable().optional(),
  negligenceRulings: z.array(z.object({
    /** CTL-11: incidente sobre el que se pronuncia el comité. */
    incidentId: z.string().min(1).nullable().optional(),
    subject: z.string().trim().min(3).max(300),
    decision: z.enum(NEGLIGENCE_DECISIONS),
    note: z.string().trim().max(2000).nullable().optional(),
  })).default([]),
  /**
   * IR-10 (F53): «Registrar también como reunión post accidente». Sólo vale si la sesión nace de un incidente
   * (`triggerRef`); el incidente sale de la sesión, nunca del cliente.
   */
  postAccidentMeeting: z.object({
    reintegrationDate: civilDate("Indica la fecha de reintegro de la persona."),
    causesReviewed: z.string().trim().min(3, "Completa la revisión de causas y medidas con la persona.").max(620),
    newMeasures: z.string().trim().min(3, "Completa las nuevas medidas acordadas.").max(620),
    reinstruction: z.string().trim().min(3, "Completa la reinstrucción de la persona.").max(620),
  }).nullable().optional(),
}

function refineHeldAtNotFuture(value: { heldAt: string }, ctx: z.RefinementCtx) {
  // Una sesión no se realiza en el futuro. Sin esta cota, un acta fechada en
  // 2030 dejaba la cadencia "al día" para siempre: `assessMeetingCadence` mide
  // contra la última sesión cerrada y nunca vuelve a reclamar.
  if (new Date(value.heldAt).getTime() > Date.now()) {
    ctx.addIssue({ code: "custom", path: ["heldAt"], message: "La sesión no puede realizarse en el futuro." })
  }
}

const closeMeetingSchema = z.object({
  meetingId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  ...minutesShape,
}).superRefine(refineHeldAtNotFuture)

type CloseMeetingInput = z.infer<typeof closeMeetingSchema>

/** Lo que las reglas del acta necesitan del cuerpo del acta (el de cerrar una sesión y el de registrar una ya realizada). */
type MinutesRulesInput = Pick<CloseMeetingInput, "heldAt" | "attendedMemberIds" | "excuses" | "minutesPath">

/**
 * Las reglas del acta que sólo LEEN: fecha posterior a la constitución, asistencia de integrantes de este comité, quórum
 * (DS 54 art. 17) y acta firmada (CTL-09). Las comparten el cierre de una sesión convocada y «Registrar sesión realizada»,
 * que las corre ANTES de reservar el folio de la sesión (ver `recordHeldCommitteeMeeting`).
 */
async function assessMinutesRules(tx: CphsClient, committee: typeof preventionCommittees.$inferSelect, data: MinutesRulesInput, meetingCreatedAt: string) {
  // La cota inferior necesita el comité, así que va acá y no en el esquema.
  if (todayInChile(data.heldAt) < committee.constitutedOn) {
    throw new Error("La sesión no puede ser anterior a la constitución del comité.")
  }

  const members = await tx.select().from(preventionCommitteeMembers)
    .where(eq(preventionCommitteeMembers.committeeId, committee.id))

  // La asistencia es nominativa: un id ajeno al comité no es una omisión, es
  // un acta que nombra a quien no integra el órgano.
  const committeeMemberIds = new Set(members.map((member) => member.id))
  const reportedMemberIds = [...data.attendedMemberIds, ...data.excuses.map((excuse) => excuse.memberId)]
  const foreignMemberId = reportedMemberIds.find((memberId) => !committeeMemberIds.has(memberId))
  if (foreignMemberId) {
    throw new Error("La asistencia sólo admite integrantes de este comité.")
  }

  const quorum = assessQuorum({
    members: members.map((member) => ({
      id: member.id,
      representation: member.representation,
      seat: member.seat,
      role: member.role,
      status: member.status,
    })),
    attendedMemberIds: data.attendedMemberIds,
  })
  if (!quorum.reached) {
    // Nombrar la representación ausente: "3 de 3 presentes pero sin quórum"
    // es incomprensible sin decir qué falta.
    const missing = quorum.missingRepresentations
      .map((representation) => (REPRESENTATION_LABELS[representation] ?? representation).toLowerCase())
      .join(" ni ")
    throw new Error(missing
      ? `La sesión no alcanzó quórum: no hubo ${missing} presente. El comité es paritario y sesiona con ambas representaciones. No puede cerrarse como sesión válida.`
      : `La sesión no alcanzó quórum: ${quorum.effective} de ${quorum.required} requeridos. No puede cerrarse como sesión válida.`)
  }

  const needsSignedMinutes = meetingRequiresSignedMinutes(meetingCreatedAt)
  if (needsSignedMinutes && !data.minutesPath) {
    throw new Error("Falta el acta firmada. Sube el escaneo del acta (o la impresa y firmada) para cerrar la sesión.")
  }

  return { members, reportedMemberIds, quorum }
}

/**
 * CTL-11: el incidente de un pronunciamiento viene del propio pronunciamiento o, si falta, del gatillo de la reunión
 * (`incident:<id>`). Un id inexistente se rechaza.
 */
async function resolveRulingIncidentId(tx: CphsClient, ruling: { incidentId?: string | null }, triggerRef: string | null | undefined) {
  const incidentId = ruling.incidentId ?? incidentIdFromTriggerRef(triggerRef)
  if (incidentId) {
    const [incident] = await tx.select({ id: preventionIncidents.id }).from(preventionIncidents)
      .where(eq(preventionIncidents.id, incidentId)).limit(1)
    if (!incident) throw new Error("El incidente del pronunciamiento no existe.")
  }
  return incidentId
}

/** Mismo rechazo que la derivación a CAPA (`assertActiveResponsible`), pero ANTES de reservar folios. */
async function assertAgreementResponsiblesActive(tx: CphsClient, agreements: ReadonlyArray<{ responsibleUserId?: string | null }>) {
  const ids = [...new Set(agreements.flatMap((agreement) => agreement.responsibleUserId ? [agreement.responsibleUserId] : []))]
  if (ids.length === 0) return
  const active = await tx.select({ id: users.id }).from(users).where(and(inArray(users.id, ids), eq(users.isActive, true)))
  if (active.length !== ids.length) throw new Error("El responsable no existe o está inactivo.")
}

/**
 * Cierra el acta dentro de la transacción del llamador (CPHS-5 la comparte con «Registrar sesión realizada»). Exige quórum
 * real —al menos un integrante presente de cada representación, titular o el suplente que lo reemplaza (DS 54 art. 17, ver
 * `assessQuorum`); la mayoría de titulares se calcula y se informa, pero no condiciona el quórum—: sin él la sesión no produce
 * acuerdos válidos, así que el cierre se rechaza en vez de registrar una reunión que el DS 44 no reconocería. Cada acuerdo se
 * deriva a CAPA común.
 */
export async function closeCommitteeMeetingTx(tx: CphsClient, data: CloseMeetingInput, access: CphsAccess) {
  const [row] = await tx.select({ meeting: preventionCommitteeMeetings, committee: preventionCommittees })
    .from(preventionCommitteeMeetings)
    .innerJoin(preventionCommittees, eq(preventionCommitteeMeetings.committeeId, preventionCommittees.id))
    .where(eq(preventionCommitteeMeetings.id, data.meetingId)).limit(1)
  if (!row) throw new Error(NOT_FOUND)
  requireAccess(access, "prevention:cphs:manage", row.committee.worksiteId)
  if (row.meeting.version !== data.expectedVersion) throw new Error("La sesión cambió mientras la editabas. Recarga y reintenta.")
  if (row.meeting.status === "closed") throw new Error("El acta de esta sesión ya fue cerrada.")
  if (row.meeting.status === "cancelled") throw new Error("Una sesión cancelada no puede cerrarse.")
  const { members, reportedMemberIds, quorum } = await assessMinutesRules(tx, row.committee, data, row.meeting.createdAt)

  // La asistencia se materializa al convocar, así que el padrón pudo cambiar
  // después: quien se incorporó luego no tiene fila y quien fue reemplazado
  // conserva la suya. Se reconcilia contra el padrón vigente antes de
  // escribir, para que el acta nombre a quienes integran hoy el comité.
  // Quien ya no integra pero sí fue reportado (asistió o se excusó antes de
  // salir) conserva su fila: reconciliar no borra hechos registrados.
  const rosterMemberIds = new Set([
    ...members.filter((member) => member.status === "active").map((member) => member.id),
    ...reportedMemberIds,
  ])
  const attendanceRows = await tx.select({
    id: preventionCommitteeAttendance.id,
    memberId: preventionCommitteeAttendance.memberId,
    attended: preventionCommitteeAttendance.attended,
    excuseReason: preventionCommitteeAttendance.excuseReason,
  })
    .from(preventionCommitteeAttendance)
    .where(eq(preventionCommitteeAttendance.meetingId, row.meeting.id))

  const staleRowIds = attendanceRows
    .filter((attendance) => attendance.memberId !== null
      && !rosterMemberIds.has(attendance.memberId)
      && !attendance.attended
      && attendance.excuseReason === null)
    .map((attendance) => attendance.id)
  if (staleRowIds.length > 0) {
    await tx.delete(preventionCommitteeAttendance)
      .where(inArray(preventionCommitteeAttendance.id, staleRowIds))
  }

  const convenedMemberIds = new Set(attendanceRows.flatMap((attendance) => attendance.memberId ? [attendance.memberId] : []))
  const missingRows = [...rosterMemberIds].filter((memberId) => !convenedMemberIds.has(memberId))
  if (missingRows.length > 0) {
    await tx.insert(preventionCommitteeAttendance).values(missingRows.map((memberId) => ({
      id: `cphsa-${nanoid()}`,
      meetingId: row.meeting.id,
      memberId,
    })))
  }

  if (data.minutesPath) {
    await claimPreventionEvidenceUpload(tx, { path: data.minutesPath, domain: "cphs", worksiteId: row.committee.worksiteId, userId: access.userId })
  }

  const now = nowIso()
  if (data.attendedMemberIds.length > 0) {
    await tx.update(preventionCommitteeAttendance).set({ attended: true })
      .where(and(
        eq(preventionCommitteeAttendance.meetingId, row.meeting.id),
        inArray(preventionCommitteeAttendance.memberId, data.attendedMemberIds),
      ))
  }
  for (const excuse of data.excuses) {
    await tx.update(preventionCommitteeAttendance).set({ excuseReason: excuse.reason })
      .where(and(
        eq(preventionCommitteeAttendance.meetingId, row.meeting.id),
        eq(preventionCommitteeAttendance.memberId, excuse.memberId),
      ))
  }

  for (const agreement of data.agreements) {
    const capa = await createCapaActionWithClient(tx, {
      sourceType: "cphs",
      sourceId: row.meeting.id,
      worksiteId: row.committee.worksiteId,
      finding: agreement.description,
      actionDescription: agreement.actionDescription,
      responsibleUserId: agreement.responsibleUserId ?? null,
      priority: agreement.priority,
      targetDate: agreement.targetDate,
      evidenceRequired: true,
    }, access.userId)
    // Sin columna `status`: el estado del acuerdo ES el de su CAPA. Ver la
    // decisión "CAPA motor único" — un espejo acá se desincroniza y miente.
    await tx.insert(preventionCommitteeAgreements).values({
      id: `cphsag-${nanoid()}`,
      meetingId: row.meeting.id,
      description: agreement.description,
      capaActionId: capa.id,
    })
  }

  for (const ruling of data.negligenceRulings) {
    const incidentId = await resolveRulingIncidentId(tx, ruling, row.meeting.triggerRef)
    await tx.insert(preventionCommitteeAgreements).values({
      id: `cphsag-${nanoid()}`,
      meetingId: row.meeting.id,
      description: formatNegligenceAgreement(ruling),
      capaActionId: null,
      incidentId,
    })
  }

  const [updated] = await tx.update(preventionCommitteeMeetings).set({
    status: "closed",
    heldAt: data.heldAt,
    minutes: data.minutes,
    minutesPath: data.minutesPath ?? row.meeting.minutesPath,
    quorumReached: true,
    closedByUserId: access.userId,
    closedAt: now,
    version: row.meeting.version + 1,
    updatedAt: now,
  }).where(and(
    eq(preventionCommitteeMeetings.id, row.meeting.id),
    eq(preventionCommitteeMeetings.version, data.expectedVersion),
  )).returning()
  if (!updated) throw new Error("La sesión cambió mientras la editabas. Recarga y reintenta.")
  await history(tx, { entityType: "meeting", entityId: row.meeting.id, worksiteId: row.committee.worksiteId, changeType: "closed", reason: `Acta cerrada con ${data.agreements.length + data.negligenceRulings.length} acuerdo(s)`, beforeState: row.meeting, afterState: updated, actorUserId: access.userId })

  // Sin acreditación PDTP: la reunión mensual del comité (antes N°13) salió
  // del programa al del propio CPHS (D5 del diseño 2026-08-12).

  // Sí conecta con el programa LOCAL del comité (Task 10, distinto de lo de
  // arriba): si el mes de esta sesión todavía tiene su fila de sesión
  // ordinaria mandatoria (`isMandatorySession`) en estado `planned`, esta
  // acta la completa. Si ya no queda ninguna `planned` para el mes —se
  // completó a mano, el programa de ese año no existe o no está vigente—
  // no hay nada que hacer: no falla ni duplica.
  const heldOn = todayInChile(data.heldAt)
  const heldYear = Number(heldOn.slice(0, 4))
  const heldMonth = Number(heldOn.slice(5, 7))
  const [sessionActivity] = await tx.select({ activity: preventionCommitteeProgramActivities })
    .from(preventionCommitteeProgramActivities)
    .innerJoin(preventionCommitteePrograms, eq(preventionCommitteePrograms.id, preventionCommitteeProgramActivities.programId))
    .where(and(
      eq(preventionCommitteePrograms.committeeId, row.committee.id),
      eq(preventionCommitteePrograms.year, heldYear),
      eq(preventionCommitteePrograms.status, "active"),
      eq(preventionCommitteeProgramActivities.plannedMonth, heldMonth),
      eq(preventionCommitteeProgramActivities.isMandatorySession, true),
      eq(preventionCommitteeProgramActivities.status, "planned"),
    )).limit(1)
  if (sessionActivity) {
    await completeProgramActivityWithClient(tx, {
      activityId: sessionActivity.activity.id,
      expectedVersion: sessionActivity.activity.version,
      completionNote: `Sesión ${updated.code} cerrada el ${heldOn}.`,
      evidenceReference: `Acta ${updated.code}`,
      reviewedInMeetingId: updated.id,
    }, access)
  }

  return { meeting: updated, agreementsCreated: data.agreements.length + data.negligenceRulings.length, quorum }
}

/**
 * IR-10: si el acta pidió registrar también la reunión post accidente, se hace DESPUÉS de cerrarla y por separado: que el
 * expediente del incidente esté cerrado o aún sin abrir no puede impedir un acta que ya cumplió su fin legal. El resultado
 * (`recorded` o el motivo) vuelve a la interfaz.
 */
async function postAccidentAfterClose(
  meeting: { id: string; code: string; committeeId: string; triggerRef: string | null },
  input: z.infer<typeof closeMeetingSchema>["postAccidentMeeting"],
  access: CphsAccess,
): Promise<PostAccidentOutcome | null> {
  if (!input) return null
  const incidentId = incidentIdFromTriggerRef(meeting.triggerRef)
  if (!incidentId) return { recorded: false, message: "La sesión no nace de un incidente: no hay una reunión post accidente que registrar." }
  try {
    return await recordPostAccidentMeetingFromCommittee({ incidentId, meeting, input, access })
  } catch (error) {
    logger.error("[prevention-cphs] el acta cerró pero no se pudo registrar la reunión post accidente", error)
    return { recorded: false, message: "No se pudo registrar la reunión post accidente." }
  }
}

/** Cierra el acta de una sesión convocada. */
export async function closeCommitteeMeeting(input: unknown, access: CphsAccess) {
  const data = closeMeetingSchema.parse(input)
  const result = await db.transaction((tx) => closeCommitteeMeetingTx(tx, data, access))
  return { ...result, postAccident: await postAccidentAfterClose(result.meeting, data.postAccidentMeeting, access) }
}

const recordHeldMeetingSchema = z.object({
  committeeId: z.string().min(1),
  /** Opcional: la sesión ya ocurrió y el acta es lo que importa. Sin tabla se deja «Sesión … realizada el …». */
  agenda: z.string().trim().min(10, "La tabla debe tener al menos 10 caracteres, o déjala vacía.").max(5000).nullable().optional(),
  ...meetingKindShape,
  ...minutesShape,
}).superRefine((value, ctx) => {
  refineMeetingKind(value, ctx)
  refineHeldAtNotFuture(value, ctx)
})

/**
 * «Registrar sesión realizada» (CPHS-5, F50, D45): convocar y cerrar el acta en UNA transacción, para la sesión que ya
 * ocurrió. Sin esto quien registraba una reunión de ayer tenía que convocarla —avisando a los integrantes de algo que ya pasó—
 * y luego cerrarla en otro cuadro.
 *
 * NO convoca: usa `scheduleCommitteeMeetingTx`, que no avisa a nadie (el aviso lo despacha `scheduleCommitteeMeeting`
 * después del commit). La actividad mandatoria del programa de ese mes se completa dentro de la misma transacción
 * (`closeCommitteeMeetingTx` → `completeProgramActivityWithClient`).
 *
 * Folios: los de la sesión (CPHS-AAAA-NNNN) y los de cada CAPA salen de SEQUENCE nativas, que no se revierten. Por eso todo lo
 * que el cierre rechazaría de forma previsible se comprueba antes de reservarlos: quórum, asistentes y acta firmada
 * (`assessMinutesRules`), el duplicado, el archivo del acta, el incidente de cada pronunciamiento, el responsable de cada acuerdo
 * y la sugerencia que se resuelve. Lo imprevisto (un error de la base o una caída a mitad de la transacción) sí puede dejar un hueco.
 */
export async function recordHeldCommitteeMeeting(input: unknown, access: CphsAccess) {
  const data = recordHeldMeetingSchema.parse(input)
  const result = await db.transaction(async (tx) => {
    // Primer bloqueo de la transacción: serializa los registros de un mismo comité. Sin él, dos envíos concurrentes de la
    // misma sesión (la señal cayó y la persona reintenta mientras el primero aún corre) pasan los dos el chequeo de duplicado
    // —es un SELECT— y `nextval` no bloquea: quedaban dos sesiones cerradas iguales y sus CAPA duplicadas. Orden de bloqueos:
    // comité → archivo del acta (`claimPreventionEvidenceUpload`, FOR UPDATE) → filas del acta. El cierre de un acta ya
    // convocada nunca toma el bloqueo del comité, así que no hay orden inverso posible.
    const [committee] = await tx.select().from(preventionCommittees)
      .where(eq(preventionCommittees.id, data.committeeId)).for("update").limit(1)
    if (!committee) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", committee.worksiteId)
    if (committee.status !== "active") throw new Error("Un comité disuelto o vencido no puede registrar sesiones.")
    await assessMinutesRules(tx, committee, data, nowIso())

    // Un reintento tras una señal caída no registra la sesión dos veces: la misma sesión (comité, momento y acta idénticos) ya cerrada se rechaza.
    const [duplicate] = await tx.select({ code: preventionCommitteeMeetings.code }).from(preventionCommitteeMeetings).where(and(
      eq(preventionCommitteeMeetings.committeeId, data.committeeId),
      eq(preventionCommitteeMeetings.status, "closed"),
      eq(preventionCommitteeMeetings.heldAt, data.heldAt),
      eq(preventionCommitteeMeetings.minutes, data.minutes),
    )).limit(1)
    if (duplicate) throw new Error(`Esta sesión ya quedó registrada como ${duplicate.code}: no se registra dos veces.`)

    // Lo demás que rechazaría el cierre, comprobado ANTES de reservar folios (el de la sesión y el de cada CAPA son SEQUENCE
    // nativas y no se revierten): el archivo del acta (ajeno o de otra faena; reclamarlo aquí es idempotente para el cierre),
    // el incidente de cada pronunciamiento y el responsable de cada acuerdo.
    if (data.minutesPath) {
      await claimPreventionEvidenceUpload(tx, { path: data.minutesPath, domain: "cphs", worksiteId: committee.worksiteId, userId: access.userId })
    }
    for (const ruling of data.negligenceRulings) await resolveRulingIncidentId(tx, ruling, data.triggerRef)
    await assertAgreementResponsiblesActive(tx, data.agreements)

    const { created } = await scheduleCommitteeMeetingTx(tx, {
      committeeId: data.committeeId,
      meetingType: data.meetingType,
      // La sesión se «convoca» para el momento en que se realizó: no hay otra fecha que registrar.
      scheduledFor: data.heldAt,
      agenda: data.agenda?.trim() || `Sesión ${data.meetingType === "extraordinary" ? "extraordinaria" : "ordinaria"} realizada el ${formatDate(data.heldAt)}.`,
      extraordinaryReason: data.extraordinaryReason,
      triggerRef: data.triggerRef,
      suggestionId: data.suggestionId,
    }, access)
    return closeCommitteeMeetingTx(tx, {
      meetingId: created.id,
      expectedVersion: created.version,
      heldAt: data.heldAt,
      minutes: data.minutes,
      minutesPath: data.minutesPath,
      attendedMemberIds: data.attendedMemberIds,
      excuses: data.excuses,
      agreements: data.agreements,
      negligenceRulings: data.negligenceRulings,
    }, access)
  })
  return { ...result, postAccident: await postAccidentAfterClose(result.meeting, data.postAccidentMeeting, access) }
}

/* ── Revisión por la dirección ────────────────────────────────────────────── */

const managementReviewSchema = z.object({
  worksiteId: z.string().min(1).nullable().optional(),
  periodLabel: z.string().trim().min(4).max(60),
  heldAt: z.iso.datetime({ offset: true }),
  inputs: z.record(z.string(), z.unknown()),
})

export async function createManagementReview(input: unknown, access: CphsAccess) {
  const data = managementReviewSchema.parse(input)
  requireAccess(access, "prevention:governance:review", data.worksiteId ?? undefined)

  // Serie correlativa por año (RD-2026-0001): el folio se reserva y la revisión se
  // inserta en la misma transacción, junto con su entrada de bitácora.
  return db.transaction(async (tx) => {
    const code = await nextCodeTx(tx, "RD", codeYear())
    const [created] = await tx.insert(preventionManagementReviews).values({
      id: `mgmtrev-${nanoid()}`,
      code,
      worksiteId: data.worksiteId ?? null,
      periodLabel: data.periodLabel,
      heldAt: data.heldAt,
      inputs: data.inputs,
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo registrar la revisión por la dirección.")
    await history(tx, { entityType: "management_review", entityId: created.id, worksiteId: data.worksiteId ?? null, changeType: "created", reason: `Revisión ${data.periodLabel}`, afterState: created, actorUserId: access.userId })
    return created
  })
}

const closeReviewSchema = z.object({
  reviewId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  conclusions: z.string().trim().min(20).max(20_000),
  resourceDecisions: z.string().trim().max(10_000).nullable().optional(),
  commitments: z.array(z.object({
    description: z.string().trim().min(5).max(3000),
    actionDescription: z.string().trim().min(3).max(3000),
    responsibleUserId: z.string().min(1).nullable().optional(),
    worksiteId: z.string().min(1),
    priority: z.enum(["low", "medium", "high", "critical"]).default("medium"),
    targetDate: civilDate("Indica el plazo de la acción (una fecha)."),
  })).default([]),
})

/**
 * Cerrar la revisión exige conclusiones: el DS 44 art. 22 pide evaluar el
 * sistema, no sólo dejar constancia de que hubo reunión. Los compromisos con
 * plazo se derivan a CAPA para que tengan seguimiento real.
 */
export async function closeManagementReview(input: unknown, access: CphsAccess) {
  const data = closeReviewSchema.parse(input)
  requireAccess(access, "prevention:governance:review")

  let accreditation: Parameters<typeof onManagementReviewClosed>[0] | null = null
  const result = await db.transaction(async (tx) => {
    const [review] = await tx.select().from(preventionManagementReviews)
      .where(eq(preventionManagementReviews.id, data.reviewId)).limit(1)
    if (!review) throw new Error(NOT_FOUND)
    // La faena de la revisión sólo se conoce después de cargarla. Hoy el
    // permiso lo tienen roles globales, pero el alcance tiene que aplicarse
    // igual: si mañana se le da a un rol por faena, cerrar la revisión de otra
    // no puede quedar permitido por omisión.
    requireAccess(access, "prevention:governance:review", review.worksiteId ?? undefined)
    if (review.version !== data.expectedVersion) throw new Error("La revisión cambió mientras la editabas. Recarga y reintenta.")
    if (review.status === "closed") throw new Error("La revisión ya fue cerrada.")

    for (const commitment of data.commitments) {
      requireAccess(access, "prevention:governance:review", commitment.worksiteId)
      await createCapaActionWithClient(tx, {
        sourceType: "cphs",
        sourceId: review.id,
        worksiteId: commitment.worksiteId,
        finding: commitment.description,
        actionDescription: commitment.actionDescription,
        responsibleUserId: commitment.responsibleUserId ?? null,
        priority: commitment.priority,
        targetDate: commitment.targetDate,
        evidenceRequired: true,
      }, access.userId)
    }

    const now = nowIso()
    const [updated] = await tx.update(preventionManagementReviews).set({
      status: "closed",
      conclusions: data.conclusions,
      resourceDecisions: data.resourceDecisions ?? null,
      closedByUserId: access.userId,
      closedAt: now,
      version: review.version + 1,
      updatedAt: now,
    }).where(and(
      eq(preventionManagementReviews.id, review.id),
      eq(preventionManagementReviews.version, data.expectedVersion),
    )).returning()
    if (!updated) throw new Error("La revisión cambió mientras la editabas. Recarga y reintenta.")
    await history(tx, { entityType: "management_review", entityId: review.id, worksiteId: review.worksiteId, changeType: "closed", reason: `Cerrada con ${data.commitments.length} compromiso(s)`, beforeState: review, afterState: updated, actorUserId: access.userId })

    // Auto-acreditación PDTP (revisión por la dirección → actividad 14): se
    // dispara DESPUÉS del commit.
    if (review.worksiteId) {
      accreditation = {
        actorUserId: access.userId,
        reviewId: review.id,
        worksiteId: review.worksiteId,
        heldAt: review.heldAt,
      }
    }

    return { review: updated, commitmentsCreated: data.commitments.length }
  })

  if (accreditation) await onManagementReviewClosed(accreditation)

  return result
}

/**
 * Marca vencidos los comités cuyo mandato ya pasó.
 *
 * Deja traza como las otras tres transiciones del comité (constitución,
 * disolución, registro DT): un órgano que deja de ser válido sin una línea en
 * el historial es un cambio de estado que nadie puede explicar después. Sube
 * `version` porque la pantalla edita con concurrencia optimista y el comité
 * cambió de verdad.
 *
 * Idempotente: sólo toma filas `active`, así que una segunda corrida el mismo
 * día no encuentra nada que expirar ni duplica el historial.
 */
export async function expireLapsedCommittees() {
  const today = todayInChile()
  const updated = await db.transaction(async (tx) => {
    const updated = await tx.update(preventionCommittees)
      .set({ status: "expired", version: sql`${preventionCommittees.version} + 1`, updatedAt: nowIso() })
      .where(and(
        eq(preventionCommittees.status, "active"),
        sql`${preventionCommittees.mandateEndsOn} < ${today}`,
      ))
      .returning()

    for (const committee of updated) {
      await history(tx, {
        entityType: "committee",
        entityId: committee.id,
        worksiteId: committee.worksiteId,
        changeType: "expired",
        reason: `Mandato vencido el ${committee.mandateEndsOn}`,
        afterState: committee,
        actorUserId: null,
      })
    }
    return updated
  })

  // Revertir la N°11 de cada comité vencido, uno por uno y DESPUÉS del commit:
  // `recordPdtpFulfillmentRevocation` no propaga sus propios errores, así que
  // uno fallando nunca aborta el resto del barrido.
  for (const committee of updated) {
    await recordPdtpFulfillmentRevocation({
      sourceType: "cphs",
      sourceId: committee.id,
      worksiteId: committee.worksiteId,
      reason: `Mandato vencido el ${committee.mandateEndsOn}`,
    })
  }

  return { expired: updated.length }
}

/* ── Consultas ────────────────────────────────────────────────────────────── */

export async function listCommittees(access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  return db.select({
    committee: preventionCommittees,
    worksiteName: worksites.name,
    activeMembers: sql<number>`(SELECT COUNT(*)::int FROM prevention_committee_members m WHERE m.committee_id = ${preventionCommittees.id} AND m.status = 'active')`,
    closedMeetings: sql<number>`(SELECT COUNT(*)::int FROM prevention_committee_meetings t WHERE t.committee_id = ${preventionCommittees.id} AND t.status = 'closed')`,
    lastMeetingAt: sql<string | null>`(SELECT MAX(t.held_at) FROM prevention_committee_meetings t WHERE t.committee_id = ${preventionCommittees.id} AND t.status = 'closed')`,
  })
    .from(preventionCommittees)
    .innerJoin(worksites, eq(preventionCommittees.worksiteId, worksites.id))
    .where(scopeCondition(access.scope, preventionCommittees.worksiteId))
    .orderBy(asc(worksites.name))
}

/**
 * Qué meses de `year` tuvo cada comité al menos una sesión de acta cerrada
 * (CHART-008, calendario de sesiones). Agregado en SQL: no trae las sesiones para
 * contarlas, y `listCommitteeMeetings` no sirve para esto porque corta en 300
 * filas ordenadas por fecha y un calendario no puede perder meses en silencio.
 *
 * - **Cerrada es realizada**: una convocada o cancelada no cuenta, y una cerrada
 *   exige quórum (`closeCommitteeMeeting` no la cierra sin él).
 * - **Mes civil chileno** de `held_at` (`AT TIME ZONE 'America/Santiago'`): una
 *   sesión del 31 de agosto a las 22:00 es de agosto aunque en UTC ya sea septiembre.
 * - **Alcance**: sólo comités de las faenas del usuario; con alcance vacío, ninguna.
 */
export async function listCommitteeSessionMonths(access: CphsAccess, year: number) {
  requireAccess(access, "prevention:cphs:view")
  const chileHeld = sql`(${preventionCommitteeMeetings.heldAt} AT TIME ZONE 'America/Santiago')`
  return db.select({
    committeeId: preventionCommitteeMeetings.committeeId,
    month: sql<number>`EXTRACT(MONTH FROM ${chileHeld})::int`,
  })
    .from(preventionCommitteeMeetings)
    .innerJoin(preventionCommittees, eq(preventionCommitteeMeetings.committeeId, preventionCommittees.id))
    .where(and(
      eq(preventionCommitteeMeetings.status, "closed"),
      sql`${preventionCommitteeMeetings.heldAt} IS NOT NULL`,
      sql`EXTRACT(YEAR FROM ${chileHeld})::int = ${year}`,
      scopeCondition(access.scope, preventionCommittees.worksiteId),
    ))
    .groupBy(preventionCommitteeMeetings.committeeId, sql`EXTRACT(MONTH FROM ${chileHeld})::int`)
}

export async function listCommitteeMeetings(access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  return db.select({
    meeting: preventionCommitteeMeetings,
    committeeName: preventionCommittees.name,
    worksiteId: preventionCommittees.worksiteId,
    worksiteName: worksites.name,
    // Un invitado no es un integrante convocado: contarlo acá infla el quórum
    // aparente. Se filtra por member_id, y los invitados se cuentan aparte.
    convened: sql<number>`(SELECT COUNT(*)::int FROM prevention_committee_attendance a WHERE a.meeting_id = ${preventionCommitteeMeetings.id} AND a.member_id IS NOT NULL)`,
    attended: sql<number>`(SELECT COUNT(*)::int FROM prevention_committee_attendance a WHERE a.meeting_id = ${preventionCommitteeMeetings.id} AND a.member_id IS NOT NULL AND a.attended = true)`,
    guests: sql<number>`(SELECT COUNT(*)::int FROM prevention_committee_attendance a WHERE a.meeting_id = ${preventionCommitteeMeetings.id} AND a.member_id IS NULL)`,
    agreements: sql<number>`(SELECT COUNT(*)::int FROM prevention_committee_agreements g WHERE g.meeting_id = ${preventionCommitteeMeetings.id})`,
  })
    .from(preventionCommitteeMeetings)
    .innerJoin(preventionCommittees, eq(preventionCommitteeMeetings.committeeId, preventionCommittees.id))
    .innerJoin(worksites, eq(preventionCommittees.worksiteId, worksites.id))
    .where(scopeCondition(access.scope, preventionCommittees.worksiteId))
    .orderBy(desc(preventionCommitteeMeetings.scheduledFor))
    .limit(300)
}

export async function listManagementReviews(access: CphsAccess) {
  requireAccess(access, "prevention:governance:review")
  // Una revisión sin faena es corporativa y la ve todo el que puede revisar;
  // la de una faena, sólo quien la tiene en su alcance. Con `mode: "all"` la
  // condición es `undefined` y no hay que envolverla: `or(isNull(x), undefined)`
  // colapsaría a `isNull(x)` y escondería justamente las revisiones por faena.
  const scoped = cphsScopeCondition(access.scope, preventionManagementReviews.worksiteId)
  return db.select({ review: preventionManagementReviews, worksiteName: worksites.name })
    .from(preventionManagementReviews)
    .leftJoin(worksites, eq(preventionManagementReviews.worksiteId, worksites.id))
    .where(scoped ? or(isNull(preventionManagementReviews.worksiteId), scoped) : undefined)
    .orderBy(desc(preventionManagementReviews.heldAt))
    .limit(200)
}

/** Faenas visibles para el alcance, para poblar la constitución de comités. */
export async function listCommitteeWorksites(access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  if (access.scope.mode === "none") return []
  return db.select({ id: worksites.id, name: worksites.name })
    .from(worksites)
    .where(and(
      eq(worksites.isActive, true),
      access.scope.mode === "some" ? inArray(worksites.id, access.scope.ids) : undefined,
    ))
    .orderBy(asc(worksites.name))
}

/**
 * Dotación activa dentro del alcance, para incorporar integrantes.
 *
 * Devuelve `worksiteId` porque el servicio rechaza integrantes de otra faena:
 * el formulario filtra por la faena del comité y así el rechazo no aparece
 * recién al enviar.
 */
export async function listCommitteeWorkers(access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  if (access.scope.mode === "none") return []
  return db.select({
    id: workers.id,
    firstName: workers.firstName,
    lastName: workers.lastName,
    position: workers.position,
    worksiteId: workers.worksiteId,
  })
    .from(workers)
    .where(and(
      eq(workers.isActive, true),
      access.scope.mode === "some" ? inArray(workers.worksiteId, access.scope.ids) : undefined,
    ))
    .orderBy(asc(workers.lastName), asc(workers.firstName))
    .limit(2000)
}

/** Candidatos a responsable de un acuerdo o compromiso: quienes gestionan CPHS. */
export async function listCommitteeAssignees(access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  const ids = await getUserIdsWithPermission("prevention:cphs:manage")
  if (ids.length === 0) return []
  return db.select({ id: users.id, name: users.name })
    .from(users)
    .where(and(inArray(users.id, ids), eq(users.isActive, true)))
    .orderBy(asc(users.name))
}


/* ── Documentación recibida, sugerencias y acta (2-B) ─────────────────────── */

const deliverySchema = z.object({
  committeeId: z.string().min(1),
  kind: z.enum(COMMITTEE_DELIVERY_KINDS),
  title: z.string().trim().min(3, "Indica qué documento se entregó.").max(300),
  deliveredOn: civilDate("Indica la fecha de entrega."),
  receivedByName: z.string().trim().min(3, "Indica quién lo recibió.").max(200),
  notes: z.string().trim().max(1000).nullable().optional(),
  /** Firma opcional de quien recibe en el comité. */
  receiverSignature: signatureCaptureSchema.nullable().optional(),
})

/** Registro manual de un documento entregado al comité (art. 46 DS 44). Las entregas automáticas las deja el proceso que las origina. */
export async function registerCommitteeDelivery(input: unknown, access: CphsAccess) {
  const data = deliverySchema.parse(input)
  if (data.deliveredOn > todayInChile()) throw new Error("La entrega no puede tener fecha futura.")
  return db.transaction(async (tx) => {
    const [committee] = await tx.select().from(preventionCommittees)
      .where(eq(preventionCommittees.id, data.committeeId)).limit(1)
    if (!committee) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", committee.worksiteId)
    if (committee.status !== "active") throw new Error("Un comité disuelto o vencido no registra entregas.")
    const delivery = await insertManualDelivery(tx, {
      committeeId: committee.id,
      item: { kind: data.kind, title: data.title, deliveredOn: data.deliveredOn, receivedByName: data.receivedByName, notes: data.notes ?? null },
      actorUserId: access.userId,
    })
    if (data.receiverSignature) {
      await captureSignature(tx, {
        subjectType: "committee_delivery",
        subjectId: delivery.id,
        role: "receptor",
        signature: data.receiverSignature,
        worksiteId: committee.worksiteId,
        capturedByUserId: access.userId,
      })
    }
    await history(tx, { entityType: "committee", entityId: committee.id, worksiteId: committee.worksiteId, changeType: "document_delivered", reason: `Entregado al comité: ${data.title} (${data.deliveredOn})`, actorUserId: access.userId })
    return delivery
  })
}

const dismissSchema = z.object({
  suggestionId: z.string().min(1),
  reason: z.string().trim().min(5, "Explica en al menos 5 caracteres por qué no se cita la reunión.").max(1000),
})

/** El comité descarta una sugerencia de reunión extraordinaria, con motivo. */
export async function dismissMeetingSuggestion(input: unknown, access: CphsAccess) {
  const data = dismissSchema.parse(input)
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ suggestion: preventionCommitteeMeetingSuggestions, worksiteId: preventionCommittees.worksiteId })
      .from(preventionCommitteeMeetingSuggestions)
      .innerJoin(preventionCommittees, eq(preventionCommittees.id, preventionCommitteeMeetingSuggestions.committeeId))
      .where(eq(preventionCommitteeMeetingSuggestions.id, data.suggestionId)).limit(1)
    if (!row) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:cphs:manage", row.worksiteId)
    const done = await dismissSuggestionRow(tx, { suggestionId: data.suggestionId, committeeId: row.suggestion.committeeId, reason: data.reason, userId: access.userId })
    if (!done) throw new Error("Esa sugerencia ya fue resuelta o descartada.")
    await history(tx, { entityType: "committee", entityId: row.suggestion.committeeId, worksiteId: row.worksiteId, changeType: "meeting_suggestion_dismissed", reason: `Reunión extraordinaria no citada (${row.suggestion.sourceRef}): ${data.reason}`, actorUserId: access.userId })
    return { id: data.suggestionId }
  })
}

/** Lo que la ficha del comité muestra además de integrantes y sesiones. */
export async function getCommitteeSideData(committeeId: string, access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  const [committee] = await db.select({ worksiteId: preventionCommittees.worksiteId })
    .from(preventionCommittees).where(eq(preventionCommittees.id, committeeId)).limit(1)
  if (!committee || !scopeAllows(access.scope, committee.worksiteId)) return null
  const [elections, deliveries, suggestions, agreements] = await Promise.all([
    listCommitteeElections(committeeId, access),
    listCommitteeDeliveries(db, committeeId),
    listPendingMeetingSuggestions(db, committeeId),
    db.select({
      id: preventionCommitteeAgreements.id,
      description: preventionCommitteeAgreements.description,
      meetingId: preventionCommitteeAgreements.meetingId,
      meetingCode: preventionCommitteeMeetings.code,
      heldAt: preventionCommitteeMeetings.heldAt,
      capaActionId: preventionCommitteeAgreements.capaActionId,
    })
      .from(preventionCommitteeAgreements)
      .innerJoin(preventionCommitteeMeetings, eq(preventionCommitteeMeetings.id, preventionCommitteeAgreements.meetingId))
      .where(eq(preventionCommitteeMeetings.committeeId, committeeId))
      .orderBy(desc(preventionCommitteeMeetings.scheduledFor), asc(preventionCommitteeAgreements.createdAt)),
  ])
  return { elections, deliveries, suggestions, agreements }
}

/**
 * CTL-11: pronunciamientos del comité sobre negligencia inexcusable ligados a un
 * incidente. Sin permiso de ver CPHS o con la faena fuera de alcance devuelve
 * una lista vacía: la ficha del incidente no debe romperse por esto.
 */
export async function listIncidentCphsRulings(incidentId: string, access: CphsAccess) {
  if (!access.permissions.includes("prevention:cphs:view")) return []
  const rows = await db.select({
    id: preventionCommitteeAgreements.id,
    description: preventionCommitteeAgreements.description,
    meetingId: preventionCommitteeMeetings.id,
    meetingCode: preventionCommitteeMeetings.code,
    heldAt: preventionCommitteeMeetings.heldAt,
    committeeName: preventionCommittees.name,
    worksiteId: preventionCommittees.worksiteId,
  })
    .from(preventionCommitteeAgreements)
    .innerJoin(preventionCommitteeMeetings, eq(preventionCommitteeMeetings.id, preventionCommitteeAgreements.meetingId))
    .innerJoin(preventionCommittees, eq(preventionCommittees.id, preventionCommitteeMeetings.committeeId))
    .where(eq(preventionCommitteeAgreements.incidentId, incidentId))
    .orderBy(desc(preventionCommitteeAgreements.createdAt))
  return rows.filter((row) => scopeAllows(access.scope, row.worksiteId))
}

/** Acta imprimible de una sesión: comité, asistentes, acuerdos con responsable y plazo, y firmas. */
export async function getCommitteeMinutesDocument(meetingId: string, access: CphsAccess) {
  requireAccess(access, "prevention:cphs:view")
  const [row] = await db.select({ meeting: preventionCommitteeMeetings, committee: preventionCommittees, worksiteName: worksites.name })
    .from(preventionCommitteeMeetings)
    .innerJoin(preventionCommittees, eq(preventionCommittees.id, preventionCommitteeMeetings.committeeId))
    .innerJoin(worksites, eq(worksites.id, preventionCommittees.worksiteId))
    .where(eq(preventionCommitteeMeetings.id, meetingId)).limit(1)
  if (!row || !scopeAllows(access.scope, row.committee.worksiteId)) return null

  const [attendance, agreements, signatures] = await Promise.all([
    db.select({
      attended: preventionCommitteeAttendance.attended,
      excuseReason: preventionCommitteeAttendance.excuseReason,
      guestName: preventionCommitteeAttendance.guestName,
      memberRepresentation: preventionCommitteeMembers.representation,
      memberSeat: preventionCommitteeMembers.seat,
      memberRole: preventionCommitteeMembers.role,
      memberFirstName: workers.firstName,
      memberLastName: workers.lastName,
    })
      .from(preventionCommitteeAttendance)
      .leftJoin(preventionCommitteeMembers, eq(preventionCommitteeMembers.id, preventionCommitteeAttendance.memberId))
      .leftJoin(workers, eq(workers.id, preventionCommitteeMembers.workerId))
      .where(eq(preventionCommitteeAttendance.meetingId, meetingId)),
    db.select({
      id: preventionCommitteeAgreements.id,
      description: preventionCommitteeAgreements.description,
      capaActionId: preventionCommitteeAgreements.capaActionId,
    })
      .from(preventionCommitteeAgreements)
      .where(eq(preventionCommitteeAgreements.meetingId, meetingId))
      .orderBy(asc(preventionCommitteeAgreements.createdAt)),
    db.select().from(preventionSignatures)
      .where(and(eq(preventionSignatures.subjectType, "committee_minutes"), eq(preventionSignatures.subjectId, meetingId), isNull(preventionSignatures.voidedAt))),
  ])

  const capaIds = agreements.flatMap((agreement) => agreement.capaActionId ? [agreement.capaActionId] : [])
  const capas = capaIds.length === 0 ? [] : await db.select({
    id: preventionCapaActions.id,
    responsibleUserId: preventionCapaActions.responsibleUserId,
    targetDate: preventionCapaActions.targetDate,
    status: preventionCapaActions.status,
    responsibleName: users.name,
  })
    .from(preventionCapaActions)
    .leftJoin(users, eq(users.id, preventionCapaActions.responsibleUserId))
    .where(inArray(preventionCapaActions.id, capaIds))
  const capaById = new Map(capas.map((capa) => [capa.id, capa]))

  return {
    meeting: row.meeting,
    committee: row.committee,
    worksiteName: row.worksiteName,
    attendance: attendance.map((item) => ({
      name: item.guestName ?? (item.memberLastName ? `${item.memberLastName}, ${item.memberFirstName}` : "Invitado"),
      isGuest: item.memberRepresentation === null,
      representation: item.memberRepresentation,
      seat: item.memberSeat,
      role: item.memberRole,
      attended: item.attended,
      excuseReason: item.excuseReason,
    })),
    agreements: agreements.map((agreement) => {
      const capa = agreement.capaActionId ? capaById.get(agreement.capaActionId) : undefined
      return {
        id: agreement.id,
        description: agreement.description,
        responsibleName: capa?.responsibleName ?? null,
        targetDate: capa?.targetDate ?? null,
        capaStatus: capa?.status ?? null,
      }
    }),
    signatures,
  }
}
