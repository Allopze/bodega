import { eq, inArray } from "drizzle-orm"
import { mantWorkOrderItems } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { OT_ITEM_MAX_PER_KIND, type OtItemDone, type OtItemKind } from "@/lib/mantencion/work-order-states"
import { canEditExecution } from "../access"
import { accessFactsOf, applyChange, CLIENT_OP_EVENTS, refuse, runLocked, type LockedResult } from "../core"
import type { WorkOrderActor } from "../types"
import { type Base, assertAct, nowIso } from "./common"

// ── Ítems SÍ/NO ─────────────────────────────────────────────────────────────

export interface MarkItemsInput extends Base {
  marks: Array<{ itemId: string; done: OtItemDone; note: string | null }>
  added: Array<{ id?: string; kind: OtItemKind; description: string }>
  /** Teléfono: cuándo el mecánico hizo la operación. Una marca de la jefatura posterior a esa hora gana (APP-4). */
  opCreatedAt?: string
}

/** Marca SÍ/NO los ítems pedidos y agrega los que el taller encontró (máx. 12 por lista). */
export async function markWorkOrderItems(actor: WorkOrderActor, input: MarkItemsInput): Promise<LockedResult> {
  return runLocked(actor, { ...input, clientOpTypes: CLIENT_OP_EVENTS.items }, async (ctx) => {
    assertAct(canEditExecution(actor, accessFactsOf(ctx)))
    if (input.marks.length === 0 && input.added.length === 0) refuse("No hay nada que guardar en los ítems.", "invalid", "marks")
    const items = await ctx.tx.select().from(mantWorkOrderItems).where(eq(mantWorkOrderItems.workOrderId, ctx.ot.id))
    const byId = new Map(items.map((item) => [item.id, item]))

    for (const mark of input.marks) {
      if (!byId.has(mark.itemId)) refuse("Un ítem ya no existe en esta OT. Recarga y vuelve a marcar.", "invalid", "marks")
    }
    const addedClean = input.added.map((entry) => ({ ...entry, description: entry.description.trim() }))
    const foreignIds = addedClean.map((entry) => entry.id).filter((id): id is string => !!id && !byId.has(id))
    if (foreignIds.length) {
      const taken = await ctx.tx.select({ id: mantWorkOrderItems.id }).from(mantWorkOrderItems).where(inArray(mantWorkOrderItems.id, foreignIds))
      if (taken.length) refuse("Ese ítem ya pertenece a otra orden de trabajo.", "invalid", "added")
    }
    // Un ítem agregado que ya estaba (mismo id) es un reenvío: no se duplica.
    const fresh = addedClean.filter((entry) => !entry.id || !byId.has(entry.id))
    for (const kind of ["anexo", "mantencion"] as const) {
      const count = items.filter((item) => item.kind === kind).length + fresh.filter((entry) => entry.kind === kind).length
      if (count > OT_ITEM_MAX_PER_KIND) refuse(`Máximo ${OT_ITEM_MAX_PER_KIND} ítems por lista, como el talonario.`, "invalid", "added")
    }

    const markedAt = nowIso()
    // APP-4: ítem por ítem, una marca del teléfono no pisa la que se hizo DESPUÉS de su operación (gana la más reciente).
    const opAt = input.opCreatedAt ? new Date(input.opCreatedAt).getTime() : null
    const applied = input.marks.filter((mark) => {
      const previousMark = byId.get(mark.itemId)?.markedAt
      return !(opAt !== null && previousMark && new Date(previousMark).getTime() > opAt)
    })
    for (const mark of applied) {
      await ctx.tx.update(mantWorkOrderItems).set({
        done: mark.done, note: mark.note?.trim() || null, markedByUserId: actor.userId, markedAt,
      }).where(eq(mantWorkOrderItems.id, mark.itemId))
    }
    const rows = fresh.map((entry, index) => {
      const sameKind = items.filter((item) => item.kind === entry.kind)
      const sortOrder = Math.max(-1, ...sameKind.map((item) => item.sortOrder)) + 1 + fresh.slice(0, index).filter((other) => other.kind === entry.kind).length
      return {
        id: entry.id ?? nanoid(), workOrderId: ctx.ot.id, kind: entry.kind, origin: "taller" as const,
        description: entry.description, sortOrder, createdByUserId: actor.userId,
      }
    })
    if (rows.length) await ctx.tx.insert(mantWorkOrderItems).values(rows)

    const events: Array<{ type: "items_marked" | "item_added"; changeSet: Record<string, unknown>; clientOpId?: string }> = []
    if (applied.length) {
      events.push({
        type: "items_marked",
        changeSet: { marks: applied.map((mark) => ({ itemId: mark.itemId, description: byId.get(mark.itemId)?.description, done: mark.done, note: mark.note })) },
      })
    }
    if (rows.length) events.push({ type: "item_added", changeSet: { added: rows.map((row) => ({ id: row.id, kind: row.kind, description: row.description })) } })
    // Sin eventos no queda `client_op_id` que reconocer y el teléfono reenvía la operación
    // para siempre (hallazgo 3.3). El caso real es reenviar ítems que ya se habían agregado:
    // se deja un `items_marked` vacío como marca de «esta operación ya se aplicó». Desde la
    // web no se llega acá: sus ítems agregados no llevan id, así que siempre son nuevos.
    if (events.length === 0) events.push({ type: "items_marked", changeSet: { marks: [], added: [] } })
    // Un solo evento lleva la clave de la operación; los demás cuelgan de ella.
    const tagged = events.map((event, index) => ({
      ...event,
      clientOpId: input.clientOpId ? (index === 0 ? input.clientOpId : `${input.clientOpId}#${event.type}`) : undefined,
    }))
    const row = await applyChange(ctx, {}, tagged)
    return { row }
  })
}
