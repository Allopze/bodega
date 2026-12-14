import { and, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { db } from "@/db"
import { fuelVehicles, mantSyncRejections, mantWorkOrders, mantRecords, mantPartsNotes, users, worksites } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { MANT_APP_PATH } from "@/lib/mantencion/app-links"
import {
  isRecordableRejection, peekSyncPayload, syncRejectionTitle, SYNC_REJECTION_KINDS, type SyncPayloadPeek, type SyncRejectionKind, type SyncRejectionRow,
} from "@/lib/mantencion/sync-rejections"
import { notifyAfterCommit, notifyManyUser } from "@/lib/services/notification-create"
import { resolveAppConnections } from "@/lib/services/notification-channels"
import { notifyHandoff } from "@/lib/services/notification-handoff"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import { todayInChile } from "@/lib/utils"
import { workOrderVisibility } from "./work-orders/access"
import type { MantViewer } from "./access"
import type { SyncContext } from "./sync-auth"

/**
 * Bitácora de lo que la sincronización de la app del mecánico rechazó (MEC-REJ-1, F8): ver `mantSyncRejections`.
 *
 * Quien rechaza es cada handler de `/api/mantencion/sync/*`, y todos pasan su respuesta por `logSyncRejection`: si es un rechazo
 * definitivo (`isRecordableRejection`), lo guarda y avisa; si no, la devuelve intacta. Guardarlo NUNCA cambia lo que el teléfono
 * recibe: un fallo al guardar o avisar queda en el log y la respuesta sale igual.
 *
 * Quién se entera, DESPUÉS de guardar y con `dedupeKey` por persona, clase, destino y día de Chile (`noticeKey`): una app desactualizada
 * que ve rechazados cincuenta envíos de la cola no manda cincuenta correos a la jefatura, y quien manda basura no la inunda. La lista
 * de la jefatura sí trae cada envío:
 * - quien lo mandó: su aviso abre la app (`notifyHandoff`); el teléfono ya lo muestra «Rechazado», pero puede que no lo esté mirando;
 * - quien asigna OT en la faena del destino (`ot_manage`, la misma regla de su fila de «Mis pendientes» y de la OT que no avanza).
 *   Si quien envió es el único titular local, el aviso sube al nivel global (se le saca ANTES de elegir nivel).
 */

const DETAIL_MAX = 240

function clip(text: string): string {
  const clean = text.replace(/\s+/gu, " ").trim()
  return clean.length > DETAIL_MAX ? `${clean.slice(0, DETAIL_MAX - 1)}…` : clean
}

interface Scope {
  worksiteId: string | null
  vehicleId: string | null
  workOrderId: string | null
  /** «KA-135 · Camión», para el aviso. */
  equipment: string | null
  workOrderFolio: string | null
}

const equipmentOf = (code: string | null, plate: string | null, type: string | null) => [code || plate, type].filter(Boolean).join(" · ") || null

/** Quien envió, con lo que decide qué destinos del cuerpo valen para él: el resto del cuerpo no manda sobre la faena de la fila. */
export interface RejectionAuthor {
  userId: string
  worksiteIds: readonly string[]
  isGlobal: boolean
}

/**
 * El destino del envío, leído de la base: la OT (su faena y su equipo), la nota, el registro o el equipo que dice el cuerpo. El cuerpo
 * es del teléfono y no manda sobre a QUÉ faena llega el aviso ni dónde queda la fila (MEC-REJ-1, revisión): un destino sólo vale si es de
 * una faena del autor (o es un rol global) o si el autor está en él (la OT que tiene asignada o pidió, la nota o el registro que firmó,
 * que la jefatura puede mandarle de otra faena). Lo que no existe o no vale queda nulo; sin destino, la primera faena del autor.
 * La `faena` que traiga el cuerpo NUNCA se lee.
 */
export async function resolveScope(peek: SyncPayloadPeek, author: RejectionAuthor): Promise<Scope> {
  const scope: Scope = { worksiteId: null, vehicleId: null, workOrderId: null, equipment: null, workOrderFolio: null }
  const sees = (worksiteId: string) => author.isGlobal || author.worksiteIds.includes(worksiteId)
  /** El equipo que viene de un destino que ya valió: se acepta. El que sólo dice el cuerpo vale si es de una faena del autor. */
  let vehicleId: string | null = null
  let vehicleTrusted = false
  if (peek.workOrderId) {
    const [ot] = await db
      .select({
        id: mantWorkOrders.id, folio: mantWorkOrders.folio, worksiteId: mantWorkOrders.worksiteId, vehicleId: mantWorkOrders.vehicleId,
        assignedToUserId: mantWorkOrders.assignedToUserId, requestedByUserId: mantWorkOrders.requestedByUserId,
      })
      .from(mantWorkOrders).where(eq(mantWorkOrders.id, peek.workOrderId)).limit(1)
    if (ot && (sees(ot.worksiteId) || ot.assignedToUserId === author.userId || ot.requestedByUserId === author.userId)) {
      scope.workOrderId = ot.id
      scope.workOrderFolio = ot.folio
      scope.worksiteId = ot.worksiteId
      vehicleId = ot.vehicleId
      vehicleTrusted = true
    }
  }
  if (!scope.worksiteId && peek.noteId) {
    const [note] = await db
      .select({ worksiteId: mantPartsNotes.worksiteId, vehicleId: mantPartsNotes.vehicleId, requestedByUserId: mantPartsNotes.requestedByUserId })
      .from(mantPartsNotes).where(eq(mantPartsNotes.id, peek.noteId)).limit(1)
    if (note && (sees(note.worksiteId) || note.requestedByUserId === author.userId)) {
      scope.worksiteId = note.worksiteId
      vehicleId = note.vehicleId
      vehicleTrusted = true
    }
  }
  if (!scope.worksiteId && peek.recordId) {
    const [row] = await db
      .select({ worksiteId: mantRecords.worksiteId, vehicleId: mantRecords.vehicleId, registeredBy: mantRecords.registeredBy, executorUserId: mantRecords.executorUserId })
      .from(mantRecords).where(eq(mantRecords.id, peek.recordId)).limit(1)
    if (row && (sees(row.worksiteId) || row.registeredBy === author.userId || row.executorUserId === author.userId)) {
      scope.worksiteId = row.worksiteId
      vehicleId = row.vehicleId
      vehicleTrusted = true
    }
  }
  if (!vehicleId) vehicleId = peek.vehicleId
  if (vehicleId) {
    const [vehicle] = await db
      .select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, type: fuelVehicles.type, worksiteId: fuelVehicles.worksiteId })
      .from(fuelVehicles).where(eq(fuelVehicles.id, vehicleId)).limit(1)
    if (vehicle && (vehicleTrusted || sees(vehicle.worksiteId))) {
      scope.vehicleId = vehicle.id
      scope.equipment = equipmentOf(vehicle.code, vehicle.plate, vehicle.type)
      scope.worksiteId ??= vehicle.worksiteId
    }
  }
  scope.worksiteId ??= author.worksiteIds[0] ?? null
  return scope
}

export interface SyncRejectionInput {
  kind: SyncRejectionKind
  context: SyncContext
  /** El cuerpo del envío, tal como llegó (o ya validado). */
  payload: unknown
  status: number
  code: string
  message: string
  field?: string | null
}

/** Cuántas filas nuevas por persona y día de Chile antes de juntar el resto en una sola (`SIN_ID_PREFIX`): lo normal es un puñado. */
export const DAILY_ROWS_PER_USER = 200

/** El id que juntan los envíos sin id propio: «sin-id:2026-12-14». Sólo se usa dentro de `operation_id`; la pantalla no lo muestra. */
export const SIN_ID_PREFIX = "sin-id:"

/**
 * La clave de idempotencia de la fila. Con el id del teléfono, ése. Sin id (el cuerpo no se pudo leer) —o con la persona ya sobre el
 * tope diario de filas, que es quien manda ids al azar para llenar la bandeja— todos los de ese día se juntan en UNA fila por persona y
 * clase (suman `attempts`): la bitácora no crece con lo que alguien mande.
 */
async function operationKeyOf(operationId: string | null, userId: string): Promise<string> {
  const day = todayInChile()
  const joined = `${SIN_ID_PREFIX}${day}`
  if (!operationId) return joined
  const [today] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(mantSyncRejections)
    .where(and(eq(mantSyncRejections.userId, userId), sql`(${mantSyncRejections.createdAt} AT TIME ZONE 'America/Santiago')::date = ${day}::date`))
  return (today?.count ?? 0) >= DAILY_ROWS_PER_USER ? joined : operationId
}

/**
 * Guarda un rechazo y avisa. El mismo envío (mismo teléfono-persona, clase e id) que se vuelve a rechazar no duplica la fila: suma
 * `attempts`, vuelve a «pendiente» si ya estaba revisado y NO vuelve a avisar (la clave de deduplicación del aviso es el envío).
 */
export async function recordSyncRejection(input: SyncRejectionInput): Promise<{ id: string; attempts: number }> {
  const { context } = input
  const peek = peekSyncPayload(input.kind, input.payload)
  const scope = await resolveScope(peek, context.viewer)
  const now = new Date().toISOString()
  const message = input.message.trim().slice(0, 1000) || "La plataforma no aceptó el envío."
  const values = {
    id: nanoid(),
    kind: input.kind,
    operationId: await operationKeyOf(peek.operationId, context.viewer.userId),
    userId: context.viewer.userId,
    deviceId: context.deviceId,
    worksiteId: scope.worksiteId,
    vehicleId: scope.vehicleId,
    workOrderId: scope.workOrderId,
    action: peek.action,
    httpStatus: input.status,
    code: input.code,
    field: input.field ?? null,
    message,
    createdAt: now,
    lastRejectedAt: now,
  }
  const [row] = await db
    .insert(mantSyncRejections)
    .values(values)
    .onConflictDoUpdate({
      target: [mantSyncRejections.userId, mantSyncRejections.kind, mantSyncRejections.operationId],
      targetWhere: sql`${mantSyncRejections.operationId} IS NOT NULL`,
      set: {
        attempts: sql`${mantSyncRejections.attempts} + 1`,
        lastRejectedAt: now,
        httpStatus: input.status,
        code: input.code,
        field: input.field ?? null,
        message,
        reviewedAt: null,
        reviewedByUserId: null,
      },
    })
    .returning({ id: mantSyncRejections.id, attempts: mantSyncRejections.attempts })
  const saved = row ?? { id: values.id, attempts: 1 }
  if (saved.attempts === 1) {
    notifyAfterCommit(() => sendSyncRejectionNotices({ rejectionId: saved.id, ...values, workOrderFolio: scope.workOrderFolio, equipment: scope.equipment, authorName: context.userName }))
  }
  return saved
}

interface NoticeInput {
  rejectionId: string
  kind: SyncRejectionKind
  userId: string
  worksiteId: string | null
  vehicleId: string | null
  workOrderId: string | null
  workOrderFolio: string | null
  equipment: string | null
  action: string | null
  message: string
  authorName: string
}

/** La línea de contexto del aviso: «KA-135 · Camión · OT-BIO-0001». */
function contextLine(input: Pick<NoticeInput, "equipment" | "workOrderFolio">): string | null {
  return [input.equipment, input.workOrderFolio].filter(Boolean).join(" · ") || null
}

/**
 * La clave de deduplicación de los avisos: UNA por persona, clase de envío, ACCIÓN, destino (la OT, o el equipo, o «sin destino» si el
 * cuerpo no lo decía) y día de Chile. Otra acción sobre la misma OT (un ingreso rechazado después de una salida) es otro aviso; los envíos
 * de la misma acción y destino el mismo día se cuentan en la lista, no en otro correo.
 */
export function noticeKey(input: { userId: string; kind: SyncRejectionKind; action: string | null; workOrderId: string | null; vehicleId: string | null; day: string }): string {
  return `mant-sync-rejected:${input.userId}:${input.kind}:${input.action ?? "-"}:${input.workOrderId ?? input.vehicleId ?? "sin-destino"}:${input.day}`
}

/** A la jefatura se le lleva a la OT; sin OT, a la lista de órdenes, donde están los envíos sin revisar. */
export function jefaturaHref(workOrderId: string | null): string {
  return workOrderId ? `/mantencion/ot/${encodeURIComponent(workOrderId)}` : "/mantencion/ot?estado=abiertas"
}

async function sendSyncRejectionNotices(input: NoticeInput): Promise<void> {
  const dedupeKey = noticeKey({ userId: input.userId, kind: input.kind, action: input.action, workOrderId: input.workOrderId, vehicleId: input.vehicleId, day: todayInChile() })
  const what = syncRejectionTitle(input.kind, input.action)
  const where = contextLine(input)
  const reason = `«${clip(input.message)}»`
  const base = { type: "mant_sync_rejected" as const, entityType: "mant_sync_rejection", entityId: input.rejectionId, dedupeKey }

  // 1. El mecánico. Con la app conectada, su aviso la abre y el envío sigue guardado ahí para corregirlo o descartarlo. Sin ella (o si no
  // se pudo saber) el aviso lleva al PC y no le dice que la use: se le manda a pedirle a su jefatura que lo resuelva.
  try {
    const hasApp = await resolveAppConnections([input.userId]).then((set) => set.has(input.userId)).catch(() => false)
    const mechanicNotice = {
      ...base,
      title: `La plataforma no aceptó tu envío: ${what}`,
    }
    if (hasApp) {
      await notifyHandoff([input.userId], {
        ...mechanicNotice,
        body: [where, reason, "Sigue guardado en tu teléfono: corrígelo o descártalo desde la app."].filter(Boolean).join(" · "),
        entityHref: jefaturaHref(input.workOrderId),
        appHref: MANT_APP_PATH,
        appOnlyFor: [input.userId],
      })
    } else {
      await notifyManyUser([input.userId], {
        ...mechanicNotice,
        body: [where, reason, "Tu jefatura ya fue avisada. Si necesitas que se resuelva, pídele que lo haga desde el PC."].filter(Boolean).join(" · "),
        entityHref: jefaturaHref(input.workOrderId),
      })
    }
  } catch (error) {
    logger.error(`[mantencion:sync-rejections] no se pudo avisar al mecánico del rechazo ${input.rejectionId}`, error)
  }

  // 2. La jefatura de la faena del destino. Sin faena no hay a quién subir el aviso: la lista de órdenes lo muestra igual.
  if (!input.worksiteId) return
  try {
    const owners = await resolveWorksiteOwners("ot_manage", input.worksiteId, { excludeBeforeLevel: [input.userId] })
    if (owners.length === 0) return
    await notifyManyUser(owners, {
      ...base,
      title: `El teléfono de ${input.authorName} no pudo enviar: ${what}`,
      body: [where, reason, "El teléfono lo muestra «Rechazado». Revisa con el mecánico si hay que corregirlo o hacerlo desde el PC."].filter(Boolean).join(" · "),
      entityHref: jefaturaHref(input.workOrderId),
    })
  } catch (error) {
    logger.error(`[mantencion:sync-rejections] no se pudo avisar a la jefatura del rechazo ${input.rejectionId}`, error)
  }
}

/** Lo que el servidor contestó, en lo que importa para decidir si se guarda. */
async function responseFacts(response: Response): Promise<{ code: unknown; message: unknown; field: unknown }> {
  try {
    const body: unknown = await response.clone().json()
    const parsed = body && typeof body === "object" ? (body as Record<string, unknown>) : {}
    return { code: parsed.code, message: parsed.message, field: parsed.field }
  } catch {
    return { code: undefined, message: undefined, field: undefined }
  }
}

/**
 * Pasa la respuesta de un handler de sincronización por la bitácora y la devuelve igual. Si es un rechazo definitivo del envío, lo
 * guarda (y avisa). Un fallo al guardar queda en el log: la respuesta al teléfono nunca cambia ni se retrasa por la bitácora más de
 * lo que tarda un INSERT.
 */
export async function logSyncRejection(kind: SyncRejectionKind, context: SyncContext, payload: unknown, response: Response): Promise<Response> {
  if (response.status < 400) return response
  try {
    const facts = await responseFacts(response)
    if (!isRecordableRejection(response.status, facts.code)) return response
    await recordSyncRejection({
      kind,
      context,
      payload,
      status: response.status,
      code: facts.code as string,
      message: typeof facts.message === "string" ? facts.message : "",
      field: typeof facts.field === "string" ? facts.field : null,
    })
  } catch (error) {
    logger.error(`[mantencion:sync-rejections] no se pudo guardar el rechazo de «${kind}»`, error)
  }
  return response
}

// ── Lectura y revisión (jefatura) ────────────────────────────────────────────

type Viewer = Pick<MantViewer, "userId" | "permissions" | "worksiteIds" | "isGlobal">

/** Quien asigna OT revisa los envíos rechazados de sus faenas; quien no, sólo ve los suyos. */
export function canReviewSyncRejections(viewer: Pick<Viewer, "permissions">): boolean {
  return viewer.permissions.includes("mant:ot:manage")
}

/** El alcance de lectura: lo propio siempre; con `mant:ot:manage`, además las faenas de quien mira (todas, si ve todas). */
function visibleSql(viewer: Viewer): SQL {
  const own = eq(mantSyncRejections.userId, viewer.userId)
  if (!canReviewSyncRejections(viewer)) return own
  const scope = workOrderVisibility(viewer)
  if (scope.kind === "all") return sql`true`
  const parts: SQL[] = [own]
  if (scope.worksiteIds.length > 0) parts.push(inArray(mantSyncRejections.worksiteId, scope.worksiteIds))
  return or(...parts)!
}

/** Revisar un envío rechazado exige `mant:ot:manage` Y la faena de la fila: ver todas las faenas (`view_all`) no da derecho a revisarlas. */
function canReviewRow(viewer: Viewer, worksiteId: string | null): boolean {
  if (!canReviewSyncRejections(viewer)) return false
  return viewer.isGlobal || (worksiteId !== null && viewer.worksiteIds.includes(worksiteId))
}

const reviewer = alias(users, "sync_rejection_reviewer")
const sender = alias(users, "sync_rejection_sender")

export interface SyncRejectionFilter {
  workOrderId?: string
  /** Sólo los que nadie marcó «Revisado». */
  onlyOpen?: boolean
  limit?: number
}

export async function listSyncRejections(viewer: Viewer, filter: SyncRejectionFilter = {}): Promise<{ rows: SyncRejectionRow[]; openCount: number }> {
  const visible = visibleSql(viewer)
  const where = and(
    visible,
    filter.workOrderId ? eq(mantSyncRejections.workOrderId, filter.workOrderId) : undefined,
    filter.onlyOpen ? isNull(mantSyncRejections.reviewedAt) : undefined,
  )
  const rows = await db
    .select({
      id: mantSyncRejections.id,
      kind: mantSyncRejections.kind,
      action: mantSyncRejections.action,
      message: mantSyncRejections.message,
      field: mantSyncRejections.field,
      attempts: mantSyncRejections.attempts,
      userId: mantSyncRejections.userId,
      userName: sender.name,
      worksiteName: worksites.name,
      vehicleId: mantSyncRejections.vehicleId,
      vehicleCode: fuelVehicles.code,
      vehiclePlate: fuelVehicles.plate,
      vehicleType: fuelVehicles.type,
      workOrderId: mantSyncRejections.workOrderId,
      worksiteId: mantSyncRejections.worksiteId,
      workOrderFolio: mantWorkOrders.folio,
      createdAt: mantSyncRejections.createdAt,
      lastRejectedAt: mantSyncRejections.lastRejectedAt,
      reviewedAt: mantSyncRejections.reviewedAt,
      reviewedByName: reviewer.name,
    })
    .from(mantSyncRejections)
    .innerJoin(sender, eq(sender.id, mantSyncRejections.userId))
    .leftJoin(worksites, eq(worksites.id, mantSyncRejections.worksiteId))
    .leftJoin(fuelVehicles, eq(fuelVehicles.id, mantSyncRejections.vehicleId))
    .leftJoin(mantWorkOrders, eq(mantWorkOrders.id, mantSyncRejections.workOrderId))
    .leftJoin(reviewer, eq(reviewer.id, mantSyncRejections.reviewedByUserId))
    .where(where)
    .orderBy(desc(mantSyncRejections.lastRejectedAt), desc(mantSyncRejections.id))
    .limit(filter.limit ?? 50)
  const [open] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(mantSyncRejections)
    .where(and(visible, isNull(mantSyncRejections.reviewedAt), filter.workOrderId ? eq(mantSyncRejections.workOrderId, filter.workOrderId) : undefined))

  return {
    openCount: open?.count ?? 0,
    rows: rows.map((row): SyncRejectionRow => {
      const kind = (SYNC_REJECTION_KINDS as readonly string[]).includes(row.kind) ? (row.kind as SyncRejectionKind) : "record"
      return {
        id: row.id,
        kind,
        action: row.action,
        title: syncRejectionTitle(kind, row.action),
        message: row.message,
        field: row.field,
        attempts: row.attempts,
        userId: row.userId,
        userName: row.userName,
        worksiteName: row.worksiteName,
        vehicleId: row.vehicleId,
        equipment: row.vehicleId ? equipmentOf(row.vehicleCode, row.vehiclePlate, row.vehicleType) : null,
        workOrderId: row.workOrderId,
        workOrderFolio: row.workOrderFolio,
        createdAt: new Date(row.createdAt).toISOString(),
        lastRejectedAt: new Date(row.lastRejectedAt).toISOString(),
        reviewed: row.reviewedAt !== null,
        reviewedAt: row.reviewedAt ? new Date(row.reviewedAt).toISOString() : null,
        reviewedByName: row.reviewedByName,
        canReview: canReviewRow(viewer, row.worksiteId),
      }
    }),
  }
}

/**
 * La jefatura marca un envío rechazado como «Revisado»: sale de la lista de pendientes y queda en el historial de la OT. Sólo con
 * `mant:ot:manage` y sobre una fila de su alcance (una fuera de él contesta como si no existiera). Idempotente.
 */
export async function reviewSyncRejection(viewer: Viewer & { email?: string | null }, id: string): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  if (!canReviewSyncRejections(viewer)) return { ok: false, message: "No tienes permiso para revisar los envíos rechazados del teléfono." }
  const [row] = await db
    .select({ id: mantSyncRejections.id, reviewedAt: mantSyncRejections.reviewedAt, workOrderId: mantSyncRejections.workOrderId, worksiteId: mantSyncRejections.worksiteId, kind: mantSyncRejections.kind })
    .from(mantSyncRejections)
    .where(and(eq(mantSyncRejections.id, id), visibleSql(viewer)))
    .limit(1)
  // Fuera de su faena contesta como si no existiera: ni siquiera confirma que está.
  if (!row || !canReviewRow(viewer, row.worksiteId)) return { ok: false, message: "Ese envío ya no está." }
  if (row.reviewedAt) return { ok: true, message: "Ya estaba revisado." }
  const now = new Date().toISOString()
  const updated = await db
    .update(mantSyncRejections)
    .set({ reviewedAt: now, reviewedByUserId: viewer.userId })
    .where(and(eq(mantSyncRejections.id, id), isNull(mantSyncRejections.reviewedAt)))
    .returning({ id: mantSyncRejections.id })
  if (updated.length > 0) {
    await recordAudit({
      userId: viewer.userId,
      ...(viewer.email ? { userEmail: viewer.email } : {}),
      action: "update",
      entityType: "mant_sync_rejection",
      entityId: id,
      newState: { reviewed: true, kind: row.kind, workOrderId: row.workOrderId },
      worksiteId: row.worksiteId,
    })
  }
  return { ok: true, message: "Marcado como revisado." }
}

