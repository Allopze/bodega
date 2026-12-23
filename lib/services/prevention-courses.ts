/**
 * lib/services/prevention-courses.ts
 *
 * Sesiones de capacitación con asistentes por persona (plan Prevención
 * normativa, línea 1-B): curso de 8 h del art. 16 DS 44, capacitación de EPP
 * del art. 13 y el «Marcar hecha» de una capacitación del PDTP con nómina.
 *
 * Las reglas de vigencia están en `lib/prevention/courses.ts` (puras). Acá van
 * los permisos, el alcance por faena, la transacción y la auditoría.
 */
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm"
import { z } from "zod"
import { db, type Tx } from "@/db"
import {
  preventionCourseAttendees,
  preventionCourseSessions,
  preventionTrainingCatalogItems,
  preventionTrainingOccurrences,
  workers,
  worksites,
  type PreventionCourseSession,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import type { WorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import {
  ART16_MIN_MINUTES,
  ART16_PRIOR_RECORD_FROM,
  COURSE_EXECUTOR_TYPES,
  COURSE_GAP_STATUSES,
  COURSE_KINDS,
  COURSE_MODALITIES,
  COURSE_STATUS_LABELS,
  EVALUATION_RESULTS,
  evaluateArt16Course,
  evaluateEppTraining,
  VERIFY_WITH_PREVENTION_LABEL,
  type Art16Evaluation,
  type CourseStatus,
} from "@/lib/prevention/courses"
import { validateRut, cleanRut } from "@/lib/rut"
import { onEppCourseSessionClosed } from "@/lib/services/pdtp-adapters/epp-training-accreditation-connector"
import {
  ATTENDANCE_ANNULLED_NOTE_PREFIX,
  attendanceCountsForPdtp,
  processTrainingLedgerWork,
  recordTrainingAttendeeAnnulPending,
  recordTrainingSessionAnnulPending,
  recordTrainingSessionClosePending,
} from "@/lib/services/pdtp-adapters/training-session-accreditation-connector"
import { claimPreventionEvidenceUpload } from "@/lib/services/prevention-evidence-upload"
import { loadActiveTrainingCourse } from "@/lib/services/prevention-training-catalog"
import {
  recordTrainingOccurrenceStatus,
  type TrainingOccurrenceAccess,
} from "@/lib/services/prevention-training-occurrences"
import { todayInChile } from "@/lib/utils"

export type CourseAccess = TrainingOccurrenceAccess

const NOT_FOUND = "Registro de capacitación no encontrado o fuera de alcance."

function scopeAllows(scope: WorksiteScope, worksiteId: string): boolean {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function scopeFilter(scope: WorksiteScope, column: Parameters<typeof inArray>[0]) {
  if (scope.mode === "all") return undefined
  if (scope.mode === "none" || scope.ids.length === 0) return sql`false`
  return inArray(column, scope.ids)
}

function requirePermission(access: CourseAccess, permission: string, worksiteId?: string): void {
  if (!access.permissions.includes(permission)) throw new Error(NOT_FOUND)
  if (worksiteId && !scopeAllows(access.scope, worksiteId)) throw new Error(NOT_FOUND)
}

/* ── Entrada ─────────────────────────────────────────────────────────── */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Indica una fecha válida.")
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((value) => value || null)

export const attendeeInputSchema = z.object({
  workerId: z.string().trim().min(1).max(64),
  attended: z.boolean().default(true),
  minutes: z.number().int().positive().max(24 * 60 * 31).nullish(),
  evaluationResult: z.enum(EVALUATION_RESULTS).nullish(),
  evaluationNote: optionalText(500),
})

const sessionFields = {
  startsOn: isoDate,
  endsOn: isoDate.nullish().transform((value) => value || null),
  durationMinutes: z.number().int().positive("La duración debe ser mayor que cero.").max(24 * 60 * 31),
  modality: z.enum(COURSE_MODALITIES).default("presencial"),
  executorType: z.enum(COURSE_EXECUTOR_TYPES).default("empresa"),
  executorName: optionalText(200),
  facilitatorName: z.string().trim().min(2, "Indica el nombre de quien dictó la capacitación.").max(200),
  facilitatorRut: optionalText(20),
  facilitatorTitle: optionalText(200),
  certificatePath: optionalText(500),
  topics: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  attendees: z.array(attendeeInputSchema).min(1, "Agrega al menos una persona asistente.").max(500),
}

export const createCourseSessionSchema = z.object({
  worksiteId: z.string().trim().min(1).max(64),
  kind: z.enum(COURSE_KINDS),
  title: z.string().trim().min(3, "Indica el nombre del curso o módulo.").max(200),
  isPriorRecord: z.boolean().default(false),
  trainingOccurrenceId: optionalText(200),
  /** Curso del catálogo de Capacitación al que pertenece la sesión; con ocurrencia se hereda de ella. */
  trainingCatalogItemId: optionalText(200),
  ...sessionFields,
})
export type CreateCourseSessionInput = z.input<typeof createCourseSessionSchema>

export const completeOccurrenceSchema = z.object({
  occurrenceId: z.string().trim().min(1).max(200),
  expectedVersion: z.number().int().positive(),
  observation: optionalText(3000),
  ...sessionFields,
})
export type CompleteOccurrenceInput = z.input<typeof completeOccurrenceSchema>

type ParsedSession = Omit<z.output<typeof createCourseSessionSchema>, "worksiteId" | "kind" | "title" | "isPriorRecord" | "trainingOccurrenceId" | "trainingCatalogItemId">

function validateSessionShape(value: ParsedSession & { isPriorRecord?: boolean }): void {
  const today = todayInChile()
  if (value.startsOn > today) throw new Error("La fecha de realización no puede ser futura: registra lo que ya se hizo.")
  if (value.endsOn && value.endsOn < value.startsOn) throw new Error("La fecha de término no puede ser anterior a la de inicio.")
  if (value.endsOn && value.endsOn > today) throw new Error("La fecha de término no puede ser futura.")
  if (value.facilitatorRut && !validateRut(value.facilitatorRut)) throw new Error("El RUN de quien dictó no es válido.")
  if (value.isPriorRecord && !value.certificatePath) {
    throw new Error("Un curso previo acreditado exige adjuntar el certificado del organismo administrador.")
  }
  // Skill §7.10 (fila 6): sólo valen los cursos del organismo administrador hechos desde el 01-02-2025 que cumplan las 8 h.
  if (value.isPriorRecord && value.startsOn < ART16_PRIOR_RECORD_FROM) {
    throw new Error("Un curso previo acreditado debe haberse realizado desde el 01-02-2025.")
  }
  if (value.isPriorRecord && value.durationMinutes < ART16_MIN_MINUTES) {
    throw new Error("Un curso previo acreditado debe durar al menos 8 horas (480 minutos).")
  }
  const ids = value.attendees.map((attendee) => attendee.workerId)
  if (new Set(ids).size !== ids.length) throw new Error("Una persona aparece más de una vez en la nómina.")
  if (!value.attendees.some((attendee) => attendee.attended)) throw new Error("Marca al menos una persona que asistió.")
}

async function assertWorkersBelong(tx: Tx, worksiteId: string, workerIds: string[]): Promise<void> {
  const rows = await tx.select({ id: workers.id, worksiteId: workers.worksiteId, isActive: workers.isActive })
    .from(workers).where(inArray(workers.id, workerIds))
  const byId = new Map(rows.map((row) => [row.id, row]))
  for (const id of workerIds) {
    const row = byId.get(id)
    if (!row || row.worksiteId !== worksiteId || !row.isActive) {
      throw new Error("Hay personas en la nómina que no pertenecen a la dotación activa de la faena.")
    }
  }
}

/* ── Alta de sesiones ────────────────────────────────────────────────── */

/**
 * El curso dueño de la sesión. Con ocurrencia se hereda de ella (la ocurrencia
 * ya es de un ítem del catálogo); sin ocurrencia se acepta el curso indicado,
 * que debe existir, estar activo y ser un curso. Una sesión sin ninguno de los
 * dos queda sin instrumento y no aporta al PDTP por esta vía.
 */
async function resolveSessionCourseTx(
  tx: Tx,
  input: { trainingCatalogItemId: string | null; trainingOccurrenceId: string | null },
): Promise<string | null> {
  let fromOccurrence: string | null = null
  if (input.trainingOccurrenceId) {
    const [occurrence] = await tx.select({ catalogItemId: preventionTrainingOccurrences.catalogItemId })
      .from(preventionTrainingOccurrences)
      .where(eq(preventionTrainingOccurrences.id, input.trainingOccurrenceId))
      .limit(1)
    if (!occurrence) throw new Error(NOT_FOUND)
    fromOccurrence = occurrence.catalogItemId
  }
  if (!input.trainingCatalogItemId) return fromOccurrence
  if (fromOccurrence && fromOccurrence !== input.trainingCatalogItemId) {
    throw new Error("El curso indicado no corresponde a la capacitación del programa anual de esta sesión.")
  }
  if (fromOccurrence) return fromOccurrence
  const course = await loadActiveTrainingCourse(tx, input.trainingCatalogItemId)
  if (!course) throw new Error("El curso no existe o está inactivo. Elige un curso activo del catálogo de Capacitación.")
  return course.id
}

async function insertSessionTx(
  tx: Tx,
  access: CourseAccess,
  input: {
    worksiteId: string
    kind: (typeof COURSE_KINDS)[number]
    title: string
    isPriorRecord: boolean
    trainingOccurrenceId: string | null
    trainingCatalogItemId?: string | null
    /** `borrador` no cuenta como curso hasta que se cierra (el «Marcar hecha» con nómina lo cierra al acreditar). */
    status?: "borrador" | "cerrada"
  } & ParsedSession,
): Promise<{ id: string }> {
  const [worksite] = await tx.select({ id: worksites.id, isActive: worksites.isActive }).from(worksites)
    .where(eq(worksites.id, input.worksiteId)).limit(1)
  if (!worksite || !worksite.isActive || !scopeAllows(access.scope, worksite.id)) throw new Error(NOT_FOUND)

  await assertWorkersBelong(tx, input.worksiteId, input.attendees.map((attendee) => attendee.workerId))
  const trainingCatalogItemId = await resolveSessionCourseTx(tx, {
    trainingCatalogItemId: input.trainingCatalogItemId ?? null,
    trainingOccurrenceId: input.trainingOccurrenceId,
  })
  if (input.certificatePath) {
    await claimPreventionEvidenceUpload(tx, {
      path: input.certificatePath,
      domain: "course",
      worksiteId: input.worksiteId,
      userId: access.userId,
    })
  }

  const now = new Date().toISOString()
  const id = `pcs-${nanoid()}`
  const facilitatorRut = input.facilitatorRut ? cleanRut(input.facilitatorRut) : null
  await tx.insert(preventionCourseSessions).values({
    id,
    worksiteId: input.worksiteId,
    kind: input.kind,
    title: input.title,
    topics: input.topics,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    durationMinutes: input.durationMinutes,
    modality: input.modality,
    executorType: input.executorType,
    executorName: input.executorName,
    facilitatorName: input.facilitatorName,
    facilitatorRut,
    facilitatorTitle: input.facilitatorTitle,
    certificatePath: input.certificatePath,
    isPriorRecord: input.isPriorRecord,
    trainingOccurrenceId: input.trainingOccurrenceId,
    trainingCatalogItemId,
    status: input.status ?? "cerrada",
    closedAt: (input.status ?? "cerrada") === "cerrada" ? now : null,
    closedByUserId: (input.status ?? "cerrada") === "cerrada" ? access.userId : null,
    createdByUserId: access.userId,
    createdAt: now,
    updatedAt: now,
  })
  await tx.insert(preventionCourseAttendees).values(input.attendees.map((attendee) => ({
    id: `pca-${nanoid()}`,
    sessionId: id,
    workerId: attendee.workerId,
    attended: attendee.attended,
    minutes: attendee.attended ? (attendee.minutes ?? input.durationMinutes) : null,
    evaluationResult: attendee.evaluationResult ?? null,
    evaluationNote: attendee.evaluationNote ?? null,
    createdAt: now,
  })))
  await recordAudit({
    userId: access.userId,
    action: "create",
    entityType: "prevention_course_session",
    entityId: id,
    worksiteId: input.worksiteId,
    newState: {
      kind: input.kind,
      title: input.title,
      startsOn: input.startsOn,
      durationMinutes: input.durationMinutes,
      attendees: input.attendees.length,
      trainingOccurrenceId: input.trainingOccurrenceId,
      trainingCatalogItemId,
      isPriorRecord: input.isPriorRecord,
    },
    reason: "Sesión de capacitación registrada con nómina por persona.",
  }, tx)
  return { id }
}

/** Registra un módulo del curso del art. 16, una capacitación de EPP o un curso previo acreditado. */
export async function createCourseSession(rawInput: unknown, access: CourseAccess): Promise<{ id: string }> {
  const input = createCourseSessionSchema.parse(rawInput)
  requirePermission(access, "prevention:training:record", input.worksiteId)
  validateSessionShape(input)
  // Los hechos de la sesión quedan PENDIENTES en el libro en la misma transacción que la sesión y
  // se procesan después del commit; si algo falla, el reconciliador diario los reintenta.
  const { created, work } = await db.transaction(async (tx) => {
    const session = await insertSessionTx(tx, access, input)
    return { created: session, work: await recordTrainingSessionClosePending(tx, session.id) }
  })
  // PER-10/11: la asistencia a una sesión de EPP de 60 min o más acredita la N°63 por persona.
  if (input.kind === "epp_art13") await onEppCourseSessionClosed(created.id)
  // Sesión de un curso vinculado a una actividad del PDTP: su unidad y cada asistencia válida.
  // Es otro camino que el de EPP (otro sourceType y otro sourceId), a propósito.
  await processTrainingLedgerWork(work)
  return created
}

/** Tipo de sesión que corresponde a una actividad del catálogo anual (CAP-03 es la de EPP). */
export function courseKindForCatalogCode(code: string): "epp_art13" | "especifica" {
  return code === "CAP-03" ? "epp_art13" : "especifica"
}

/**
 * «Marcar hecha» con nómina: crea la sesión y acredita la ocurrencia por el
 * mismo camino de siempre (`recordTrainingOccurrenceStatus`), sin duplicar la
 * acreditación del PDTP. Si la acreditación falla, la sesión queda anulada.
 */
export async function completeOccurrenceWithCourse(
  rawInput: unknown,
  access: CourseAccess,
): Promise<{ sessionId: string; status: string }> {
  const input = completeOccurrenceSchema.parse(rawInput)
  requirePermission(access, "prevention:training:record")
  validateSessionShape(input)

  const [row] = await db.select({
    worksiteId: preventionTrainingOccurrences.worksiteId,
    status: preventionTrainingOccurrences.status,
    version: preventionTrainingOccurrences.version,
    code: preventionTrainingCatalogItems.code,
    title: preventionTrainingCatalogItems.title,
  })
    .from(preventionTrainingOccurrences)
    .innerJoin(preventionTrainingCatalogItems, eq(preventionTrainingOccurrences.catalogItemId, preventionTrainingCatalogItems.id))
    .where(eq(preventionTrainingOccurrences.id, input.occurrenceId))
    .limit(1)
  if (!row || !scopeAllows(access.scope, row.worksiteId)) throw new Error(NOT_FOUND)
  if (row.version !== input.expectedVersion) throw new Error("La capacitación cambió mientras la editabas. Recarga y reintenta.")
  if (row.status === "completed") throw new Error("La capacitación ya tiene ese estado.")

  const { occurrenceId, expectedVersion, observation, ...sessionFieldsParsed } = input
  // La sesión nace en `borrador` (no cuenta como curso) y sólo se cierra, en un
  // único UPDATE, cuando la ocurrencia ya quedó acreditada. Así una caída entre
  // los dos pasos no deja una sesión `cerrada` contando sin acreditación; la
  // que quede en `borrador` la regulariza `reconcileOccurrenceCourseSessions`.
  const session = await db.transaction((tx) => insertSessionTx(tx, access, {
    ...sessionFieldsParsed,
    worksiteId: row.worksiteId,
    kind: courseKindForCatalogCode(row.code),
    title: row.title,
    isPriorRecord: false,
    trainingOccurrenceId: occurrenceId,
    status: "borrador",
  }))

  let result: { status: string }
  try {
    result = await recordTrainingOccurrenceStatus({
      occurrenceId,
      expectedVersion,
      status: "completed",
      observation,
    }, access)
  } catch (error) {
    // La acreditación no ocurrió: la nómina no puede quedar contando como una capacitación hecha.
    await annulCourseSession(session.id, row.worksiteId, access.userId, "La ocurrencia no pudo marcarse como hecha; la sesión se anuló.")
    throw error
  }
  await closeCourseSession(session.id, row.worksiteId, access.userId)
  return { sessionId: session.id, status: result.status }
}

/**
 * Anula una sesión y, si ya estaba cerrada, revoca su aporte al PDTP (la unidad
 * y la asistencia de cada persona) después del commit. Una sesión en borrador
 * nunca emitió nada: no hay qué revocar.
 */
async function annulCourseSession(sessionId: string, worksiteId: string, userId: string, reason: string): Promise<boolean> {
  const outcome = await db.transaction(async (tx) => {
    const [current] = await tx.select({ status: preventionCourseSessions.status }).from(preventionCourseSessions)
      .where(eq(preventionCourseSessions.id, sessionId)).for("update").limit(1)
    if (!current || current.status === "anulada") return null
    await tx.update(preventionCourseSessions).set({ status: "anulada", updatedAt: new Date().toISOString() })
      .where(eq(preventionCourseSessions.id, sessionId))
    await recordAudit({ userId, action: "cancel", entityType: "prevention_course_session", entityId: sessionId, worksiteId, oldState: { status: current.status }, reason }, tx)
    // Una cerrada ya aportó: sus revocaciones quedan pendientes en el libro, en esta misma transacción.
    return { work: current.status === "cerrada" ? await recordTrainingSessionAnnulPending(tx, sessionId, { userId, reason }) : null }
  })
  if (outcome === null) return false
  if (outcome.work) await processTrainingLedgerWork(outcome.work)
  return true
}

async function closeCourseSession(sessionId: string, worksiteId: string, userId: string): Promise<void> {
  const now = new Date().toISOString()
  const work = await db.transaction(async (tx) => {
    const updated = await tx.update(preventionCourseSessions)
      .set({ status: "cerrada", closedAt: now, closedByUserId: userId, updatedAt: now })
      .where(and(eq(preventionCourseSessions.id, sessionId), eq(preventionCourseSessions.status, "borrador"))).returning({ id: preventionCourseSessions.id })
    if (updated.length === 0) return null
    await recordAudit({ userId, action: "close", entityType: "prevention_course_session", entityId: sessionId, worksiteId, reason: "Sesión cerrada al acreditar la ocurrencia." }, tx)
    // Recién cerrada, la sesión aporta sus asistencias (la unidad ya la dio la ocurrencia): quedan pendientes en esta transacción.
    return recordTrainingSessionClosePending(tx, sessionId)
  })
  if (work) await processTrainingLedgerWork(work)
}

export const annulCourseSessionSchema = z.object({
  sessionId: z.string().trim().min(1).max(64),
  reason: z.string().trim().min(10, "Explica el motivo de la anulación (al menos 10 caracteres).").max(500, "El motivo admite hasta 500 caracteres."),
})

/**
 * Anula una sesión registrada. Deja de contar como capacitación y revoca lo que
 * había aportado al PDTP: la unidad de sesión y la asistencia de cada persona.
 * Si la sesión venía de una ocurrencia, la ocurrencia no se toca (es otra
 * decisión, con su propio estado y evidencia).
 */
export async function annulCourseSessionRecord(rawInput: unknown, access: CourseAccess): Promise<{ changed: boolean }> {
  const input = annulCourseSessionSchema.parse(rawInput)
  const [session] = await db.select({ worksiteId: preventionCourseSessions.worksiteId, status: preventionCourseSessions.status })
    .from(preventionCourseSessions).where(eq(preventionCourseSessions.id, input.sessionId)).limit(1)
  if (!session) throw new Error(NOT_FOUND)
  requirePermission(access, "prevention:training:record", session.worksiteId)
  const changed = await annulCourseSession(input.sessionId, session.worksiteId, access.userId, input.reason)
  return { changed }
}

export const annulCourseAttendeeSchema = z.object({
  sessionId: z.string().trim().min(1).max(64),
  workerId: z.string().trim().min(1).max(64),
  reason: z.string().trim().min(10, "Explica el motivo de la anulación (al menos 10 caracteres).")
    .max(500 - ATTENDANCE_ANNULLED_NOTE_PREFIX.length, `El motivo admite hasta ${500 - ATTENDANCE_ANNULLED_NOTE_PREFIX.length} caracteres.`),
})

/**
 * Deja sin efecto la asistencia de UNA persona a una sesión cerrada: ya no
 * cuenta como asistencia (ni para el curso del art. 16 ni para el PDTP) y se
 * revoca sólo su hecho. La fila y su historia se conservan —`attended` pasa a
 * falso y la nota dice por qué—; el estado anterior queda en la auditoría. Si la
 * misma persona asistió a otra sesión del curso, sigue contando por esa.
 */
export async function annulCourseAttendee(
  rawInput: unknown,
  access: CourseAccess,
): Promise<{ changed: boolean }> {
  const input = annulCourseAttendeeSchema.parse(rawInput)
  const [session] = await db.select({ worksiteId: preventionCourseSessions.worksiteId, status: preventionCourseSessions.status })
    .from(preventionCourseSessions).where(eq(preventionCourseSessions.id, input.sessionId)).limit(1)
  if (!session) throw new Error(NOT_FOUND)
  requirePermission(access, "prevention:training:record", session.worksiteId)
  if (session.status !== "cerrada") throw new Error("Sólo se anula la asistencia de una sesión cerrada.")

  const outcome = await db.transaction(async (tx) => {
    const [attendee] = await tx.select().from(preventionCourseAttendees)
      .where(and(eq(preventionCourseAttendees.sessionId, input.sessionId), eq(preventionCourseAttendees.workerId, input.workerId)))
      .for("update").limit(1)
    if (!attendee) throw new Error(NOT_FOUND)
    if (!attendee.attended) return null
    const [sessionRow] = await tx.select({ kind: preventionCourseSessions.kind, durationMinutes: preventionCourseSessions.durationMinutes })
      .from(preventionCourseSessions).where(eq(preventionCourseSessions.id, input.sessionId)).limit(1)
    const wasValid = sessionRow ? attendanceCountsForPdtp(attendee, sessionRow).valid : false
    const note = `${ATTENDANCE_ANNULLED_NOTE_PREFIX}${input.reason}`
    await tx.update(preventionCourseAttendees)
      .set({ attended: false, minutes: null, evaluationNote: note })
      .where(eq(preventionCourseAttendees.id, attendee.id))
    await recordAudit({
      userId: access.userId,
      action: "cancel",
      entityType: "prevention_course_attendance",
      entityId: attendee.id,
      worksiteId: session.worksiteId,
      oldState: { sessionId: attendee.sessionId, workerId: attendee.workerId, attended: attendee.attended, minutes: attendee.minutes, evaluationResult: attendee.evaluationResult, evaluationNote: attendee.evaluationNote },
      newState: { attended: false, minutes: null, evaluationNote: note },
      reason: input.reason,
    }, tx)
    // La revocación de su aporte queda pendiente en el libro, en esta misma transacción.
    return {
      work: await recordTrainingAttendeeAnnulPending(tx, {
        sessionId: input.sessionId, workerId: input.workerId, wasValid, userId: access.userId, reason: input.reason,
      }),
    }
  })
  const changed = outcome !== null
  if (outcome) await processTrainingLedgerWork(outcome.work)
  return { changed }
}

/**
 * Regulariza las sesiones que nacieron de «Marcar hecha» con nómina y quedaron
 * en `borrador` (el proceso cayó entre crear la sesión y acreditar): si la
 * ocurrencia quedó hecha, se cierran; si no, se anulan. Sólo toca las de más de
 * `olderThanMinutes` para no pisar una operación en curso.
 */
export async function reconcileOccurrenceCourseSessions(options: { olderThanMinutes?: number } = {}): Promise<{ closed: number; annulled: number }> {
  const cutoff = new Date(Date.now() - (options.olderThanMinutes ?? 30) * 60_000).toISOString()
  const rows = await db.select({
    id: preventionCourseSessions.id, worksiteId: preventionCourseSessions.worksiteId, userId: preventionCourseSessions.createdByUserId,
    occurrenceStatus: preventionTrainingOccurrences.status,
  }).from(preventionCourseSessions)
    .innerJoin(preventionTrainingOccurrences, eq(preventionCourseSessions.trainingOccurrenceId, preventionTrainingOccurrences.id))
    .where(and(eq(preventionCourseSessions.status, "borrador"), lt(preventionCourseSessions.createdAt, cutoff)))
  const tally = { closed: 0, annulled: 0 }
  for (const row of rows) {
    if (row.occurrenceStatus === "completed") {
      await closeCourseSession(row.id, row.worksiteId, row.userId)
      tally.closed += 1
    } else {
      await annulCourseSession(row.id, row.worksiteId, row.userId, "Sesión en borrador sin ocurrencia acreditada; se anuló al regularizar.")
      tally.annulled += 1
    }
  }
  return tally
}

/* ── Lectura ─────────────────────────────────────────────────────────── */

export interface CourseSessionListItem {
  id: string
  kind: string
  title: string
  startsOn: string
  durationMinutes: number
  facilitatorName: string
  executorType: string
  isPriorRecord: boolean
  certificatePath: string | null
  minutes: number | null
  attended: boolean
  evaluationResult: string | null
}

interface WorkerModuleRow {
  workerId: string
  kind: string
  startsOn: string
  endsOn: string | null
  minutes: number | null
  durationMinutes: number
  attended: boolean
  isPriorRecord: boolean
  evaluationResult: string | null
}

async function loadModulesForWorkers(workerIds: string[]): Promise<Map<string, WorkerModuleRow[]>> {
  const byWorker = new Map<string, WorkerModuleRow[]>()
  if (workerIds.length === 0) return byWorker
  const rows = await db.select({
    workerId: preventionCourseAttendees.workerId,
    kind: preventionCourseSessions.kind,
    startsOn: preventionCourseSessions.startsOn,
    endsOn: preventionCourseSessions.endsOn,
    minutes: preventionCourseAttendees.minutes,
    durationMinutes: preventionCourseSessions.durationMinutes,
    attended: preventionCourseAttendees.attended,
    isPriorRecord: preventionCourseSessions.isPriorRecord,
    evaluationResult: preventionCourseAttendees.evaluationResult,
  })
    .from(preventionCourseAttendees)
    .innerJoin(preventionCourseSessions, eq(preventionCourseAttendees.sessionId, preventionCourseSessions.id))
    .where(and(
      inArray(preventionCourseAttendees.workerId, workerIds),
      eq(preventionCourseSessions.status, "cerrada"),
      inArray(preventionCourseSessions.kind, ["curso_art16", "epp_art13"]),
    ))
  for (const row of rows) {
    const list = byWorker.get(row.workerId) ?? []
    list.push(row)
    byWorker.set(row.workerId, list)
  }
  return byWorker
}

function art16ForWorker(rows: WorkerModuleRow[] | undefined, today: string): Art16Evaluation {
  return evaluateArt16Course(
    (rows ?? []).filter((row) => row.kind === "curso_art16").map((row) => ({
      startsOn: row.startsOn,
      endsOn: row.endsOn,
      minutes: row.minutes ?? row.durationMinutes,
      attended: row.attended,
      isPriorRecord: row.isPriorRecord,
      evaluationResult: row.evaluationResult,
    })),
    today,
  )
}

export interface WorkerTrainingStatus {
  art16: Art16Evaluation
  epp: ReturnType<typeof evaluateEppTraining>
  recent: CourseSessionListItem[]
}

/** Lo que muestra la tarjeta «Capacitación» de la ficha preventiva de la persona. */
export async function getWorkerTrainingStatus(
  workerId: string,
  access: CourseAccess,
  options: { today?: string; recentLimit?: number } = {},
): Promise<WorkerTrainingStatus | null> {
  requirePermission(access, "prevention:training:view")
  const [worker] = await db.select({ id: workers.id, worksiteId: workers.worksiteId }).from(workers)
    .where(eq(workers.id, workerId)).limit(1)
  if (!worker || !scopeAllows(access.scope, worker.worksiteId)) return null

  const today = options.today ?? todayInChile()
  const modules = await loadModulesForWorkers([workerId])
  const rows = modules.get(workerId)
  const recent = await db.select({
    id: preventionCourseSessions.id,
    kind: preventionCourseSessions.kind,
    title: preventionCourseSessions.title,
    startsOn: preventionCourseSessions.startsOn,
    durationMinutes: preventionCourseSessions.durationMinutes,
    facilitatorName: preventionCourseSessions.facilitatorName,
    executorType: preventionCourseSessions.executorType,
    isPriorRecord: preventionCourseSessions.isPriorRecord,
    certificatePath: preventionCourseSessions.certificatePath,
    minutes: preventionCourseAttendees.minutes,
    attended: preventionCourseAttendees.attended,
    evaluationResult: preventionCourseAttendees.evaluationResult,
  })
    .from(preventionCourseAttendees)
    .innerJoin(preventionCourseSessions, eq(preventionCourseAttendees.sessionId, preventionCourseSessions.id))
    .where(and(eq(preventionCourseAttendees.workerId, workerId), eq(preventionCourseSessions.status, "cerrada")))
    .orderBy(desc(preventionCourseSessions.startsOn), desc(preventionCourseSessions.createdAt))
    .limit(options.recentLimit ?? 5)

  return {
    art16: art16ForWorker(rows, today),
    epp: evaluateEppTraining(
      (rows ?? []).filter((row) => row.kind === "epp_art13").map((row) => ({
        startsOn: row.startsOn,
        minutes: row.minutes ?? row.durationMinutes,
        attended: row.attended,
        evaluationResult: row.evaluationResult,
      })),
      today,
    ),
    recent,
  }
}

export interface CourseGapRow {
  workerId: string
  workerName: string
  rut: string | null
  position: string | null
  worksiteId: string
  worksiteName: string
  status: CourseStatus
  statusLabel: string
  verifyWindow: boolean
  completedOn: string | null
  expiresOn: string | null
  daysToExpire: number | null
  totalMinutes: number
}

export interface CourseGapFilters {
  worksiteId?: string
  /** Por omisión: sin curso, vencido y no completado a tiempo. `por_vencer` y `en_curso` se piden aparte. */
  statuses?: readonly CourseStatus[]
  today?: string
  limit?: number
  offset?: number
}

export interface CourseGapPage {
  rows: CourseGapRow[]
  total: number
  counts: Record<CourseStatus, number>
}

async function computeCourseStatuses(access: CourseAccess, filters: CourseGapFilters): Promise<CourseGapRow[]> {
  requirePermission(access, "prevention:training:view")
  if (filters.worksiteId && !scopeAllows(access.scope, filters.worksiteId)) return []
  const people = await db.select({
    id: workers.id,
    firstName: workers.firstName,
    lastName: workers.lastName,
    rut: workers.rut,
    position: workers.position,
    worksiteId: workers.worksiteId,
    worksiteName: worksites.name,
  })
    .from(workers)
    .innerJoin(worksites, eq(workers.worksiteId, worksites.id))
    .where(and(
      eq(workers.isActive, true),
      eq(worksites.isActive, true),
      scopeFilter(access.scope, workers.worksiteId),
      filters.worksiteId ? eq(workers.worksiteId, filters.worksiteId) : undefined,
    ))
    .orderBy(asc(worksites.name), asc(workers.lastName), asc(workers.firstName))
  const today = filters.today ?? todayInChile()
  const modules = await loadModulesForWorkers(people.map((person) => person.id))
  return people.map((person) => {
    const evaluation = art16ForWorker(modules.get(person.id), today)
    return {
      workerId: person.id,
      workerName: `${person.firstName} ${person.lastName}`.trim(),
      rut: person.rut,
      position: person.position,
      worksiteId: person.worksiteId,
      worksiteName: person.worksiteName,
      status: evaluation.status,
      // Ciclo iniciado antes del 01-11-2026: la ventana de 3 meses no se aplicó y se rotula.
      statusLabel: evaluation.verifyWindow ? `${COURSE_STATUS_LABELS[evaluation.status]} · ${VERIFY_WITH_PREVENTION_LABEL}` : COURSE_STATUS_LABELS[evaluation.status],
      verifyWindow: Boolean(evaluation.verifyWindow),
      completedOn: evaluation.completedOn,
      expiresOn: evaluation.expiresOn,
      daysToExpire: evaluation.daysToExpire,
      totalMinutes: evaluation.totalMinutes,
    }
  })
}

/** «Personas sin curso o con curso vencido»: dotación activa de las faenas del alcance. */
export async function listCourseGaps(access: CourseAccess, filters: CourseGapFilters = {}): Promise<CourseGapPage> {
  const all = await computeCourseStatuses(access, filters)
  const counts = Object.fromEntries(
    (Object.keys(COURSE_STATUS_LABELS) as CourseStatus[]).map((status) => [status, 0]),
  ) as Record<CourseStatus, number>
  for (const row of all) counts[row.status] += 1
  const wanted = new Set<CourseStatus>(filters.statuses ?? COURSE_GAP_STATUSES)
  const matching = all.filter((row) => wanted.has(row.status))
  const limit = filters.limit ?? matching.length
  const offset = filters.offset ?? 0
  return { rows: matching.slice(offset, offset + limit), total: matching.length, counts }
}

/** Dotación activa de una faena, para el selector de asistentes. */
export async function listWorksiteWorkers(worksiteId: string, access: CourseAccess) {
  requirePermission(access, "prevention:training:record", worksiteId)
  const rows = await db.select({
    id: workers.id,
    firstName: workers.firstName,
    lastName: workers.lastName,
    rut: workers.rut,
    position: workers.position,
  }).from(workers)
    .where(and(eq(workers.worksiteId, worksiteId), eq(workers.isActive, true)))
    .orderBy(asc(workers.lastName), asc(workers.firstName))
  return rows.map((row) => ({
    id: row.id,
    name: `${row.firstName} ${row.lastName}`.trim(),
    rut: row.rut,
    position: row.position,
  }))
}

/** ¿Algún registro de curso referencia este archivo dentro del alcance? Para servir el certificado. */
export async function courseEvidenceVisibleTo(path: string, access: CourseAccess): Promise<boolean> {
  if (!access.permissions.includes("prevention:training:view")) return false
  const [row] = await db.select({ id: preventionCourseSessions.id }).from(preventionCourseSessions)
    .where(and(eq(preventionCourseSessions.certificatePath, path), scopeFilter(access.scope, preventionCourseSessions.worksiteId)))
    .limit(1)
  return Boolean(row)
}

export type { PreventionCourseSession }
