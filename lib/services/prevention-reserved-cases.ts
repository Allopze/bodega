import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, notExists } from "drizzle-orm"
import { z } from "zod"
import { db, type Tx } from "@/db"
import { recordAudit } from "@/lib/audit"
import {
  preventionEvidenceUploads,
  preventionKarinChannelNotices,
  preventionReservedCaseMembers,
  preventionReservedCaseStepRecords,
  preventionReservedCaseSubjects,
  preventionReservedCases,
  preventionSensitiveAccessAudit,
  users,
  workers,
  worksites,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import {
  KARIN_MANUAL_CHANNELS,
  KARIN_NOTICE_MEDIUMS,
  KARIN_REPORT_KINDS,
  karinCaseStage,
  karinDeadlineInstants,
  karinSemesterOf,
  plainDay,
  type KarinChannel,
  type KarinStage,
  type KarinStep,
} from "@/lib/prevention/karin"
import { getUserIdsWithPermissionForWorksite } from "@/lib/services/notification-targeting"
import { notifyManyUser } from "@/lib/services/notification-create"
import { chileDayStartInstant, formatDate, todayInChile } from "@/lib/utils"
import {
  decryptPreventionPayload,
  encryptPreventionPayload,
} from "@/lib/security/prevention-field-encryption"
import type { RequestContext } from "@/lib/services/prevention-documents/utils"

const reservedCaseCreateSchema = z.object({
  worksiteId: z.string().min(1),
  category: z.enum(["ley_karin", "denuncia_reservada", "investigacion_interna"]),
  payload: z.record(z.string(), z.unknown()),
  memberUserIds: z.array(z.string().min(1)).max(20).default([]),
  subjectLinks: z.array(z.object({
    workerId: z.string().min(1),
    relationship: z.enum(["titular", "afectado", "denunciante", "denunciado", "testigo"]),
    purpose: z.string().trim().min(5).max(300),
  })).max(50).default([]),
})

function scopeAllows(scope: WorksiteScope, worksiteId: string) {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function hasAnyPermission(permissions: readonly string[]) {
  return permissions.includes("prevention:reserved_case:view")
    || permissions.includes("prevention:reserved_case:investigate")
}

function validatePurpose(purpose: string) {
  const normalized = purpose.trim()
  if (normalized.length < 3 || normalized.length > 300) throw new Error("Propósito de acceso reservado inválido.")
  return normalized
}

async function auditReservedAccess(args: {
  caseId: string
  worksiteId: string
  ctx: RequestContext
  purpose: string
  outcome: "granted" | "denied"
  reasonCode?: string
  action?: "read_reserved" | "create"
}) {
  await db.insert(preventionSensitiveAccessAudit).values({
    id: `psa-${nanoid()}`,
    domain: "reserved_case",
    entityId: args.caseId,
    worksiteId: args.worksiteId,
    actorUserId: args.ctx.userId,
    action: args.action ?? "read_reserved",
    purpose: args.purpose,
    outcome: args.outcome,
    reasonCode: args.reasonCode ?? null,
    ip: args.ctx.ip ?? null,
    userAgent: args.ctx.userAgent ?? null,
    createdAt: new Date().toISOString(),
  })
}

export async function createPreventionReservedCase(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
  /**
   * Se ejecuta DENTRO de la transacción de alta, antes de insertar. Sirve para
   * serializar y rechazar duplicados (p. ej. la investigación de un control de
   * alcohol): lanzar aquí deshace el alta completa.
   */
  guard?: (tx: Tx) => Promise<void>
}) {
  if (!args.permissions.includes("prevention:reserved_case:investigate")) {
    throw new Error("No tienes una asignación investigadora nominativa.")
  }
  const input = reservedCaseCreateSchema.parse(args.input)
  if (!scopeAllows(args.scope, input.worksiteId)) throw new Error("Caso no encontrado o fuera de alcance.")
  if (Buffer.byteLength(JSON.stringify(input.payload), "utf8") > 150_000) {
    throw new Error("El contenido reservado supera el máximo permitido.")
  }
  const memberIds = Array.from(new Set([args.ctx.userId, ...input.memberUserIds]))
  const subjectWorkerIds = Array.from(new Set(input.subjectLinks.map((link) => link.workerId)))
  const [memberRows, subjectWorkers] = await Promise.all([
    db.select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(and(eq(users.isActive, true), inArray(users.id, memberIds))),
    subjectWorkerIds.length
      ? db.select({ id: workers.id, worksiteId: workers.worksiteId, isActive: workers.isActive })
        .from(workers).where(inArray(workers.id, subjectWorkerIds))
      : [],
  ])
  const activeIds = new Set(memberRows.map((row) => row.id))
  if (memberIds.some((id) => !activeIds.has(id))) throw new Error("Uno o más miembros no existen o están inactivos.")
  const subjectWorkerMap = new Map(subjectWorkers.map((worker) => [worker.id, worker]))
  if (input.subjectLinks.some((link) => {
    const worker = subjectWorkerMap.get(link.workerId)
    return !worker?.isActive || worker.worksiteId !== input.worksiteId
  })) {
    throw new Error("Uno o más titulares no existen, están inactivos o pertenecen a otra faena.")
  }

  const id = `prc-${nanoid()}`
  const encrypted = encryptPreventionPayload(input.payload, `reserved:${id}`)
  const now = new Date().toISOString()
  const code = `RES-${now.slice(0, 4)}-${id.slice(-8).toUpperCase()}`
  return db.transaction(async (tx) => {
    if (args.guard) await args.guard(tx)
    const [created] = await tx.insert(preventionReservedCases).values({
      id,
      code,
      worksiteId: input.worksiteId,
      category: input.category,
      status: "abierto",
      ...encrypted,
      createdByUserId: args.ctx.userId,
      createdAt: now,
      updatedAt: now,
    }).returning()
    if (!created) throw new Error("No se pudo crear el caso reservado.")
    await tx.insert(preventionReservedCaseMembers).values(memberIds.map((userId) => ({
      caseId: id,
      userId,
      memberRole: userId === args.ctx.userId ? "investigador" : "revisor",
      purpose: "investigacion_asignada",
      assignedByUserId: args.ctx.userId,
      assignedAt: now,
    })))
    if (input.subjectLinks.length > 0) {
      await tx.insert(preventionReservedCaseSubjects).values(input.subjectLinks.map((link) => ({
        id: `prcs-${nanoid()}`,
        caseId: id,
        workerId: link.workerId,
        relationship: link.relationship,
        linkagePurpose: link.purpose,
        linkedByUserId: args.ctx.userId,
        linkedAt: now,
      }))).onConflictDoNothing()
    }
    await tx.insert(preventionSensitiveAccessAudit).values({
      id: `psa-${nanoid()}`,
      domain: "reserved_case",
      entityId: id,
      worksiteId: input.worksiteId,
      actorUserId: args.ctx.userId,
      action: "create",
      purpose: "creacion_caso_reservado",
      outcome: "granted",
      ip: args.ctx.ip ?? null,
      userAgent: args.ctx.userAgent ?? null,
      createdAt: now,
    })
    return { id: created.id, code: created.code, status: created.status, category: created.category }
  })
}

export async function getPreventionReservedCase<T = Record<string, unknown>>(args: {
  caseId: string
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
  purpose: string
  /** GK-1: suma la constancia escrita de cada etapa (descifrada); es parte del mismo acceso auditado. */
  includeStepNotes?: boolean
}) {
  const purpose = validatePurpose(args.purpose)
  const [reservedCase] = await db.select().from(preventionReservedCases)
    .where(eq(preventionReservedCases.id, args.caseId))
  if (!reservedCase) throw new Error("Caso no encontrado o fuera de alcance.")
  const permissionAndScope = hasAnyPermission(args.permissions) && scopeAllows(args.scope, reservedCase.worksiteId)
  const [membership] = permissionAndScope
    ? await db.select().from(preventionReservedCaseMembers).where(and(
        eq(preventionReservedCaseMembers.caseId, reservedCase.id),
        eq(preventionReservedCaseMembers.userId, args.ctx.userId),
        isNull(preventionReservedCaseMembers.removedAt),
      ))
    : []
  const allowed = permissionAndScope && Boolean(membership)
  if (!allowed) {
    await auditReservedAccess({
      caseId: reservedCase.id,
      worksiteId: reservedCase.worksiteId,
      ctx: args.ctx,
      purpose,
      outcome: "denied",
      reasonCode: "permission_scope_or_membership_denied",
    })
    throw new Error("Caso no encontrado o fuera de alcance.")
  }

  try {
    const payload = decryptPreventionPayload<T>({
      encryptedPayload: reservedCase.encryptedPayload,
      iv: reservedCase.iv,
      authTag: reservedCase.authTag,
      keyVersion: reservedCase.keyVersion,
    }, `reserved:${reservedCase.id}`)
    const stepNotes = args.includeStepNotes ? await readStepNotes(reservedCase.id) : undefined
    await auditReservedAccess({
      caseId: reservedCase.id,
      worksiteId: reservedCase.worksiteId,
      ctx: args.ctx,
      purpose,
      outcome: "granted",
    })
    return { id: reservedCase.id, code: reservedCase.code, category: reservedCase.category, status: reservedCase.status, payload, ...(stepNotes ? { stepNotes } : {}) }
  } catch (error) {
    await auditReservedAccess({
      caseId: reservedCase.id,
      worksiteId: reservedCase.worksiteId,
      ctx: args.ctx,
      purpose,
      outcome: "denied",
      reasonCode: "decryption_failed",
    })
    throw error
  }
}

export type ReservedCaseStepNote = {
  step: KarinStep
  stepDate: string
  dtIntakeNumber: string | null
  /** `null` cuando la etapa no exigía nota o la anuló una supresión. */
  note: string | null
  recordedAt: string
}

/** Constancia por etapa, descifrada. Sólo se llama desde un acceso ya autorizado y auditado. */
async function readStepNotes(caseId: string): Promise<ReservedCaseStepNote[]> {
  const rows = await db.select().from(preventionReservedCaseStepRecords)
    .where(eq(preventionReservedCaseStepRecords.caseId, caseId))
    .orderBy(asc(preventionReservedCaseStepRecords.recordedAt))
  return rows.map((row) => ({
    step: row.step as KarinStep,
    stepDate: row.stepDate,
    dtIntakeNumber: row.dtIntakeNumber,
    note: row.noteEncrypted && row.noteIv && row.noteAuthTag && row.noteKeyVersion
      ? decryptPreventionPayload<{ nota: string }>({
          encryptedPayload: row.noteEncrypted, iv: row.noteIv, authTag: row.noteAuthTag, keyVersion: row.noteKeyVersion,
        }, `reserved-step:${row.id}`).nota
      : null,
    recordedAt: row.recordedAt,
  }))
}

/* ══════════════════════════════════════════════════════════════════════════
 * Ley Karin (Tanda 2, GOB-07): denunciar, plazos, etapas y difusión de canales.
 *
 * Privacidad: lo único que se lee en claro son códigos, fechas y etapas. El
 * relato, los nombres y el tipo de denuncia viven en el contenido cifrado y
 * sólo los abre `getPreventionReservedCase` (miembro del caso + propósito +
 * auditoría). Nada de esto llega a títulos, avisos ni registros.
 * ══════════════════════════════════════════════════════════════════════════ */

export class ReservedCaseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ReservedCaseError"
  }
}

const NOT_FOUND = "Caso no encontrado o fuera de alcance."
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/

const reportContentSchema = z.object({
  worksiteId: z.string().min(1, "Elige la faena."),
  kind: z.enum(KARIN_REPORT_KINDS, { error: "Elige el tipo de denuncia." }),
  narrative: z.string().trim().min(20, "Cuenta lo ocurrido con algo más de detalle (mínimo 20 caracteres).").max(8000),
  reportedPerson: z.string().trim().max(300).optional(),
  witnesses: z.string().trim().max(1000).optional(),
})

const manualReportSchema = reportContentSchema.extend({
  channel: z.enum(KARIN_MANUAL_CHANNELS, { error: "Elige por qué medio llegó la denuncia." }),
  receivedOn: z.string().regex(PLAIN_DATE, "Indica la fecha de recepción."),
})

function reportPayload(input: z.infer<typeof reportContentSchema>) {
  return {
    origen: "denuncia",
    tipo: input.kind,
    relato: input.narrative,
    ...(input.reportedPerson ? { denunciado: input.reportedPerson } : {}),
    ...(input.witnesses ? { testigos: input.witnesses } : {}),
  }
}

async function assertActiveWorksite(client: typeof db | Tx, worksiteId: string) {
  const [worksite] = await client.select({ id: worksites.id, isActive: worksites.isActive })
    .from(worksites).where(eq(worksites.id, worksiteId))
  if (!worksite?.isActive) throw new ReservedCaseError("Elige una faena activa.")
}

type NewKarinCase = {
  worksiteId: string
  payload: Record<string, unknown>
  channel: KarinChannel
  receivedAt: string
  creatorUserId: string
  /**
   * Quién queda como actor en la auditoría de accesos. `null` para la denuncia
   * por formulario: esa auditoría la lee quien audita la privacidad sin ser
   * miembro del caso, y no debe poder saber quién denunció ni desde dónde. El
   * denunciante sigue en `created_by_user_id` (sólo para «Mis denuncias»).
   */
  auditActorUserId: string | null
  memberUserIds: string[]
  memberPurpose: string
  auditPurpose: string
  ctx: RequestContext
}

/** Crea el caso con sus plazos, miembros y auditoría en una transacción. */
async function insertKarinCase(input: NewKarinCase) {
  const id = `prc-${nanoid()}`
  const now = new Date().toISOString()
  const code = `RES-${todayInChile(new Date(now)).slice(0, 4)}-${id.slice(-8).toUpperCase()}`
  const encrypted = encryptPreventionPayload(input.payload, `reserved:${id}`)
  const deadlines = karinDeadlineInstants(plainDay(input.receivedAt))
  await db.transaction(async (tx) => {
    await tx.insert(preventionReservedCases).values({
      id,
      code,
      worksiteId: input.worksiteId,
      category: "ley_karin",
      status: "abierto",
      ...encrypted,
      receivedAt: input.receivedAt,
      channel: input.channel,
      ...deadlines,
      createdByUserId: input.creatorUserId,
      createdAt: now,
      updatedAt: now,
    })
    if (input.memberUserIds.length > 0) {
      await tx.insert(preventionReservedCaseMembers).values(input.memberUserIds.map((userId) => ({
        caseId: id,
        userId,
        memberRole: "investigador",
        purpose: input.memberPurpose,
        assignedByUserId: input.creatorUserId,
        assignedAt: now,
      })))
    }
    await tx.insert(preventionSensitiveAccessAudit).values({
      id: `psa-${nanoid()}`,
      domain: "reserved_case",
      entityId: id,
      worksiteId: input.worksiteId,
      actorUserId: input.auditActorUserId,
      action: "create",
      purpose: input.auditPurpose,
      outcome: "granted",
      // Sin actor tampoco IP ni navegador: identificarían al denunciante igual.
      ip: input.auditActorUserId ? input.ctx.ip ?? null : null,
      userAgent: input.auditActorUserId ? input.ctx.userAgent ?? null : null,
      createdAt: now,
    })
  })
  return { id, code, derivationDueAt: deadlines.derivationDueAt }
}

/**
 * Aviso sin contenido: el código del caso, el plazo de 3 días para derivar a la
 * Inspección del Trabajo y a dónde ir. Llega a quienes pueden investigar el
 * caso (los miembros), no a quien sólo gestiona privacidad.
 */
async function notifyNewReservedCase(memberUserIds: string[], caseId: string, code: string, derivationDueAt: string) {
  if (memberUserIds.length === 0) return
  await notifyManyUser(memberUserIds, {
    type: "system_alert",
    title: `Nueva denuncia reservada ${code}`,
    body: `Plazo para derivar a la Inspección del Trabajo: ${formatDate(plainDay(derivationDueAt))}. Abre el caso en Casos reservados para registrar la derivación o iniciar la investigación.`,
    entityType: "prevention_reserved_case",
    entityId: caseId,
    entityHref: `/prevencion/casos-reservados/${caseId}`,
    dedupeKey: `reserved-case-new:${caseId}`,
  })
}

/**
 * Un caso sin miembros activos: nadie puede leerlo ni derivarlo y el plazo de 3
 * días corre. Se avisa a quien gestiona solicitudes de privacidad, sin ningún
 * dato del caso (ni la faena): sólo el código. Un fallo del aviso no deshace la
 * denuncia, que ya quedó guardada.
 */
async function notifyOrphanReservedCase(worksiteId: string, caseId: string, code: string) {
  try {
    const managers = await getUserIdsWithPermissionForWorksite("prevention:privacy:manage_requests", worksiteId)
    if (managers.length === 0) return
    await notifyManyUser(managers, {
      type: "system_alert",
      title: `Denuncia reservada ${code} sin investigador`,
      body: "Hay una denuncia reservada que nadie puede abrir todavía. Designa a una persona con permiso de investigar en esa faena: ella debe asumir el caso.",
      entityType: "prevention_reserved_case",
      entityId: caseId,
      entityHref: "/prevencion/casos-reservados",
      dedupeKey: `reserved-case-orphan:${caseId}`,
    })
  } catch {
    // El caso ya existe y aparece en la lista de casos sin investigador.
  }
}

/**
 * Denuncia por el formulario. Cualquier persona con `prevention:reserved_case:report`
 * puede denunciar en CUALQUIER faena activa: denunciar no depende del alcance.
 * Los miembros son quienes tienen hoy `investigate` en esa faena; quien denuncia
 * queda como `createdByUserId` y NO es miembro (no puede abrir el contenido).
 */
export async function reportReservedCase(args: {
  input: unknown
  ctx: RequestContext
  permissions: readonly string[]
}) {
  if (!args.permissions.includes("prevention:reserved_case:report")
    && !args.permissions.includes("prevention:reserved_case:investigate")) {
    throw new ReservedCaseError("No tienes permiso para denunciar.")
  }
  const input = reportContentSchema.parse(args.input)
  await assertActiveWorksite(db, input.worksiteId)
  const investigators = (await getUserIdsWithPermissionForWorksite("prevention:reserved_case:investigate", input.worksiteId))
    .filter((userId) => userId !== args.ctx.userId)
  const created = await insertKarinCase({
    worksiteId: input.worksiteId,
    payload: reportPayload(input),
    channel: "formulario",
    receivedAt: new Date().toISOString(),
    creatorUserId: args.ctx.userId,
    auditActorUserId: null,
    memberUserIds: investigators,
    memberPurpose: "denuncia_recibida",
    auditPurpose: "denuncia_formulario",
    ctx: args.ctx,
  })
  await notifyNewReservedCase(investigators, created.id, created.code, created.derivationDueAt)
  if (investigators.length === 0) await notifyOrphanReservedCase(input.worksiteId, created.id, created.code)
  return { id: created.id, code: created.code, noRecipients: investigators.length === 0 }
}

/**
 * «Registrar denuncia recibida» por otro canal (presencial, correo, teléfono).
 * La hace quien investiga: queda como miembro, igual que quienes ya tienen
 * `investigate` en la faena. La fecha de recepción es editable (≤ hoy).
 */
export async function registerReceivedReservedCase(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  if (!args.permissions.includes("prevention:reserved_case:investigate")) {
    throw new ReservedCaseError("No tienes una asignación investigadora nominativa.")
  }
  const input = manualReportSchema.parse(args.input)
  if (!scopeAllows(args.scope, input.worksiteId)) throw new ReservedCaseError(NOT_FOUND)
  if (input.receivedOn > todayInChile()) throw new ReservedCaseError("La fecha de recepción no puede ser futura.")
  await assertActiveWorksite(db, input.worksiteId)
  const others = (await getUserIdsWithPermissionForWorksite("prevention:reserved_case:investigate", input.worksiteId))
    .filter((userId) => userId !== args.ctx.userId)
  const members = [args.ctx.userId, ...others]
  const created = await insertKarinCase({
    worksiteId: input.worksiteId,
    payload: { ...reportPayload(input), canal: input.channel },
    channel: input.channel,
    receivedAt: chileDayStartInstant(input.receivedOn),
    creatorUserId: args.ctx.userId,
    // La registra quien investiga (miembro del caso), no un denunciante.
    auditActorUserId: args.ctx.userId,
    memberUserIds: members,
    memberPurpose: "denuncia_registrada",
    auditPurpose: "denuncia_registrada_manual",
    ctx: args.ctx,
  })
  await notifyNewReservedCase(others, created.id, created.code, created.derivationDueAt)
  return { id: created.id, code: created.code }
}

export type ReservedCaseListRow = {
  id: string
  code: string
  worksiteId: string
  worksiteName: string
  category: string
  status: string
  stage: KarinStage
  channel: string | null
  receivedAt: string | null
  createdAt: string
  derivationDueAt: string | null
  investigationDueAt: string | null
  derivedToDtAt: string | null
  investigationStartedAt: string | null
  reportSentToDtAt: string | null
  protectiveMeasuresAt: string | null
  closedAt: string | null
}

const listColumns = {
  id: preventionReservedCases.id,
  code: preventionReservedCases.code,
  worksiteId: preventionReservedCases.worksiteId,
  worksiteName: worksites.name,
  category: preventionReservedCases.category,
  status: preventionReservedCases.status,
  channel: preventionReservedCases.channel,
  receivedAt: preventionReservedCases.receivedAt,
  createdAt: preventionReservedCases.createdAt,
  derivationDueAt: preventionReservedCases.derivationDueAt,
  investigationDueAt: preventionReservedCases.investigationDueAt,
  derivedToDtAt: preventionReservedCases.derivedToDtAt,
  investigationStartedAt: preventionReservedCases.investigationStartedAt,
  reportSentToDtAt: preventionReservedCases.reportSentToDtAt,
  protectiveMeasuresAt: preventionReservedCases.protectiveMeasuresAt,
  closedAt: preventionReservedCases.closedAt,
}

function toListRow<T extends Omit<ReservedCaseListRow, "stage">>(row: T): T & { stage: KarinStage } {
  return { ...row, stage: karinCaseStage(row) }
}

/**
 * Los casos de los que quien consulta es miembro, dentro de su alcance. Mismo
 * criterio que `getPreventionReservedCase`: permiso + alcance + membresía. Sólo
 * metadatos: ni relato, ni nombres, ni tipo de denuncia.
 */
export async function listReservedCasesForMember(args: {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<ReservedCaseListRow[]> {
  if (!hasAnyPermission(args.permissions) || args.scope.mode === "none") return []
  const rows = await db.select(listColumns)
    .from(preventionReservedCases)
    .innerJoin(preventionReservedCaseMembers, and(
      eq(preventionReservedCaseMembers.caseId, preventionReservedCases.id),
      eq(preventionReservedCaseMembers.userId, args.userId),
      isNull(preventionReservedCaseMembers.removedAt),
    ))
    .innerJoin(worksites, eq(worksites.id, preventionReservedCases.worksiteId))
    .where(args.scope.mode === "some" ? inArray(preventionReservedCases.worksiteId, args.scope.ids) : undefined)
    .orderBy(desc(preventionReservedCases.createdAt))
  return rows.map(toListRow)
}

export type MyReservedReport = {
  id: string
  code: string
  receivedAt: string | null
  stage: KarinStage
  /** Etapas ya cumplidas con su fecha (GK-2, D46); sin notas ni nombres. */
  milestones: Array<{ label: string; date: string }>
  /** N.º con que la Dirección del Trabajo acusó el ingreso, si se registró. */
  dtIntakeNumber: string | null
}

/**
 * «Mis denuncias»: código, recepción, etapa, fechas de cada etapa y n.º de ingreso
 * a la DT. Nada del contenido, de las notas ni de casos ajenos.
 */
export async function listMyReservedReports(userId: string): Promise<MyReservedReport[]> {
  const rows = await db.select({
    id: preventionReservedCases.id,
    code: preventionReservedCases.code,
    receivedAt: preventionReservedCases.receivedAt,
    status: preventionReservedCases.status,
    derivedToDtAt: preventionReservedCases.derivedToDtAt,
    investigationStartedAt: preventionReservedCases.investigationStartedAt,
    protectiveMeasuresAt: preventionReservedCases.protectiveMeasuresAt,
    reportSentToDtAt: preventionReservedCases.reportSentToDtAt,
    closedAt: preventionReservedCases.closedAt,
  }).from(preventionReservedCases)
    .where(and(
      eq(preventionReservedCases.createdByUserId, userId),
      eq(preventionReservedCases.channel, "formulario"),
      eq(preventionReservedCases.category, "ley_karin"),
    ))
    .orderBy(desc(preventionReservedCases.createdAt))
  const intake = rows.length
    ? await db.select({
        caseId: preventionReservedCaseStepRecords.caseId,
        number: preventionReservedCaseStepRecords.dtIntakeNumber,
      }).from(preventionReservedCaseStepRecords).where(and(
        inArray(preventionReservedCaseStepRecords.caseId, rows.map((row) => row.id)),
        isNotNull(preventionReservedCaseStepRecords.dtIntakeNumber),
      )).orderBy(asc(preventionReservedCaseStepRecords.recordedAt))
    : []
  // El más reciente de cada caso (informe a la DT si lo hay; si no, el de la derivación).
  const intakeByCase = new Map(intake.map((entry) => [entry.caseId, entry.number]))
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    receivedAt: row.receivedAt,
    stage: karinCaseStage(row),
    milestones: ([
      ["Recibida", row.receivedAt],
      ["Derivada a la Inspección del Trabajo", row.derivedToDtAt],
      ["Investigación interna iniciada", row.investigationStartedAt],
      ["Medidas de resguardo", row.protectiveMeasuresAt],
      ["Informe enviado a la DT", row.reportSentToDtAt],
      ["Cerrada", row.closedAt],
    ] as const).flatMap(([label, date]) => (date ? [{ label, date }] : [])),
    dtIntakeNumber: intakeByCase.get(row.id) ?? null,
  }))
}

/** Metadatos de un caso para su pantalla: sin contenido cifrado. Exige permiso, alcance y membresía. */
export async function getReservedCaseSummary(args: {
  caseId: string
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<ReservedCaseListRow | null> {
  if (!hasAnyPermission(args.permissions)) return null
  const [row] = await db.select(listColumns)
    .from(preventionReservedCases)
    .innerJoin(preventionReservedCaseMembers, and(
      eq(preventionReservedCaseMembers.caseId, preventionReservedCases.id),
      eq(preventionReservedCaseMembers.userId, args.userId),
      isNull(preventionReservedCaseMembers.removedAt),
    ))
    .innerJoin(worksites, eq(worksites.id, preventionReservedCases.worksiteId))
    .where(eq(preventionReservedCases.id, args.caseId))
  if (!row || !scopeAllows(args.scope, row.worksiteId)) return null
  return toListRow(row)
}

const STEP_NOTE_MIN = 10
/** Nota de la etapa: obligatoria en medidas, informe y cierre; opcional en el resto. */
const requiredNote = z.string().trim().min(STEP_NOTE_MIN, `Escribe qué se hizo (mínimo ${STEP_NOTE_MIN} caracteres).`).max(4000)
const optionalNote = z.string().trim().max(4000).optional()
/**
 * N.º con que la Dirección del Trabajo acusó el ingreso: dato del trámite, no de
 * personas. Queda en claro (lo lee quien denunció), así que sólo admite un folio
 * —letras, dígitos, punto, guion y barra, con al menos un dígito—: un nombre o un
 * dato del caso tecleado ahí escaparía del cifrado que sí cubre la nota.
 */
const DT_INTAKE_NUMBER = /^(?=.*\d)[A-Za-z0-9./-]{3,60}$/
const dtIntakeNumber = z.string().trim()
  .refine((value) => value === "" || DT_INTAKE_NUMBER.test(value), "Escribe sólo el número del acuse (letras, dígitos, punto, guion o barra).")
  .optional()
const stepBase = {
  caseId: z.string().min(1),
  /** Fecha del hecho (≤ hoy). `inicio_investigacion` no la guarda: sólo cambia la etapa. */
  date: z.string().regex(PLAIN_DATE, "Indica la fecha."),
}
const stepInputSchema = z.discriminatedUnion("step", [
  z.object({ ...stepBase, step: z.literal("derivacion_it"), note: optionalNote, dtIntakeNumber }),
  z.object({ ...stepBase, step: z.literal("inicio_investigacion"), note: optionalNote }),
  z.object({ ...stepBase, step: z.literal("medidas_resguardo"), note: requiredNote }),
  z.object({ ...stepBase, step: z.literal("informe_dt"), note: requiredNote, dtIntakeNumber }),
  z.object({ ...stepBase, step: z.literal("cierre"), note: requiredNote }),
])

/**
 * Registra una etapa del caso: derivación a la IT, inicio de la investigación
 * interna, medidas de resguardo, envío del informe a la DT o cierre. Cada una
 * con su fecha (≤ hoy) y una fila de auditoría, en la misma transacción.
 */
export async function recordReservedCaseStep(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  if (!args.permissions.includes("prevention:reserved_case:investigate")) {
    throw new ReservedCaseError("No tienes una asignación investigadora nominativa.")
  }
  const input = stepInputSchema.parse(args.input)
  const today = todayInChile()
  if (input.date > today) throw new ReservedCaseError("La fecha no puede ser futura.")

  const result = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(preventionReservedCases)
      .where(eq(preventionReservedCases.id, input.caseId)).for("update")
    const [membership] = row && scopeAllows(args.scope, row.worksiteId)
      ? await tx.select().from(preventionReservedCaseMembers).where(and(
          eq(preventionReservedCaseMembers.caseId, row.id),
          eq(preventionReservedCaseMembers.userId, args.ctx.userId),
          eq(preventionReservedCaseMembers.memberRole, "investigador"),
          isNull(preventionReservedCaseMembers.removedAt),
        ))
      : []
    if (!row || !membership) {
      if (row) {
        await tx.insert(preventionSensitiveAccessAudit).values({
          id: `psa-${nanoid()}`, domain: "reserved_case", entityId: row.id, worksiteId: row.worksiteId,
          actorUserId: args.ctx.userId, action: "update", purpose: `etapa_${input.step}`, outcome: "denied",
          reasonCode: "permission_scope_or_membership_denied", ip: args.ctx.ip ?? null, userAgent: args.ctx.userAgent ?? null,
          createdAt: new Date().toISOString(),
        })
      }
      // No se lanza aquí: el rechazo revertiría la fila de auditoría que acaba de quedar.
      return { denied: true as const }
    }

    const stage = karinCaseStage(row)
    if (stage === "cerrada") throw new ReservedCaseError("El caso ya está cerrado.")
    const isKarin = row.category === "ley_karin"
    if (!isKarin && input.step !== "cierre") throw new ReservedCaseError("Esta etapa sólo aplica a las denuncias de Ley Karin.")
    if (row.receivedAt && input.date < plainDay(row.receivedAt)) {
      throw new ReservedCaseError("La fecha no puede ser anterior a la recepción de la denuncia.")
    }

    const at = chileDayStartInstant(input.date)
    const now = new Date().toISOString()
    let patch: Partial<typeof preventionReservedCases.$inferInsert>
    switch (input.step) {
      case "derivacion_it":
        if (row.derivedToDtAt) throw new ReservedCaseError("La derivación a la Inspección del Trabajo ya está registrada.")
        if (row.status === "en_investigacion") throw new ReservedCaseError("La denuncia ya se investiga internamente: no se deriva a la Inspección del Trabajo.")
        patch = { derivedToDtAt: at }
        break
      case "inicio_investigacion":
        if (row.derivedToDtAt) throw new ReservedCaseError("La denuncia se derivó a la Inspección del Trabajo: no se investiga internamente.")
        if (row.status === "en_investigacion") throw new ReservedCaseError("La investigación interna ya está iniciada.")
        patch = { status: "en_investigacion", investigationStartedAt: at }
        break
      case "medidas_resguardo":
        if (row.protectiveMeasuresAt) throw new ReservedCaseError("Las medidas de resguardo ya están registradas.")
        patch = { protectiveMeasuresAt: at }
        break
      case "informe_dt":
        if (row.status !== "en_investigacion") throw new ReservedCaseError("Primero registra el inicio de la investigación interna.")
        if (row.reportSentToDtAt) throw new ReservedCaseError("El envío del informe a la DT ya está registrado.")
        patch = { reportSentToDtAt: at }
        break
      case "cierre":
        if (isKarin && !row.derivedToDtAt && !row.reportSentToDtAt) {
          throw new ReservedCaseError("Antes de cerrar registra la derivación a la Inspección del Trabajo o el envío del informe a la DT.")
        }
        patch = { status: "cerrado", closedAt: at }
        break
    }

    await tx.update(preventionReservedCases).set({ ...patch, updatedAt: now }).where(eq(preventionReservedCases.id, row.id))
    // GK-1: constancia escrita de la etapa (la nota va cifrada; vive aparte del relato).
    const recordId = `prcsr-${nanoid()}`
    const note = input.note?.trim()
    const encryptedNote = note ? encryptPreventionPayload({ nota: note }, `reserved-step:${recordId}`) : null
    await tx.insert(preventionReservedCaseStepRecords).values({
      id: recordId,
      caseId: row.id,
      step: input.step,
      stepDate: input.date,
      dtIntakeNumber: ("dtIntakeNumber" in input ? input.dtIntakeNumber : undefined) || null,
      noteEncrypted: encryptedNote?.encryptedPayload ?? null,
      noteIv: encryptedNote?.iv ?? null,
      noteAuthTag: encryptedNote?.authTag ?? null,
      noteKeyVersion: encryptedNote?.keyVersion ?? null,
      recordedByUserId: args.ctx.userId,
      recordedAt: now,
    })
    await tx.insert(preventionSensitiveAccessAudit).values({
      id: `psa-${nanoid()}`, domain: "reserved_case", entityId: row.id, worksiteId: row.worksiteId,
      actorUserId: args.ctx.userId, action: "update", purpose: `etapa_${input.step}:${input.date}`, outcome: "granted",
      ip: args.ctx.ip ?? null, userAgent: args.ctx.userAgent ?? null, createdAt: now,
    })
    return { denied: false as const, id: row.id, step: input.step as KarinStep }
  })
  if (result.denied) throw new ReservedCaseError(NOT_FOUND)
  return { id: result.id, step: result.step }
}

/* ── Asumir un caso huérfano y retirar a un miembro (conflicto de interés) ── */

const PRIVACY_MANAGE = "prevention:privacy:manage_requests"

export type OrphanReservedCase = {
  id: string
  code: string
  worksiteName: string
  category: string
  receivedAt: string | null
  createdAt: string
}

/**
 * Casos abiertos sin ningún miembro activo, en las faenas de quien investiga.
 * Sólo metadatos (código, faena, categoría, fecha): sin relato ni nombres.
 * Quedan fuera los que esta persona denunció y aquellos de los que fue retirada.
 */
export async function listOrphanReservedCases(args: {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<OrphanReservedCase[]> {
  if (!args.permissions.includes("prevention:reserved_case:investigate") || args.scope.mode === "none") return []
  const members = preventionReservedCaseMembers
  return db.select({
    id: preventionReservedCases.id,
    code: preventionReservedCases.code,
    worksiteName: worksites.name,
    category: preventionReservedCases.category,
    receivedAt: preventionReservedCases.receivedAt,
    createdAt: preventionReservedCases.createdAt,
  }).from(preventionReservedCases)
    .innerJoin(worksites, eq(worksites.id, preventionReservedCases.worksiteId))
    .where(and(
      ne(preventionReservedCases.status, "cerrado"),
      ne(preventionReservedCases.createdByUserId, args.userId),
      args.scope.mode === "some" ? inArray(preventionReservedCases.worksiteId, args.scope.ids) : undefined,
      notExists(db.select({ one: members.caseId }).from(members)
        .where(and(eq(members.caseId, preventionReservedCases.id), isNull(members.removedAt)))),
      notExists(db.select({ one: members.caseId }).from(members)
        .where(and(eq(members.caseId, preventionReservedCases.id), eq(members.userId, args.userId), isNotNull(members.removedAt)))),
    ))
    .orderBy(asc(preventionReservedCases.createdAt))
}

/**
 * «Asumir caso»: quien tiene `investigate` en la faena se designa investigador de
 * un caso que no tiene ningún miembro activo. Nunca quien denunció ni quien ya
 * fue retirado de ese caso. Queda en la auditoría de accesos sensibles.
 */
export async function assumeReservedCase(args: {
  caseId: string
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  if (!args.permissions.includes("prevention:reserved_case:investigate")) {
    throw new ReservedCaseError("No tienes una asignación investigadora nominativa.")
  }
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(preventionReservedCases)
      .where(eq(preventionReservedCases.id, args.caseId)).for("update")
    if (!row || !scopeAllows(args.scope, row.worksiteId)) throw new ReservedCaseError(NOT_FOUND)
    if (row.status === "cerrado") throw new ReservedCaseError("El caso ya está cerrado.")
    const memberRows = await tx.select({
      userId: preventionReservedCaseMembers.userId,
      removedAt: preventionReservedCaseMembers.removedAt,
    }).from(preventionReservedCaseMembers).where(eq(preventionReservedCaseMembers.caseId, row.id))
    if (memberRows.some((member) => member.removedAt === null)) {
      throw new ReservedCaseError("El caso ya tiene investigadores designados.")
    }
    if (row.createdByUserId === args.ctx.userId
      || memberRows.some((member) => member.userId === args.ctx.userId)) {
      throw new ReservedCaseError("No puedes asumir este caso.")
    }
    const now = new Date().toISOString()
    await tx.insert(preventionReservedCaseMembers).values({
      caseId: row.id,
      userId: args.ctx.userId,
      memberRole: "investigador",
      purpose: "caso_asumido",
      assignedByUserId: args.ctx.userId,
      assignedAt: now,
    })
    await tx.insert(preventionSensitiveAccessAudit).values({
      id: `psa-${nanoid()}`, domain: "reserved_case", entityId: row.id, worksiteId: row.worksiteId,
      actorUserId: args.ctx.userId, action: "update", purpose: "asumir_caso", outcome: "granted",
      ip: args.ctx.ip ?? null, userAgent: args.ctx.userAgent ?? null, createdAt: now,
    })
    return { id: row.id, code: row.code }
  })
}

export type ReservedCaseAssignmentRow = {
  id: string
  code: string
  worksiteName: string
  category: string
  receivedAt: string | null
  members: Array<{ userId: string; name: string; role: string }>
}

/**
 * Para quien gestiona solicitudes de privacidad: los casos abiertos de su
 * alcance con las personas designadas (nombre y rol, sin contenido), para poder
 * retirar a quien tiene un conflicto de interés.
 */
export async function listReservedCaseAssignments(args: {
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<ReservedCaseAssignmentRow[]> {
  if (!args.permissions.includes(PRIVACY_MANAGE) || args.scope.mode === "none") return []
  const cases = await db.select({
    id: preventionReservedCases.id,
    code: preventionReservedCases.code,
    worksiteName: worksites.name,
    category: preventionReservedCases.category,
    receivedAt: preventionReservedCases.receivedAt,
  }).from(preventionReservedCases)
    .innerJoin(worksites, eq(worksites.id, preventionReservedCases.worksiteId))
    .where(and(
      ne(preventionReservedCases.status, "cerrado"),
      args.scope.mode === "some" ? inArray(preventionReservedCases.worksiteId, args.scope.ids) : undefined,
    ))
    .orderBy(desc(preventionReservedCases.createdAt))
  if (cases.length === 0) return []
  const memberRows = await db.select({
    caseId: preventionReservedCaseMembers.caseId,
    userId: preventionReservedCaseMembers.userId,
    role: preventionReservedCaseMembers.memberRole,
    name: users.name,
  }).from(preventionReservedCaseMembers)
    .innerJoin(users, eq(users.id, preventionReservedCaseMembers.userId))
    .where(and(
      inArray(preventionReservedCaseMembers.caseId, cases.map((row) => row.id)),
      isNull(preventionReservedCaseMembers.removedAt),
    ))
  return cases.map((row) => ({
    ...row,
    members: memberRows.filter((member) => member.caseId === row.id)
      .map(({ userId, name, role }) => ({ userId, name, role })),
  }))
}

const removeMemberSchema = z.object({
  caseId: z.string().min(1),
  userId: z.string().min(1),
  reason: z.string().trim().min(5, "Explica el motivo (mínimo 5 caracteres).").max(500),
})

/**
 * «Retirar del caso»: sólo quien gestiona solicitudes de privacidad. La fila del
 * miembro se conserva con quién, cuándo y por qué; pierde el acceso de
 * inmediato y no puede volver con «Asumir caso». Si el caso queda sin miembros,
 * se avisa a quienes gestionan privacidad.
 */
export async function removeReservedCaseMember(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  if (!args.permissions.includes(PRIVACY_MANAGE)) {
    throw new ReservedCaseError("No tienes permiso para retirar a una persona de un caso.")
  }
  const input = removeMemberSchema.parse(args.input)
  const result = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(preventionReservedCases)
      .where(eq(preventionReservedCases.id, input.caseId)).for("update")
    if (!row || !scopeAllows(args.scope, row.worksiteId)) throw new ReservedCaseError(NOT_FOUND)
    const now = new Date().toISOString()
    const removed = await tx.update(preventionReservedCaseMembers).set({
      removedAt: now,
      removedByUserId: args.ctx.userId,
      removalReason: input.reason,
    }).where(and(
      eq(preventionReservedCaseMembers.caseId, row.id),
      eq(preventionReservedCaseMembers.userId, input.userId),
      isNull(preventionReservedCaseMembers.removedAt),
    )).returning({ userId: preventionReservedCaseMembers.userId })
    if (removed.length === 0) throw new ReservedCaseError("Esa persona no es miembro activo del caso.")
    const remaining = await tx.select({ userId: preventionReservedCaseMembers.userId })
      .from(preventionReservedCaseMembers)
      .where(and(eq(preventionReservedCaseMembers.caseId, row.id), isNull(preventionReservedCaseMembers.removedAt)))
    await tx.insert(preventionSensitiveAccessAudit).values({
      id: `psa-${nanoid()}`, domain: "reserved_case", entityId: row.id, worksiteId: row.worksiteId,
      actorUserId: args.ctx.userId, action: "update", purpose: `retiro_miembro:${input.userId}`, outcome: "granted",
      ip: args.ctx.ip ?? null, userAgent: args.ctx.userAgent ?? null, createdAt: now,
    })
    return { id: row.id, code: row.code, worksiteId: row.worksiteId, orphan: remaining.length === 0 }
  })
  if (result.orphan) await notifyOrphanReservedCase(result.worksiteId, result.id, result.code)
  return { id: result.id, code: result.code, orphan: result.orphan }
}

/* ── Difusión semestral de los canales de denuncia (art. 211-A CT) ────────── */

export type KarinChannelNotice = typeof preventionKarinChannelNotices.$inferSelect

/** Quien puede registrar y ver la difusión de canales: investiga casos o gestiona solicitudes de privacidad. */
export function canManageKarinNotices(permissions: readonly string[]): boolean {
  return permissions.includes("prevention:reserved_case:investigate")
    || permissions.includes("prevention:privacy:manage_requests")
}

export async function listKarinChannelNotices(limit = 8): Promise<KarinChannelNotice[]> {
  return db.select().from(preventionKarinChannelNotices)
    .orderBy(desc(preventionKarinChannelNotices.period)).limit(limit)
}

const noticeSchema = z.object({
  noticedOn: z.string().regex(PLAIN_DATE, "Indica la fecha de la difusión."),
  medium: z.enum(KARIN_NOTICE_MEDIUMS, { error: "Elige el medio." }),
  evidencePath: z.string().regex(/^storage\/karin-evidence\/[A-Za-z0-9_.-]+$/, "Sube el respaldo de la difusión."),
  notes: z.string().trim().max(1000).optional(),
})

/**
 * Registra la difusión de los canales de denuncia. El semestre sale de la fecha
 * indicada y hay una sola fila por semestre. El respaldo debe ser un archivo
 * del dominio `karin` subido por quien registra y no usado antes.
 */
export async function recordKarinChannelNotice(args: {
  input: unknown
  userId: string
  permissions: readonly string[]
}) {
  if (!canManageKarinNotices(args.permissions)) throw new ReservedCaseError("No tienes permiso para registrar la difusión de canales.")
  const input = noticeSchema.parse(args.input)
  if (input.noticedOn > todayInChile()) throw new ReservedCaseError("La fecha de la difusión no puede ser futura.")
  const { period } = karinSemesterOf(input.noticedOn)
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: preventionKarinChannelNotices.id }).from(preventionKarinChannelNotices)
      .where(eq(preventionKarinChannelNotices.period, period))
    if (existing) throw new ReservedCaseError(`La difusión del semestre ${period} ya está registrada.`)
    const [upload] = await tx.select().from(preventionEvidenceUploads)
      .where(eq(preventionEvidenceUploads.path, input.evidencePath)).for("update")
    if (!upload || upload.domain !== "karin" || upload.uploadedByUserId !== args.userId) {
      throw new ReservedCaseError("El respaldo debe ser un archivo subido por ti desde este formulario.")
    }
    const [reused] = await tx.select({ id: preventionKarinChannelNotices.id }).from(preventionKarinChannelNotices)
      .where(eq(preventionKarinChannelNotices.evidencePath, input.evidencePath))
    if (reused) throw new ReservedCaseError("Ese archivo ya respalda otra difusión.")
    const now = new Date().toISOString()
    const [created] = await tx.insert(preventionKarinChannelNotices).values({
      id: `kcn-${nanoid()}`,
      period,
      noticedOn: input.noticedOn,
      medium: input.medium,
      evidencePath: input.evidencePath,
      notes: input.notes || null,
      createdByUserId: args.userId,
      createdAt: now,
    }).returning()
    await recordAudit({
      userId: args.userId,
      action: "create",
      entityType: "prevention_karin_channel_notice",
      entityId: created!.id,
      entityCode: period,
      newState: { period, noticedOn: input.noticedOn, medium: input.medium },
    }, tx)
    return created!
  })
}

/* El respaldo no se «reclama» (`claimPreventionEvidenceUpload`): esa marca exige una faena y la difusión es un acto de la empresa. */

/** ¿El archivo es el respaldo de alguna difusión? La descarga lo exige además de `canManageKarinNotices`. */
export async function isKarinNoticeEvidence(path: string): Promise<boolean> {
  const [row] = await db.select({ id: preventionKarinChannelNotices.id }).from(preventionKarinChannelNotices)
    .where(eq(preventionKarinChannelNotices.evidencePath, path))
    .limit(1)
  return Boolean(row)
}
