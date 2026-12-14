import { and, asc, eq } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { mantPartsNoteItems } from "@/db/schema"
import { NOTE_STATUS_TEXT } from "@/lib/mantencion/parts-note-status"
import { OT_OPEN_STATUSES } from "@/lib/mantencion/work-order-states"
import { inWorksiteScope, NP_PERMISSIONS } from "./access"
import type { MantViewer } from "../access"
import type { PartsActionResult, PartsNoteStatus } from "../parts/types"
import { guarded, loadNoteContext, lockWorkOrdersShare, NoteRefusal, NOT_FOUND_NOTE, requireReason, type NoteContext } from "./context"
import { loadPurchases, type PurchaseRow } from "./lines"
import { setNoteStatusTx } from "./set-status"
import { allPurchasesDead, deriveNoteStatusTx, recalcNoteStatusTx } from "./status"
import { writeTrail } from "./trail"
import { rejectLineTx } from "./line-rejection"
import { notifyAfterCommit } from "@/lib/services/notification-create"
import { notifyPartsNoteItemRejected, notifyPartsNoteStatusChanged, type PartsNoteRejectedNotice } from "./notifications"

/** El único camino que escribe el estado de la nota (con su evento): se reexporta aquí, donde vive el contrato de transiciones. */
export { setNoteStatusTx, type SetNoteStatusOptions, type SetNoteStatusResult } from "./set-status"

/**
 * Transiciones de CABECERA de una nota de pedido (NP), ADR 0001 y 2026-11-27: aceptar, poner en espera, rechazar la nota
 * entera, anular y reabrir. Toda escritura pasa por `setNoteStatusTx`, que deja el evento en la misma transacción.
 *
 * Orden de bloqueo: OT `FOR SHARE` (si la NP tiene OT) → líneas `FOR NO KEY UPDATE` por id → fila de la NP. Así una
 * transición que toca líneas no se cruza con quien ya tiene la NP y espera una línea.
 *
 * Quién: aceptar exige `mant:np:approve` (aprobar, 2026-12-02, ADR 0001 D35). En espera, rechazar y anular exigen `mant:np:manage`.
 * Todas exigen la faena de la NP (o la actual de su equipo) en el alcance de quien actúa. Reabrir exige `mant:np:reopen` y ese
 * mismo alcance: ocultar el botón no es control.
 */

/** Acciones de cabecera. `to: 'derivado'`: el estado sale de las líneas (no lo elige quien actúa). */
export const NOTE_ACTION_KEYS = ["aceptar", "en_espera", "rechazar", "anular", "reabrir"] as const
export type NoteActionKey = (typeof NOTE_ACTION_KEYS)[number]

export interface NoteActionSpec {
  key: NoteActionKey
  label: string
  /** Infinitivo para el mensaje de rechazo: «no se puede anular». */
  verb: string
  /** Estados desde los que se puede. */
  from: readonly PartsNoteStatus[]
  /** Hacia dónde: un estado fijo, o `derivado` (lo fijan las líneas). Aceptar desde la espera también deriva si ya hay líneas resueltas. */
  to: PartsNoteStatus | "derivado"
  /** Exige motivo de al menos `REASON_MIN_LENGTH` caracteres (el umbral único del repo, UI-NP-30; lo aplica `requireReason`). */
  reason: boolean
  /** Permiso: `approve` (aceptar, con alcance de faena), `manage` (con alcance de faena) o `reopen`. */
  permission: "approve" | "manage" | "reopen"
}

export const NOTE_ACTIONS: Readonly<Record<NoteActionKey, NoteActionSpec>> = {
  aceptar: { key: "aceptar", label: "Aceptar", verb: "aceptar", from: ["enviada", "en_espera"], to: "aceptada", reason: false, permission: "approve" },
  en_espera: { key: "en_espera", label: "Poner en espera", verb: "poner en espera", from: ["enviada", "aceptada"], to: "en_espera", reason: true, permission: "manage" },
  rechazar: { key: "rechazar", label: "Rechazar nota", verb: "rechazar", from: ["enviada", "aceptada", "en_espera", "en_gestion"], to: "derivado", reason: true, permission: "manage" },
  anular: {
    key: "anular", label: "Anular nota", verb: "anular",
    from: ["enviada", "aceptada", "en_espera", "en_gestion", "en_compra", "recibida_parcial"],
    to: "anulada", reason: true, permission: "manage",
  },
  reabrir: { key: "reabrir", label: "Reabrir", verb: "reabrir", from: ["rechazada", "cerrada"], to: "derivado", reason: true, permission: "reopen" },
}

export interface NoteActionPermissions {
  /** `mant:np:approve`: aceptar (aprobar) la nota. */
  approve: boolean
  manage: boolean
  reopen: boolean
}

/** Si el permiso que pide la acción lo tiene quien mira. */
function grantedBy(spec: NoteActionSpec, perms: NoteActionPermissions): boolean {
  if (spec.permission === "approve") return perms.approve
  if (spec.permission === "manage") return perms.manage
  return perms.reopen
}

export interface NoteActionFacts {
  /** Líneas rechazadas: sólo se reabren las que hay. */
  rejectedLines: number
  /** La OT de la NP sigue abierta. Sin OT, `true`. */
  workOrderOpen: boolean
}

/**
 * Qué acciones de cabecera son válidas para una NP en `status`, con esos permisos y esos hechos. Función pura: la usa la
 * UI para mostrar sólo lo válido, y el servidor repite la misma regla dentro de la transacción.
 */
export function allowedNoteActions(status: PartsNoteStatus, perms: NoteActionPermissions, facts: NoteActionFacts): NoteActionKey[] {
  return NOTE_ACTION_KEYS.filter((key) => {
    const spec = NOTE_ACTIONS[key]
    if (!spec.from.includes(status)) return false
    if (!grantedBy(spec, perms)) return false
    if (key === "reabrir") return facts.rejectedLines > 0 && facts.workOrderOpen
    return true
  })
}

/** El estado en minúscula para una frase («La nota X está …»), a partir del rótulo único de C3. «Llegó una parte» no encaja en la frase. */
const STATUS_LABEL: Record<PartsNoteStatus, string> = {
  ...Object.fromEntries(Object.entries(NOTE_STATUS_TEXT).map(([status, text]) => [status, text.toLowerCase()])) as Record<PartsNoteStatus, string>,
  recibida_parcial: "con una parte recibida",
}

const REASON_SUBJECT: Record<NoteActionKey, string> = {
  aceptar: "",
  en_espera: "de la espera",
  rechazar: "del rechazo",
  anular: "de la anulación",
  reabrir: "de la reapertura",
}

/** Lo que el servidor contesta cuando la acción no vale para el estado actual. */
function refuseAction(key: NoteActionKey, note: NoteContext, rejectedLines: number): never {
  const status = note.status as PartsNoteStatus
  if (key === "reabrir") {
    if (status === "cerrada" && rejectedLines === 0) throw new NoteRefusal("Todo lo pedido ya llegó a la faena: pide con una nota nueva.")
    if (!workOrderOpenOf(note)) throw new NoteRefusal(`La orden ${note.workOrderFolio} ya terminó: pide con una nota nueva.`)
  }
  if (status === "anulada") throw new NoteRefusal(`La nota ${note.code} ya está anulada.`)
  if (key === "en_espera" && status === "en_espera") throw new NoteRefusal(`La nota ${note.code} ya está en espera.`)
  throw new NoteRefusal(`La nota ${note.code} está ${STATUS_LABEL[status] ?? status}: no se puede ${NOTE_ACTIONS[key].verb}.`)
}

/** Permiso y alcance de la acción, antes de abrir la transacción (se vuelven a mirar con la NP bloqueada). */
function assertActionAllowed(viewer: MantViewer, key: NoteActionKey, note: { worksiteId: string; vehicleWorksiteId: string | null }): void {
  const spec = NOTE_ACTIONS[key]
  if (spec.permission === "approve" && !viewer.permissions.includes(NP_PERMISSIONS.approve)) {
    throw new NoteRefusal("No tienes permiso para aprobar notas de pedido.")
  }
  if (spec.permission === "manage" && !viewer.permissions.includes(NP_PERMISSIONS.manage)) {
    throw new NoteRefusal("No tienes permiso para resolver notas de pedido.")
  }
  if (spec.permission === "reopen" && !viewer.permissions.includes(NP_PERMISSIONS.reopen)) {
    throw new NoteRefusal("No tienes permiso para reabrir notas de pedido.")
  }
  const inScope = inWorksiteScope(viewer, note.worksiteId) || (!!note.vehicleWorksiteId && inWorksiteScope(viewer, note.vehicleWorksiteId))
  if (!inScope) throw new NoteRefusal("Esta nota de pedido es de una faena que no es de tu alcance.")
}

/**
 * Ejecuta una acción de cabecera: permiso y alcance, OT → líneas → NP bloqueadas, validación con la NP bloqueada, cambio
 * de estado con `setNoteStatusTx` y rastro (evento de la OT si la hay, y auditoría de la NP).
 */
async function runNoteAction(viewer: MantViewer, key: NoteActionKey, input: { noteId: string; reason?: string }): Promise<PartsActionResult> {
  // Rechazar la nota entera avisa a quien la pidió igual que rechazar una línea (`rejectNoteItem`): un aviso por línea, con la
  // misma clave de deduplicación, enviado cuando la transacción ya confirmó. Sin esto, una nota de una sola línea —que desde el
  // 2026-12-01 sólo se rechaza desde la cabecera— dejaba al mecánico sin saber que su pedido no va.
  const notices: PartsNoteRejectedNotice[] = []
  const result = await guarded(async () => {
    const spec = NOTE_ACTIONS[key]
    const reason = spec.reason ? requireReason(input.reason ?? "", REASON_SUBJECT[key]) : (input.reason?.trim() || null)
    const first = await loadNoteContext(db, input.noteId)
    if (!first) throw new NoteRefusal(NOT_FOUND_NOTE)
    assertActionAllowed(viewer, key, { worksiteId: first.worksiteId, vehicleWorksiteId: first.vehicleWorksiteId })

    return db.transaction(async (tx): Promise<PartsActionResult> => {
      await lockWorkOrdersShare(tx, [first.workOrderId])
      const items = await tx
        .select({ id: mantPartsNoteItems.id, description: mantPartsNoteItems.description, quantity: mantPartsNoteItems.quantity, resolution: mantPartsNoteItems.resolution, sortOrder: mantPartsNoteItems.sortOrder })
        .from(mantPartsNoteItems)
        .where(eq(mantPartsNoteItems.noteId, input.noteId))
        .orderBy(asc(mantPartsNoteItems.id))
        .for("no key update")
      const note = await loadNoteContext(tx, input.noteId, { lock: true })
      if (!note) throw new NoteRefusal(NOT_FOUND_NOTE)
      assertActionAllowed(viewer, key, { worksiteId: note.worksiteId, vehicleWorksiteId: note.vehicleWorksiteId })
      const rejectedIds = items.filter((item) => item.resolution === "rechazada").map((item) => item.id)
      // Anular: lo que lo impide en las líneas (un repuesto apartado, una compra en curso) se dice antes que el estado de la nota,
      // que con esas líneas suele ser «cerrada» o «en compra».
      if (key === "anular" && note.status !== "anulada") await assertNoteCanBeVoided(tx, items, note)
      const facts: NoteActionFacts = { rejectedLines: rejectedIds.length, workOrderOpen: workOrderOpenOf(note) }
      const perms: NoteActionPermissions = {
        approve: viewer.permissions.includes(NP_PERMISSIONS.approve),
        manage: viewer.permissions.includes(NP_PERMISSIONS.manage),
        reopen: viewer.permissions.includes(NP_PERMISSIONS.reopen),
      }
      if (!allowedNoteActions(note.status as PartsNoteStatus, perms, facts).includes(key)) refuseAction(key, note, facts.rejectedLines)

      const actor = { userId: viewer.userId, email: viewer.email }
      const from = note.status as PartsNoteStatus
      const trail = (changeSet: Record<string, unknown>, to: PartsNoteStatus, action: "status_change" | "cancel" = "status_change") => writeTrail(tx, {
        workOrderId: note.workOrderId, worksiteId: note.worksiteId, noteId: note.noteId, code: note.code,
        actor, action, reason,
        oldState: { status: from },
        changeSet: { status: to, ...changeSet },
      })

      switch (key) {
        case "aceptar": {
          // Aceptar desde la espera vuelve al estado que corresponde a las líneas (aceptada si nada se resolvió todavía).
          const next = await deriveNoteStatusTx(tx, note.noteId, { accepted: true })
          await setNoteStatusTx(tx, note.noteId, next, { actorUserId: viewer.userId })
          await trail({ accepted: true }, next)
          return { ok: true, message: `La nota ${note.code} quedó ${STATUS_LABEL[next]}.` }
        }
        case "en_espera": {
          await setNoteStatusTx(tx, note.noteId, "en_espera", { actorUserId: viewer.userId, reason })
          await trail({}, "en_espera")
          return { ok: true, message: `La nota ${note.code} quedó en espera: las líneas no se resuelven hasta que la aceptes.` }
        }
        case "rechazar": {
          // Rechaza TODAS las pendientes y recalcula la nota UNA vez, forzado: la espera no lo impide. Cada línea pasa por
          // `rejectLineTx`, que deja su rastro (NP-10): sin eso, rechazar la nota entera no decía qué línea cambió.
          const pending = items.filter((item) => item.resolution === "pendiente")
          const pendingIds = pending.map((item) => item.id)
          for (const item of pending) {
            await rejectLineTx(tx, {
              itemId: item.id, noteId: note.noteId, code: note.code, noteWorksiteId: note.worksiteId,
              workOrderId: note.workOrderId, resolution: "pendiente", description: item.description, quantity: Number(item.quantity),
            }, { reason: reason ?? "", actor, skipRecalc: true })
            notices.push({
              noteId: note.noteId, noteItemId: item.id, code: note.code, workOrderId: note.workOrderId,
              description: item.description, reason: reason ?? "", authorUserId: note.requestedByUserId, actorUserId: viewer.userId,
            })
          }
          const next = await recalcNoteStatusTx(tx, note.noteId, { force: true, actorUserId: viewer.userId, reason })
          await trail({ rejectedItems: pendingIds, count: pendingIds.length }, next)
          const lines = pendingIds.length === 1 ? "1 línea pendiente" : `${pendingIds.length} líneas pendientes`
          return { ok: true, message: `Se rechazaron ${lines} de la nota ${note.code}. La nota quedó ${STATUS_LABEL[next as PartsNoteStatus]}.` }
        }
        case "anular": {
          await setNoteStatusTx(tx, note.noteId, "anulada", { actorUserId: viewer.userId, reason })
          await trail({ reason }, "anulada", "cancel")
          return { ok: true, message: `La nota ${note.code} quedó anulada.` }
        }
        case "reabrir": {
          // Las rechazadas vuelven a pendiente (sin quien las resolvió); el estado sale de lo que quede.
          // Una línea por evento: cada una deja su rastro (NP-10), como el rechazo.
          for (const itemId of rejectedIds) {
            await tx.update(mantPartsNoteItems).set({
              resolution: "pendiente", resolutionReason: null, resolvedByUserId: null, resolvedAt: null,
            }).where(and(eq(mantPartsNoteItems.id, itemId), eq(mantPartsNoteItems.resolution, "rechazada")))
            const item = items.find((candidate) => candidate.id === itemId)
            await writeTrail(tx, {
              workOrderId: note.workOrderId, worksiteId: note.worksiteId, noteId: note.noteId, code: note.code,
              actor, action: "update", reason,
              oldState: { itemId, resolution: "rechazada" },
              changeSet: { itemId, resolution: "pendiente", reopened: true, itemDescription: item?.description ?? null, quantity: item ? Number(item.quantity) : null },
            })
          }
          const next = await recalcNoteStatusTx(tx, note.noteId, { force: true, actorUserId: viewer.userId, reason })
          await trail({ reopenedItems: rejectedIds, count: rejectedIds.length }, next)
          const lines = rejectedIds.length === 1 ? "1 línea vuelve" : `${rejectedIds.length} líneas vuelven`
          return { ok: true, message: `La nota ${note.code} se reabrió: ${lines} a pendiente.` }
        }
      }
    })
  })
  if (result.ok) for (const notice of notices) notifyAfterCommit(() => notifyPartsNoteItemRejected(notice))
  // Aceptar, poner en espera y anular avisan al autor el estado nuevo con su motivo. Rechazar ya avisó línea por línea (arriba) y
  // reabrir devuelve la nota a jefatura: ninguno de los dos repite el aviso de estado.
  if (result.ok && (key === "aceptar" || key === "en_espera" || key === "anular")) notifyAfterCommit(() => notifyPartsNoteStatusChanged([input.noteId]))
  return result
}

/** La OT de la NP sigue abierta (sin OT, `true`: nada la cierra). */
function workOrderOpenOf(note: Pick<NoteContext, "workOrderId" | "workOrderStatus">): boolean {
  return !note.workOrderId || (!!note.workOrderStatus && (OT_OPEN_STATUSES as readonly string[]).includes(note.workOrderStatus))
}

/** Lo mínimo de una línea que decide si la nota se puede anular. */
export interface VoidBlockerItem { id: string; description: string; resolution: string }

/**
 * Lo que impide anular la nota hoy. `reason` es la frase que el servidor da al rechazar; `text` y `linkLabel` son lo que la
 * ficha dice antes del enlace («Anula primero la solicitud» + «REP-2026-0001»). `href` es `null` cuando no hay adónde ir.
 */
export interface VoidBlocker {
  reason: string
  text: string
  linkLabel: string | null
  href: string | null
  /** Qué abre el enlace: la solicitud de compra o la OT. Sin permiso para ese destino, la ficha no lo enlaza (M1). */
  target: "solicitud" | "ot" | null
}

/**
 * El primer impedimento para anular, o `null`: un repuesto ya apartado de la bodega (se libera en la OT) o una compra en curso
 * (esa solicitud se anula antes). Función pura sobre las líneas y sus compras: la usa el servidor al anular, con la NP bloqueada,
 * y la ficha al cargar, en lectura, para decir qué falta antes del botón (UI-NP-1). Sin bloqueos nuevos.
 */
export function voidBlockerOf(input: {
  code: string
  workOrder: { id: string; folio: string | null } | null
  items: readonly VoidBlockerItem[]
  purchases: ReadonlyMap<string, readonly PurchaseRow[]>
}): VoidBlocker | null {
  for (const item of input.items) {
    if (item.resolution === "desde_stock") {
      const { workOrder } = input
      return {
        reason: `«${item.description}» ya se apartó del stock de la faena: libera esa reserva antes de anular la nota.`,
        text: `«${item.description}» ya está apartado de la bodega: libérala en la OT`,
        linkLabel: workOrder?.folio ?? null,
        href: workOrder ? `/mantencion/ot/${workOrder.id}` : null,
        target: workOrder ? "ot" : null,
      }
    }
    if (item.resolution !== "en_compra") continue
    const rows = input.purchases.get(item.id) ?? []
    const live = rows.find((row) => !allPurchasesDead([{ itemStatus: row.status, requestStatus: row.requestStatus }]))
    if (live) {
      return {
        reason: `«${item.description}» tiene una compra en curso: anula esa solicitud antes de anular la nota ${input.code}.`,
        text: "Anula primero la solicitud",
        linkLabel: live.requestCode,
        href: `/solicitudes/${live.requestId}`,
        target: "solicitud",
      }
    }
  }
  return null
}

/** Anular sólo si ningún impedimento de `voidBlockerOf` aplica. Con la NP bloqueada. */
async function assertNoteCanBeVoided(tx: Tx, items: readonly VoidBlockerItem[], note: NoteContext): Promise<void> {
  const purchases = await loadPurchases(tx, items.map((item) => item.id))
  const workOrder = note.workOrderId ? { id: note.workOrderId, folio: note.workOrderFolio } : null
  const blocker = voidBlockerOf({ code: note.code, workOrder, items, purchases })
  if (blocker) throw new NoteRefusal(blocker.reason)
}

export function acceptPartsNote(viewer: MantViewer, input: { noteId: string; reason?: string }): Promise<PartsActionResult> {
  return runNoteAction(viewer, "aceptar", input)
}

export function holdPartsNote(viewer: MantViewer, input: { noteId: string; reason?: string }): Promise<PartsActionResult> {
  return runNoteAction(viewer, "en_espera", input)
}

export function rejectPartsNote(viewer: MantViewer, input: { noteId: string; reason?: string }): Promise<PartsActionResult> {
  return runNoteAction(viewer, "rechazar", input)
}

export function reopenPartsNote(viewer: MantViewer, input: { noteId: string; reason?: string }): Promise<PartsActionResult> {
  return runNoteAction(viewer, "reabrir", input)
}

/** Anula la nota (motivo obligatorio). Ver `assertNoteCanBeVoided` para lo que lo impide. */
export function voidPartsNote(viewer: MantViewer, input: { noteId: string; reason?: string }): Promise<PartsActionResult> {
  return runNoteAction(viewer, "anular", input)
}
