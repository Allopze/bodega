import { and, eq, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { mantMechanicRequests, mantPartsNoteItems, mantPartsNotes, mantRecords, mantWorkOrderEvents, mantWorkOrders } from "@/db/schema"
import { isUniqueViolation } from "@/lib/action-error"
import { recordAudit } from "@/lib/audit"
import type { CorrectionTarget, SyncCorrectionRequest } from "@/lib/mantencion/contracts"
import { NOTE_STATUS_TEXT } from "@/lib/mantencion/parts-note-status"
import { isOtStatus, OT_PERMISSIONS, OT_STATUS_LABELS, otLabel } from "@/lib/mantencion/work-order-states"
import type { SyncContext } from "../sync-auth"
import { lockVehicle } from "../work-orders/core"
import { appliedConflict, findAppliedRequest, refuse, refusalOutcome, RequestRefusal, toIso, type AppliedRequest, type MechanicRequestOutcome } from "./common"
import { dispatchRequestNotifications, type RequestNotificationPlan } from "./notifications"

/**
 * «Pedir corrección» (MEC-COR-1, A5, decisión D27): lo que el mecánico ya envió y no puede editar —un registro firmado, el ingreso
 * a taller de su OT o una nota de pedido— se corrige pidiéndolo a quien puede: la jefatura que anula registros, la que asigna OT o la
 * que resuelve notas. Un registro firmado no se edita (regla 13): este pedido NO cambia nada, sólo deja el motivo en
 * `mant_mechanic_requests` y avisa; quien corrige lo hace con su propia acción (anular el registro para que el mecánico lo rehaga,
 * corregir el ingreso, resolver o rechazar las líneas). Una copia de papel y un grito por radio, en una sola fila.
 *
 * Ventana: un registro admite el pedido hasta que está «revisado» (D27); el ingreso, mientras la OT siga en taller; la nota, mientras
 * siga abierta con líneas por resolver. Sólo lo propio: el registro que firmó o ejecutó, la OT que tiene asignada, la nota que pidió;
 * lo demás responde como si no existiera. Idempotente por `id` (como todo pedido) y, además, por destino: pedir lo
 * mismo con otro id mientras el primero sigue abierto se rechaza (409): no repite el aviso ni deja otra fila (`openOwnRequest`).
 *
 * Orden de bloqueo: el destino se bloquea (registro `FOR UPDATE`; OT con su equipo antes, como toda escritura de la OT; nota `FOR SHARE`)
 * para serializar el pedido contra la acción de jefatura que lo cierra: con el registro bloqueado, el pedido no se cruza con quien lo
 * anula o lo revisa. Todo rechazo ocurre ANTES de escribir.
 */

const TARGET_ID_FIELD = "target"

type Created = { outcome: MechanicRequestOutcome; plan?: RequestNotificationPlan }

function appliedOutcome(payload: SyncCorrectionRequest, applied: AppliedRequest, userId: string): MechanicRequestOutcome {
  const conflict = appliedConflict(applied, payload, userId)
  if (conflict) return refuse(409, conflict)
  return { status: 200, body: { ok: true, id: payload.id, kind: "correction", receivedAt: toIso(applied.createdAt), duplicate: true } }
}

const notFound = (what: string) => new RequestRefusal(422, `No encontramos ${what}.`, TARGET_ID_FIELD)

/** Lo que cada destino aporta para guardar el pedido y avisar. */
interface Resolved {
  worksiteId: string
  vehicleId: string | null
  workOrderId: string | null
  /** El folio o el código con que se nombra el destino («MC-BIO-0101», «OT-BIO-0007», «NP-2026-0003»). */
  label: string | null
  /** «KA-135 · Camión»; `null` si el destino no tiene equipo. */
  equipment: string | null
}

async function resolveRecord(tx: Tx, payload: SyncCorrectionRequest, userId: string): Promise<Resolved> {
  const [record] = await tx
    .select({
      id: mantRecords.id, folio: mantRecords.folio, status: mantRecords.status, review: mantRecords.review, worksiteId: mantRecords.worksiteId,
      vehicleId: mantRecords.vehicleId, workOrderId: mantRecords.workOrderId, registeredBy: mantRecords.registeredBy,
      executorUserId: mantRecords.executorUserId, snapshot: mantRecords.equipmentSnapshot,
    })
    .from(mantRecords)
    .where(eq(mantRecords.id, payload.target.id))
    .for("update")
    .limit(1)
  // Lo ajeno responde como si no existiera: el servidor no confirma qué registros hay.
  if (!record || (record.registeredBy !== userId && record.executorUserId !== userId)) throw notFound("ese registro")
  const folio = record.folio ?? "sin folio"
  if (record.status === "anulado") throw new RequestRefusal(422, `El registro ${folio} ya está anulado: no hay nada que corregir.`, TARGET_ID_FIELD)
  if (record.review === "revisado") {
    throw new RequestRefusal(422, `El registro ${folio} ya fue revisado: no admite pedir corrección desde la app. Habla con tu jefatura.`, TARGET_ID_FIELD)
  }
  return { worksiteId: record.worksiteId, vehicleId: record.vehicleId, workOrderId: record.workOrderId, label: record.folio, equipment: `${record.snapshot.code} · ${record.snapshot.type}` }
}

async function resolveEntry(tx: Tx, payload: SyncCorrectionRequest, context: SyncContext): Promise<Resolved> {
  const { viewer } = context
  const [head] = await tx.select({ vehicleId: mantWorkOrders.vehicleId }).from(mantWorkOrders).where(eq(mantWorkOrders.id, payload.target.id)).limit(1)
  if (!head) throw notFound("esa orden de trabajo")
  // Orden de toda escritura de la OT: el equipo y después la OT.
  await lockVehicle(tx, head.vehicleId)
  const [ot] = await tx
    .select({
      id: mantWorkOrders.id, folio: mantWorkOrders.folio, status: mantWorkOrders.status, worksiteId: mantWorkOrders.worksiteId,
      vehicleId: mantWorkOrders.vehicleId, assignedToUserId: mantWorkOrders.assignedToUserId, workshopEntryAt: mantWorkOrders.workshopEntryAt,
      snapshot: mantWorkOrders.equipmentSnapshot,
    })
    .from(mantWorkOrders)
    .where(eq(mantWorkOrders.id, payload.target.id))
    .for("update")
    .limit(1)
  if (!ot || ot.assignedToUserId !== viewer.userId || !viewer.permissions.includes(OT_PERMISSIONS.execute)) throw notFound("esa orden de trabajo")
  if (ot.status !== "en_ejecucion" || !ot.workshopEntryAt) {
    const label = isOtStatus(ot.status) ? OT_STATUS_LABELS[ot.status] : ot.status
    throw new RequestRefusal(422, ot.workshopEntryAt
      ? `La ${otLabel(ot.folio)} está «${label}»: el ingreso sólo se corrige mientras está en taller. Habla con tu jefatura.`
      : `La ${otLabel(ot.folio)} todavía no tiene el ingreso registrado: no hay nada que corregir.`, TARGET_ID_FIELD)
  }
  return { worksiteId: ot.worksiteId, vehicleId: ot.vehicleId, workOrderId: ot.id, label: ot.folio, equipment: `${ot.snapshot.code} · ${ot.snapshot.type}` }
}

async function resolveNote(tx: Tx, payload: SyncCorrectionRequest, userId: string): Promise<Resolved> {
  // `FOR SHARE`: la nota no cambia mientras se decide el pedido, sin tomar el orden de bloqueo de las transiciones (OT → líneas → nota).
  const [note] = await tx
    .select({
      id: mantPartsNotes.id, code: mantPartsNotes.code, status: mantPartsNotes.status, worksiteId: mantPartsNotes.worksiteId,
      vehicleId: mantPartsNotes.vehicleId, workOrderId: mantPartsNotes.workOrderId, requestedByUserId: mantPartsNotes.requestedByUserId,
    })
    .from(mantPartsNotes)
    .where(eq(mantPartsNotes.id, payload.target.id))
    .for("share")
    .limit(1)
  if (!note || note.requestedByUserId !== userId) throw notFound("esa nota de pedido")
  const closed = ["cerrada", "rechazada", "anulada"].includes(note.status)
  if (closed) {
    const status = NOTE_STATUS_TEXT[note.status as keyof typeof NOTE_STATUS_TEXT] ?? note.status
    throw new RequestRefusal(422, `La nota ${note.code} ya está ${status.toLowerCase()}: pide con una nota nueva.`, TARGET_ID_FIELD)
  }
  const [pending] = await tx.select({ id: mantPartsNoteItems.id }).from(mantPartsNoteItems)
    .where(and(eq(mantPartsNoteItems.noteId, note.id), eq(mantPartsNoteItems.resolution, "pendiente"))).limit(1)
  if (!pending) throw new RequestRefusal(422, `Todo lo de la nota ${note.code} ya se resolvió: pide con una nota nueva.`, TARGET_ID_FIELD)

  let equipment: string | null = null
  if (note.workOrderId) {
    const [ot] = await tx.select({ snapshot: mantWorkOrders.equipmentSnapshot }).from(mantWorkOrders).where(eq(mantWorkOrders.id, note.workOrderId)).limit(1)
    if (ot) equipment = `${ot.snapshot.code} · ${ot.snapshot.type}`
  }
  return { worksiteId: note.worksiteId, vehicleId: note.vehicleId, workOrderId: note.workOrderId, label: note.code, equipment }
}

/**
 * El pedido propio que sigue abierto para este destino, si lo hay. El destino ya se miró bajo bloqueo y está en su ventana, así que
 * cualquier pedido anterior del mismo mecánico sobre un registro o una nota sigue abierto; el del ingreso se cierra en cuanto la
 * jefatura lo corrige (`entry_updated` posterior).
 */
async function openOwnRequest(tx: Tx, userId: string, target: { type: CorrectionTarget; id: string }): Promise<AppliedRequest | null> {
  const [row] = await tx
    .select({
      id: mantMechanicRequests.id, kind: mantMechanicRequests.kind, requestedByUserId: mantMechanicRequests.requestedByUserId,
      workOrderId: mantMechanicRequests.workOrderId, vehicleId: mantMechanicRequests.vehicleId, targetType: mantMechanicRequests.targetType,
      targetId: mantMechanicRequests.targetId, createdAt: mantMechanicRequests.createdAt,
    })
    .from(mantMechanicRequests)
    .where(and(
      eq(mantMechanicRequests.kind, "correction"), eq(mantMechanicRequests.requestedByUserId, userId),
      eq(mantMechanicRequests.targetType, target.type), eq(mantMechanicRequests.targetId, target.id),
      target.type === "entry"
        ? sql`NOT EXISTS (SELECT 1 FROM ${mantWorkOrderEvents} AS own_ev WHERE own_ev.work_order_id = ${mantMechanicRequests.workOrderId} AND own_ev.type = 'entry_updated' AND own_ev.created_at > ${mantMechanicRequests.createdAt})`
        : undefined,
    ))
    .orderBy(sql`${mantMechanicRequests.createdAt} desc`)
    .limit(1)
  return row ?? null
}

async function createInTransaction(tx: Tx, payload: SyncCorrectionRequest, context: SyncContext): Promise<Created> {
  const { viewer } = context
  const target = payload.target
  const resolved = target.type === "record" ? await resolveRecord(tx, payload, viewer.userId)
    : target.type === "entry" ? await resolveEntry(tx, payload, context)
      : await resolveNote(tx, payload, viewer.userId)

  // Con el destino bloqueado: un envío simultáneo del mismo pedido (o del mismo destino) ya escribió su fila.
  const raced = await findAppliedRequest(tx, payload.id)
  if (raced) return { outcome: appliedOutcome(payload, raced, viewer.userId) }
  const open = await openOwnRequest(tx, viewer.userId, target)
  // Un pedido NUEVO (otro id) sobre lo mismo con el primero abierto no se descarta en silencio: su texto no llegaría a nadie. El
  // reintento del mismo id ya se contestó arriba (`findAppliedRequest`) como 200 `duplicate`.
  if (open) return { outcome: refuse(409, "Ya pediste corregir esto; espera a que jefatura lo resuelva.", TARGET_ID_FIELD) }

  const [row] = await tx.insert(mantMechanicRequests).values({
    id: payload.id,
    kind: "correction",
    requestedByUserId: viewer.userId,
    worksiteId: resolved.worksiteId,
    vehicleId: resolved.vehicleId,
    workOrderId: resolved.workOrderId,
    targetType: target.type,
    targetId: target.id,
    text: payload.text,
    deviceId: context.deviceId,
  }).returning({ createdAt: mantMechanicRequests.createdAt })
  if (!row) throw new Error("No se pudo guardar el pedido de corrección")

  await recordAudit({
    userId: viewer.userId,
    action: "create",
    entityType: "mant_mechanic_request",
    entityId: payload.id,
    entityCode: resolved.label ?? undefined,
    worksiteId: resolved.worksiteId,
    newState: { kind: "correction", targetType: target.type, targetId: target.id, equipment: resolved.equipment },
    reason: payload.text,
  }, tx)

  return {
    outcome: { status: 200, body: { ok: true, id: payload.id, kind: "correction", receivedAt: toIso(row.createdAt), duplicate: false } },
    plan: {
      event: "correction_requested",
      requestId: payload.id,
      worksiteId: resolved.worksiteId,
      actorUserId: viewer.userId,
      actorName: context.userName,
      equipment: resolved.equipment,
      text: payload.text,
      target: { type: target.type, id: target.id, label: resolved.label },
    },
  }
}

export async function createCorrectionRequest(payload: SyncCorrectionRequest, context: SyncContext): Promise<MechanicRequestOutcome> {
  const { viewer } = context
  // Reenvío habitual (se perdió la respuesta): se contesta sin abrir transacción ni bloquear nada.
  const already = await findAppliedRequest(db, payload.id)
  if (already) return appliedOutcome(payload, already, viewer.userId)

  let created: Created
  try {
    created = await db.transaction((tx) => createInTransaction(tx, payload, context))
  } catch (error) {
    if (error instanceof RequestRefusal) return refusalOutcome(error)
    // Carrera por la PK: otro envío del mismo pedido confirmó primero.
    if (isUniqueViolation(error)) {
      const winner = await findAppliedRequest(db, payload.id)
      if (winner) return appliedOutcome(payload, winner, viewer.userId)
    }
    throw error
  }
  if (created.plan) dispatchRequestNotifications([created.plan])
  return created.outcome
}
