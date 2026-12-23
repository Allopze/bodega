import { eq } from "drizzle-orm"
import { z } from "zod"
import { db, type Tx } from "@/db"
import { mantWorkOrders } from "@/db/schema"
import { isUniqueViolation } from "@/lib/action-error"
import { MANT_PARTS_NOTE_MAX_LINES, PARTS_NOTE_DESTINATIONS } from "@/lib/mantencion/contracts"
import { notifyAfterCommit } from "@/lib/services/notification-create"
import type { MantViewer } from "../access"
import { lockVehicle } from "../work-orders/core"
import { NP_PERMISSIONS } from "./access"
import { appliedConflict, destinationIssue, findAppliedNote, insertPartsNoteTx, targetOfWorkOrderTx, targetOfWorksiteTx, type NoteTarget } from "./create"
import { findLineIssueTx } from "./create-lines"
import { notifyPartsNoteCreated, type PartsNoteCreatedNotice } from "./notifications"
import { ownNoteIsSettled, sendOwnNoteToPurchase, type OwnNotePurchase } from "./own-note"

/**
 * Alta de una nota de pedido (NP) desde la WEB. Con destino `faena` una NP NACE DE UNA OT (ADR 0001, D35, 2026-12-02): la
 * faena es la de la OT, el equipo el de la OT y el cargo de cada línea se elige entre los de esa faena. Con destino `taller`
 * (2026-12-11) la OT es opcional: sin ella, la faena elegida (de su alcance) y sin equipo. La regla es `destinationIssue`. Las notas sin OT de antes se leen,
 * no se crean así. Mismas reglas de equipo, cargo y proveedor que el teléfono (`create.ts`), y mismo evento `creada`.
 *
 * - Permiso: `mant:np:create`. Quien pide debe ser el asignado a la OT o administrar las OT con la faena en su alcance
 *   (la misma regla del teléfono).
 * - Idempotente por `clientOpId`: el mismo id devuelve la misma NP (`duplicate: true`); un id usado por otra persona o
 *   en otra OT es un rechazo (no se da por aplicado).
 * - Quien puede aprobar notas en esa faena no espera aprobación por la suya (D41): nace aceptada y sus líneas van a Compras tras
 *   el commit; `purchase` dice qué salió.
 * - Orden de bloqueo: equipo (sólo con OT) → OT (`FOR SHARE`) → filas que escribe el alta. Todo rechazo ocurre antes de escribir.
 */

const idText = z.string().trim().min(1).max(64)

const lineSchema = z.object({
  description: z.string().trim().min(3, "Describe el repuesto (al menos 3 letras).").max(300),
  quantity: z.number({ message: "Indica la cantidad." }).positive("La cantidad debe ser mayor que cero.").max(100_000),
  unitOfMeasure: z.string().trim().min(1, "Indica la unidad.").max(40),
  partNumber: z.string().trim().max(80).nullish(),
  productId: idText.nullish(),
  chargeVehicleId: idText.nullish(),
  chargeCostCenterId: idText.nullish(),
  suggestedSupplierId: idText.nullish(),
  supplierHint: z.string().trim().max(120).nullish(),
})

const inputSchema = z.object({
  clientOpId: z.string().trim().min(8, "Identificador de operación inválido.").max(64),
  worksiteId: idText,
  destination: z.enum(PARTS_NOTE_DESTINATIONS).default("faena"),
  // Vacío = sin OT: la regla del destino (`destinationIssue`) dice si eso se acepta.
  workOrderId: z.string().trim().max(64).nullish().transform((value) => value || null),
  urgent: z.boolean(),
  /** «El equipo está detenido esperando esto»: sólo tiene sentido con una OT (UI-NP-25); sin OT se ignora. */
  equipmentStopped: z.boolean().optional(),
  notes: z.string().trim().max(500).nullish(),
  lines: z.array(lineSchema).min(1, "Agrega al menos un repuesto.").max(MANT_PARTS_NOTE_MAX_LINES),
})

export interface CreatePartsNoteInput {
  /** Id de operación que genera quien crea la NP (idempotencia). */
  clientOpId: string
  /** Faena de la NP. Debe ser la de la OT. */
  worksiteId: string
  /** `faena` (exige OT) o `taller` (OT opcional). Sin él, `faena`. */
  destination?: "faena" | "taller"
  /** La OT del equipo: obligatoria con destino `faena` (D35); opcional con `taller`. */
  workOrderId?: string | null
  urgent: boolean
  /** Con OT, el equipo detenido esperando el repuesto; sin OT no aplica y queda en `false`. */
  equipmentStopped?: boolean
  notes?: string
  lines: Array<{
    description: string
    quantity: number
    unitOfMeasure: string
    partNumber?: string | null
    productId?: string | null
    chargeVehicleId?: string | null
    chargeCostCenterId?: string | null
    suggestedSupplierId?: string | null
    supplierHint?: string | null
  }>
}

export type CreatePartsNoteResult =
  | { ok: true; noteId: string; code: string; duplicate: boolean; purchase?: OwnNotePurchase }
  | { ok: false; message: string; field?: string }

type Attempt =
  | { kind: "refused"; message: string; field?: string }
  | { kind: "created"; noteId: string; code: string; accepted: boolean; notice: PartsNoteCreatedNotice }

async function createAttempt(tx: Tx, viewer: MantViewer, data: z.infer<typeof inputSchema>): Promise<Attempt> {
  const workOrderId = data.workOrderId ?? null
  let target: NoteTarget
  if (workOrderId) {
    const [head] = await tx.select({ vehicleId: mantWorkOrders.vehicleId }).from(mantWorkOrders).where(eq(mantWorkOrders.id, workOrderId)).limit(1)
    if (!head) return { kind: "refused", message: "Esa orden de trabajo no existe.", field: "workOrderId" }
    await lockVehicle(tx, head.vehicleId)
    target = await targetOfWorkOrderTx(tx, viewer, workOrderId)
  } else {
    target = await targetOfWorksiteTx(tx, viewer, data.worksiteId)
  }
  if ("refusal" in target) return { kind: "refused", message: target.refusal.message, field: target.refusal.field }
  if (target.worksiteId !== data.worksiteId) {
    return { kind: "refused", message: "La faena elegida no es la de la orden de trabajo.", field: "worksiteId" }
  }

  const invalid = await findLineIssueTx(tx, data.lines, target.worksiteId)
  const equipmentStopped = data.equipmentStopped === true && workOrderId !== null
  if (invalid) return { kind: "refused", message: invalid.message, field: invalid.field }

  const written = await insertPartsNoteTx(tx, {
    viewer,
    deviceId: null,
    clientOpId: data.clientOpId,
    destination: data.destination,
    target,
    lines: data.lines.map((line) => ({ ...line, unitOfMeasure: line.unitOfMeasure, partNumber: line.partNumber ?? null })),
    // «Equipo detenido» se pregunta sólo con OT, como en la app (UI-NP-25); sin OT la urgencia es la que marca quien pide.
    equipmentStopped,
    // Como en el teléfono: el equipo detenido es también urgente (B1). Sin él, la urgencia es la que marca quien pide.
    urgent: data.urgent || equipmentStopped,
    notes: data.notes || null,
  })
  return {
    kind: "created",
    noteId: written.noteId,
    code: written.code,
    accepted: written.accepted,
    notice: {
      noteId: written.noteId,
      code: written.code,
      workOrderFolio: target.workOrderFolio,
      worksiteId: target.worksiteId,
      lineCount: data.lines.length,
      equipmentStopped,
      urgent: data.urgent || equipmentStopped,
      equipment: target.equipment,
      actorUserId: viewer.userId,
    },
  }
}

/** Da de alta una NP desde la web (con o sin OT). Ver la cabecera de este archivo para permisos, alcance e idempotencia. */
export async function createPartsNote(viewer: MantViewer, input: CreatePartsNoteInput): Promise<CreatePartsNoteResult> {
  if (!viewer.permissions.includes(NP_PERMISSIONS.create)) {
    return { ok: false, message: "No tienes permiso para pedir repuestos." }
  }
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { ok: false, message: issue?.message ?? "Revisa los datos de la nota.", ...(issue?.path.length ? { field: issue.path.join(".") } : {}) }
  }
  const data = parsed.data
  const workOrderId = data.workOrderId ?? null
  const issue = destinationIssue(data)
  if (issue) return { ok: false, message: issue.message, ...(issue.field ? { field: issue.field } : {}) }

  // Reenvío (el formulario se mandó dos veces): la misma NP, sin tocar nada.
  const applied = await findAppliedNote(db, data.clientOpId)
  if (applied) {
    const conflict = appliedConflict(applied, { userId: viewer.userId, workOrderId })
    if (conflict) return { ok: false, message: conflict.message }
    return { ok: true, noteId: applied.id, code: applied.code, duplicate: true }
  }

  let attempt: Attempt
  try {
    attempt = await db.transaction((tx) => createAttempt(tx, viewer, data))
  } catch (error) {
    // Carrera por el índice único de `client_op_id`: otro envío confirmó primero.
    if (!isUniqueViolation(error)) throw error
    const winner = await findAppliedNote(db, data.clientOpId)
    if (!winner) throw error
    const conflict = appliedConflict(winner, { userId: viewer.userId, workOrderId })
    if (conflict) return { ok: false, message: conflict.message }
    return { ok: true, noteId: winner.id, code: winner.code, duplicate: true }
  }
  if (attempt.kind === "refused") return { ok: false, message: attempt.message, ...(attempt.field ? { field: attempt.field } : {}) }
  const notice = attempt.notice
  const purchase = attempt.accepted ? await sendOwnNoteToPurchase(viewer, attempt.noteId) : null
  if (!ownNoteIsSettled(purchase)) notifyAfterCommit(() => notifyPartsNoteCreated(notice))
  return { ok: true, noteId: attempt.noteId, code: attempt.code, duplicate: false, ...(purchase ? { purchase } : {}) }
}
