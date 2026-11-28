import { and, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm"
import type { Tx } from "@/db"
import { mantDrivers, mantWorkOrderItems, mantWorkOrders, mantWorkshops, worksites } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { getOperationalSettings } from "@/lib/services/system-settings"
import type { WorkOrderEntryPayload } from "@/lib/mantencion/contracts"
import { checkReading } from "@/lib/mantencion/readings"
import type { MantReading, MantUnit } from "@/lib/mantencion/types"
import {
  hasAtMostDecimals, OT_ITEM_MAX_PER_KIND, OT_LABOR_HOURS_MAX, OT_TRANSITIONS, type OtItemDone, type OtItemKind, type OtTransition,
} from "@/lib/mantencion/work-order-states"
import type { EditWorkOrderInput, ReclassifyWorkOrderInput } from "@/lib/mantencion/work-order-schemas"
import { isValidReason, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { todayInChile } from "@/lib/utils"
import {
  canActOnWorkOrder, canEditExecution, canEditRequest, canReclassifyWorkOrder, type AccessCheck,
} from "./access"
import { activateWorkOrderCapaEvidence, releaseWorkOrderCapaOnVoid, supersedeWorkOrderCapaEvidence } from "./capa-link"
import {
  accessFactsOf, applyChange, assertNotFuture, CLIENT_OP_EVENTS, FUTURE_TOLERANCE_MS, linkedRecordState, planFor, refuse, runLocked,
  type LockedContext, type LockedResult, type OtRow,
} from "./core"
import { checkClassification, checkRequestFields, itemRows, normalizeItems } from "./create"
import { releaseWorkOrderAllocationsTx } from "../parts"
import { rejectOpenLinesOfWorkOrderTx } from "../parts-notes/line-rejection"
import { loadVehicleHistory } from "../records-create-context"
import { findAssignableMechanic } from "./mechanics"
import { markVehicleInWorkshop, markVehicleOutOfWorkshop } from "./vehicle-status"
import type { WorkOrderActor } from "./types"

/**
 * Una función por transición de la OT. Todas siguen el mismo patrón
 * (`runLocked`): bloquear el equipo y luego la OT, comprobar la versión que la
 * web esperaba, comprobar permiso + regla de actor + alcance
 * (`canActOnWorkOrder`), aplicar el cambio con `version + 1`, dejar el evento y
 * la bitácora, y devolver los avisos para enviarlos DESPUÉS del commit.
 *
 * La web manda `expectedVersion` (si otra sesión cambió la OT, se responde «La
 * OT cambió en otra sesión»); el teléfono no la manda: guarda el estado bajo
 * bloqueo y rechaza lo que ya no corresponde. `clientOpId` es la clave de
 * idempotencia de las operaciones del teléfono (`mant_work_order_events`).
 */

export interface Base {
  workOrderId: string
  expectedVersion?: number
  /** Operación del teléfono: queda en el evento principal y hace idempotente el reenvío. */
  clientOpId?: string
}

const nowIso = () => new Date().toISOString()

function assertAct(check: AccessCheck): void {
  if (!check.ok) refuse(check.message, check.code)
}

function assertReason(transition: OtTransition, reason: string | null | undefined): string {
  const text = (reason ?? "").trim()
  if (OT_TRANSITIONS[transition].requiresReason && text.length < REASON_MIN_LENGTH) {
    refuse(`Escribe un motivo de al menos ${REASON_MIN_LENGTH} caracteres.`, "invalid", "reason")
  }
  return text
}

/** Horas hombre: entre 0 y el tope, con como máximo dos decimales (`numeric(8,2)`). Se rechaza, no se redondea (OT-9). */
function assertLaborHours(value: number | null): void {
  if (value === null) return
  if (!Number.isFinite(value) || value < 0 || value > OT_LABOR_HOURS_MAX) {
    refuse(`Las horas hombre deben estar entre 0 y ${OT_LABOR_HOURS_MAX.toLocaleString("es-CL")}.`, "invalid", "laborHours")
  }
  if (!hasAtMostDecimals(value, 2)) refuse("Usa como máximo dos decimales en las horas hombre.", "invalid", "laborHours")
}

// ── Asignación ──────────────────────────────────────────────────────────────

/** Asigna, reasigna (también en taller) o desasigna a un mecánico: sólo `mant:ot:manage`. */
export async function assignWorkOrder(actor: WorkOrderActor, input: Base & { assignedToUserId: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "assign"))
    if (!(await findAssignableMechanic(ctx.tx, input.assignedToUserId))) {
      refuse("Ese mecánico no existe, está inactivo o no puede ejecutar órdenes de trabajo.", "invalid", "assignedToUserId")
    }
    // `assigneeChanged` se calcula bajo bloqueo: asignar a quien ya la tiene no deja evento ni aviso.
    if (ctx.ot.assignedToUserId === input.assignedToUserId) return { row: ctx.ot }
    const target = ctx.ot.status === "solicitada" ? "asignada" : ctx.ot.status
    const row = await applyChange(ctx, {
      status: target,
      assignedToUserId: input.assignedToUserId,
      assignedByUserId: actor.userId,
      assignedAt: nowIso(),
    }, [{ type: "assigned", changeSet: { from: ctx.ot.assignedToUserId, to: input.assignedToUserId }, clientOpId: input.clientOpId }])
    // El mecánico anterior también se entera: antes seguía creyendo que la OT era suya. El aviso
    // `unassigned` le llega a él (el plan lleva al que la tenía, no al nuevo) y dice que fue reasignada.
    const previous = ctx.ot.assignedToUserId
    return {
      row,
      notify: [
        planFor(row, "assigned", actor),
        ...(previous ? [{ ...planFor(row, "unassigned", actor), assigneeUserId: previous, reassigned: true }] : []),
      ],
    }
  })
}

/** Devuelve la OT a «por asignar» (sólo desde «asignada», antes del ingreso a taller). */
export async function unassignWorkOrder(actor: WorkOrderActor, input: Base): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "unassign"))
    const row = await applyChange(ctx, {
      status: "solicitada",
      assignedToUserId: null,
      assignedByUserId: null,
      assignedAt: null,
    }, [{ type: "unassigned", changeSet: { from: ctx.ot.assignedToUserId }, clientOpId: input.clientOpId }])
    // El aviso va al mecánico que la tenía: la fila ya no trae asignado.
    return { row, notify: ctx.ot.assignedToUserId ? [{ ...planFor(row, "unassigned", actor), assigneeUserId: ctx.ot.assignedToUserId }] : undefined }
  })
}

// ── Ingreso a taller ────────────────────────────────────────────────────────

interface EntryFields {
  workshopKind: "interno" | "externo"
  workshopId: string | null
  workshopName: string
  workshopManagerName: string | null
  operatorDriverId: string | null
  operatorName: string | null
  workshopEntryAt: string
  entryOdometer: number | null
  entryHourmeter: number | null
  estimatedDeliveryDate: string
}

/**
 * Lo que el INGRESO necesita del equipo, leído bajo su bloqueo. `unit` es la VIGENTE (perfil o tipo): la OT guarda
 * la unidad sellada al crearla y no manda (OT-15).
 */
interface EntryVehicle {
  vehicleId: string
  unit: MantUnit
  initial: MantReading | null
}

interface EntryOptions {
  vehicle: EntryVehicle
  /** El ingreso ya guardado en la OT: al corregir, taller y conductor sólo se revalidan si cambian (OT-4). */
  previous?: OtRow
  /**
   * Salto de lectura: `true` = confirmado en el PC; `false` = sin confirmar, se rechaza; `null` = el canal no puede
   * confirmarlo (el teléfono: su contrato no tiene el campo), así que se guarda con el salto a la vista.
   */
  jumpConfirmed: boolean | null
  /** Teléfono: una hora adelantada más de la tolerancia se recorta a la del servidor, con constancia (OT-5). */
  clampFuture: boolean
}

interface EntryNotes {
  /** Salto respecto de la última lectura vigente, con su confirmación (`null` = el teléfono no la informa). */
  readingJump: { delta: number; previous: { value: number; date: string; source: string }; confirmed: boolean | null } | null
  /** Hora que el teléfono adelantó y el servidor recortó a ahora. */
  clamped: { field: "entryAt" | "exitAt"; from: string } | null
}

/** La hora del canal, o la del servidor si el teléfono la adelanta más que la tolerancia (OT-5). Lo web se rechaza. */
export function instantOrClamp(
  value: string,
  field: "entryAt" | "exitAt",
  clampFuture: boolean,
  message: string,
): { at: Date; clamped: EntryNotes["clamped"] } {
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) refuse(message, "invalid", field)
  if (at.getTime() <= Date.now() + FUTURE_TOLERANCE_MS) return { at, clamped: null }
  if (!clampFuture) refuse(message, "invalid", field)
  return { at: new Date(), clamped: { field, from: at.toISOString() } }
}

function entryOptionsOf(actor: WorkOrderActor, ctx: LockedContext, readingJumpConfirmed: boolean | undefined, previous?: OtRow): EntryOptions {
  const phone = !!actor.deviceId
  return {
    vehicle: {
      vehicleId: ctx.ot.vehicleId,
      unit: ctx.vehicle?.unit ?? ctx.ot.equipmentSnapshot.unit,
      initial: ctx.vehicle?.initial ?? null,
    },
    previous,
    // El teléfono no manda la confirmación; la web la exige (`readingJumpConfirmed`).
    jumpConfirmed: phone ? null : readingJumpConfirmed === true,
    clampFuture: phone,
  }
}

const notesChangeSet = (notes: EntryNotes): Record<string, unknown> => ({
  ...(notes.readingJump ? { readingJump: notes.readingJump } : {}),
  ...(notes.clamped ? { clamped: notes.clamped } : {}),
})

/**
 * Valida el INGRESO A TALLER y resuelve los nombres (snapshot) del taller y del operador.
 * La lectura sigue la misma regla que los registros (EQ-2): contra la historia vigente del equipo, no baja de la
 * última lectura ni pasa la siguiente, y un salto exige confirmación explícita (salvo el teléfono, ver `EntryOptions`).
 */
async function resolveEntry(tx: Tx, ot: OtRow, entry: WorkOrderEntryPayload, opts: EntryOptions): Promise<{ fields: EntryFields; notes: EntryNotes }> {
  const { unit } = opts.vehicle
  // La lectura que vale es la de la unidad VIGENTE del equipo: km → odómetro, h → horómetro.
  const reading = unit === "km" ? entry.odometer : entry.hourmeter
  const readingField = unit === "km" ? "odometer" : "hourmeter"
  if (reading === null || reading === undefined) {
    refuse(unit === "km" ? "Falta el kilometraje de ingreso." : "Faltan las horas del horómetro de ingreso.", "invalid", readingField)
  }
  const clock = instantOrClamp(entry.entryAt, "entryAt", opts.clampFuture, "La fecha y hora de ingreso no pueden ser futuras.")
  const entryAt = clock.at
  if (entry.estimatedDeliveryDate < todayInChile(entryAt)) {
    refuse("La fecha estimada de entrega no puede ser anterior al ingreso.", "invalid", "estimatedDeliveryDate")
  }

  // EQ-2: la lectura de ingreso sigue la regla de los registros (retroceso, salto y confirmación).
  const history = await loadVehicleHistory(tx, opts.vehicle.vehicleId)
  const check = checkReading({
    value: reading, workDate: todayInChile(entryAt), unit, readings: history.readings, initial: opts.vehicle.initial,
  })
  if (!check.ok) refuse(check.message, "invalid", readingField)
  let readingJump: EntryNotes["readingJump"] = null
  if (check.jump && check.previous) {
    if (opts.jumpConfirmed === false) refuse(`${check.jump.question} Confírmalo para registrar el ingreso.`, "invalid", readingField)
    readingJump = {
      delta: check.jump.delta,
      previous: { value: check.previous.value, date: check.previous.date, source: check.previous.source },
      confirmed: opts.jumpConfirmed,
    }
  }

  // OT-4: taller y conductor sólo se revalidan si la corrección los cambia; si no, un taller o un conductor ya dado de baja
  // dejaba corregir la lectura sin poder hacerlo.
  const previous = opts.previous
  let workshopId: string | null = null
  let workshopName = "Taller interno"
  if (entry.workshopKind === "externo") {
    if (!entry.workshopId) refuse("Elige el taller externo.", "invalid", "workshopId")
    if (previous && previous.workshopKind === "externo" && previous.workshopId === entry.workshopId && previous.workshopName) {
      workshopId = entry.workshopId
      workshopName = previous.workshopName
    } else {
      const [workshop] = await tx
        .select({ id: mantWorkshops.id, name: mantWorkshops.name })
        .from(mantWorkshops)
        .where(and(eq(mantWorkshops.id, entry.workshopId), eq(mantWorkshops.isActive, true)))
        .limit(1)
      if (!workshop) refuse("Ese taller ya no está disponible. Actualiza y vuelve a elegirlo.", "invalid", "workshopId")
      workshopId = workshop.id
      workshopName = workshop.name
    }
  }

  let operatorName = entry.operatorName?.trim() || null
  if (entry.operatorDriverId) {
    if (previous && previous.operatorDriverId === entry.operatorDriverId) {
      operatorName = previous.operatorName
    } else {
      const [driver] = await tx
        .select({ name: mantDrivers.name })
        .from(mantDrivers)
        .where(and(eq(mantDrivers.id, entry.operatorDriverId), eq(mantDrivers.isActive, true)))
        .limit(1)
      if (!driver) refuse("Ese operador ya no está disponible. Actualiza y vuelve a elegirlo.", "invalid", "operatorDriverId")
      operatorName = driver.name
    }
  }

  return {
    fields: {
      workshopKind: entry.workshopKind,
      workshopId,
      workshopName,
      workshopManagerName: entry.workshopManagerName?.trim() || null,
      operatorDriverId: entry.operatorDriverId,
      operatorName,
      workshopEntryAt: entryAt.toISOString(),
      entryOdometer: unit === "km" ? reading : null,
      entryHourmeter: unit === "h" ? reading : null,
      estimatedDeliveryDate: entry.estimatedDeliveryDate,
    },
    notes: { readingJump, clamped: clock.clamped },
  }
}

/** «Ingreso a taller»: asignada → en_ejecucion. El equipo pasa a `mantencion` sólo si hoy está `operativo`. */
export async function startWorkOrder(
  actor: WorkOrderActor,
  input: Base & { entry: WorkOrderEntryPayload; readingJumpConfirmed?: boolean },
): Promise<LockedResult> {
  return runLocked(actor, { ...input, clientOpTypes: CLIENT_OP_EVENTS.start }, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "start"))
    const { fields, notes } = await resolveEntry(ctx.tx, ctx.ot, input.entry, entryOptionsOf(actor, ctx, input.readingJumpConfirmed))
    const row = await applyChange(ctx, {
      status: "en_ejecucion",
      ...fields,
      startedByUserId: actor.userId,
      startedAt: nowIso(),
    }, [{ type: "started", changeSet: { ...fields, ...notesChangeSet(notes) }, clientOpId: input.clientOpId }])
    await markVehicleInWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, actorUserId: actor.userId })
    return { row }
  })
}

const ENTRY_KEYS = [
  "workshopKind", "workshopId", "workshopName", "workshopManagerName", "operatorDriverId", "operatorName",
  "workshopEntryAt", "entryOdometer", "entryHourmeter",
] as const satisfies ReadonlyArray<keyof EntryFields>

/** Corrige el ingreso ya registrado. La fecha estimada tiene su propia acción (lleva motivo e historial). */
export async function updateWorkOrderEntry(
  actor: WorkOrderActor,
  input: Base & { entry: WorkOrderEntryPayload; readingJumpConfirmed?: boolean },
): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canEditExecution(actor, accessFactsOf(ctx)))
    if (input.entry.estimatedDeliveryDate !== ctx.ot.estimatedDeliveryDate) {
      refuse("Para cambiar la fecha estimada de entrega usa «Cambiar fecha estimada»: lleva un motivo y queda en el historial.", "invalid", "estimatedDeliveryDate")
    }
    const { fields, notes } = await resolveEntry(ctx.tx, ctx.ot, input.entry, entryOptionsOf(actor, ctx, input.readingJumpConfirmed, ctx.ot))
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    for (const key of ENTRY_KEYS) {
      const previous = ctx.ot[key]
      const next = fields[key]
      const same = key === "workshopEntryAt" ? new Date(previous as string).getTime() === new Date(next as string).getTime() : previous === next
      if (!same) { before[key] = previous; after[key] = next }
    }
    if (Object.keys(after).length === 0) return { row: ctx.ot }
    const { estimatedDeliveryDate: _unchanged, ...patch } = fields
    const row = await applyChange(ctx, patch, [{ type: "entry_updated", changeSet: { before, after, ...notesChangeSet(notes) }, clientOpId: input.clientOpId }])
    return { row }
  })
}

/** Cambia la «Fec. estimada entrega» de una OT en taller: motivo obligatorio y queda `{from, to}` en el historial. */
export async function changeWorkOrderEstimate(
  actor: WorkOrderActor,
  input: Base & { estimatedDeliveryDate: string; reason: string | null },
): Promise<LockedResult> {
  return runLocked(actor, { ...input, clientOpTypes: CLIENT_OP_EVENTS.estimate }, async (ctx) => {
    assertAct(canEditExecution(actor, accessFactsOf(ctx)))
    const current = ctx.ot.estimatedDeliveryDate
    if (current === input.estimatedDeliveryDate) {
      // APP-3: sin cambio, la operación del teléfono igual deja su evento con el `client_op_id`. Sin él, un reenvío
      // tardío (la respuesta se perdió) no lo reconoce y vuelve a poner la fecha que la jefatura ya cambió.
      if (!input.clientOpId) return { row: ctx.ot }
      const row = await applyChange(ctx, {}, [{
        type: "estimate_changed", changeSet: { from: current, to: current, unchanged: true }, clientOpId: input.clientOpId,
      }])
      return { row }
    }
    const entryDay = ctx.ot.workshopEntryAt ? todayInChile(ctx.ot.workshopEntryAt) : null
    if (entryDay && input.estimatedDeliveryDate < entryDay) {
      refuse("La fecha estimada de entrega no puede ser anterior al ingreso.", "invalid", "estimatedDeliveryDate")
    }
    const reason = (input.reason ?? "").trim()
    if (!isValidReason(reason)) refuse(`Cuenta por qué cambia la fecha estimada (al menos ${REASON_MIN_LENGTH} caracteres).`, "invalid", "reason")
    const row = await applyChange(ctx, { estimatedDeliveryDate: input.estimatedDeliveryDate }, [
      { type: "estimate_changed", reason, changeSet: { from: current, to: input.estimatedDeliveryDate }, clientOpId: input.clientOpId },
    ])
    return { row }
  })
}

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

// ── Salida de taller ────────────────────────────────────────────────────────

/**
 * «Salida taller»: en_ejecucion → trabajo_terminado. Exige todos los ítems
 * marcados y al menos un registro VIGENTE enlazado y firmado después de la
 * última devolución a ejecución (un rechazo o una reapertura); sin rechazo
 * basta cualquiera, porque enlazar ya exige que la OT esté en ejecución.
 */
export async function finishWorkOrder(
  actor: WorkOrderActor,
  input: Base & { exitAt: string; note: string | null; workPerformed?: string | null; laborHours?: number | null },
): Promise<LockedResult> {
  return runLocked(actor, { ...input, clientOpTypes: CLIENT_OP_EVENTS.finish }, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "finish"))
    // Sin fecha de salida no hay término: la OT sigue «En taller».
    if (!input.exitAt || Number.isNaN(Date.parse(input.exitAt))) {
      refuse("Indica la fecha y hora de salida del taller: sin ella el trabajo no se da por terminado.", "invalid", "exitAt")
    }
    const [pending] = await ctx.tx
      .select({ count: sql<number>`count(*)::int` })
      .from(mantWorkOrderItems)
      .where(and(eq(mantWorkOrderItems.workOrderId, ctx.ot.id), isNull(mantWorkOrderItems.done)))
    if ((pending?.count ?? 0) > 0) {
      refuse(`Marca SÍ o NO en todos los ítems antes de terminar (faltan ${pending?.count}).`, "invalid", "items")
    }
    const { since, linked } = await linkedRecordState(ctx.tx, ctx.ot.id)
    if (!linked) {
      refuse(
        since
          ? "Tras la devolución, registra una correctiva o preventiva nueva desde esta OT antes de terminar."
          : "Registra al menos una correctiva o preventiva desde esta OT antes de terminar.",
        "invalid",
        "records",
      )
    }
    // OT-5: una salida adelantada más de la tolerancia del teléfono se recorta a la hora del servidor, con constancia.
    const clock = instantOrClamp(input.exitAt, "exitAt", !!actor.deviceId, "La fecha y hora de salida no pueden ser futuras.")
    const exitAt = clock.at
    if (ctx.ot.workshopEntryAt && exitAt.getTime() < new Date(ctx.ot.workshopEntryAt).getTime()) {
      refuse("La salida de taller no puede ser anterior al ingreso.", "invalid", "exitAt")
    }
    const note = input.note?.trim() || null
    const workPerformed = input.workPerformed?.trim() || null
    const laborHours = input.laborHours ?? null
    assertLaborHours(laborHours)
    if (workPerformed && workPerformed.length > 4000) refuse("El trabajo realizado no puede pasar de 4.000 caracteres.", "invalid", "workPerformed")
    // Sólo se pisa lo que llegó: el mecánico del teléfono (que no lo manda) no borra lo que el PC ya dejó.
    const completion = {
      ...(workPerformed ? { workPerformed } : {}),
      ...(laborHours !== null ? { laborHours } : {}),
    }
    const row = await applyChange(ctx, {
      status: "trabajo_terminado",
      workshopExitAt: exitAt.toISOString(),
      finishedByUserId: actor.userId,
      finishedAt: nowIso(),
      ...completion,
    }, [{
      type: "finished",
      reason: note,
      changeSet: { exitAt: exitAt.toISOString(), rejectionCount: ctx.ot.rejectionCount, ...completion, ...(clock.clamped ? { clamped: clock.clamped } : {}) },
      clientOpId: input.clientOpId,
    }], { newState: completion })
    await markVehicleOutOfWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, workOrderId: row.id, actorUserId: actor.userId })
    return { row, notify: [planFor(row, "finished", actor)] }
  })
}

// ── Recepciones ─────────────────────────────────────────────────────────────

/** «Recepción»: quien retira el equipo del taller (jefatura de mantención o administración de contrato). */
export async function receiveWorkOrder(actor: WorkOrderActor, input: Base & { receivedAt: string; receiverName: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "receive"))
    const receiverName = input.receiverName.trim()
    if (receiverName.length < 2) refuse("Indica el nombre de quien recibe.", "invalid", "receiverName")
    const receivedAt = new Date(input.receivedAt)
    if (ctx.ot.workshopExitAt && receivedAt.getTime() < new Date(ctx.ot.workshopExitAt).getTime()) {
      refuse("La recepción no puede ser anterior a la salida de taller.", "invalid", "receivedAt")
    }
    assertNotFuture(input.receivedAt, "La fecha y hora de recepción no pueden ser futuras.", "receivedAt")
    const row = await applyChange(ctx, {
      status: "recepcionada",
      receivedAt: receivedAt.toISOString(),
      receiverName,
      receivedByUserId: actor.userId,
      receivedRecordedAt: nowIso(),
    }, [{ type: "received", changeSet: { receivedAt: receivedAt.toISOString(), receiverName }, clientOpId: input.clientOpId }])
    return { row, notify: [planFor(row, "received", actor)] }
  })
}

/** Lo que el rechazo y la reapertura limpian de la OT (los valores viejos quedan en el evento). */
const CLEARED = {
  workshopExitAt: null, finishedByUserId: null, finishedAt: null,
  receivedAt: null, receiverName: null, receivedByUserId: null, receivedRecordedAt: null,
  faenaReceivedAt: null, faenaReceiverName: null, faenaReceivedByUserId: null, closedAt: null,
} as const

function previousValues(ot: OtRow) {
  return {
    workshopExitAt: ot.workshopExitAt, finishedAt: ot.finishedAt,
    receivedAt: ot.receivedAt, receiverName: ot.receiverName,
    faenaReceivedAt: ot.faenaReceivedAt, faenaReceiverName: ot.faenaReceiverName,
  }
}

/**
 * Rechazo en la recepción (desde «por recibir») o en la conformidad (desde «por
 * conformidad»): el estado decide cuál. Vuelve a «en taller» con el mismo
 * mecánico, motivo obligatorio, `rejection_count + 1`, y limpia salida y
 * recepciones (los valores viejos quedan en el evento).
 */
export async function rejectWorkOrder(actor: WorkOrderActor, input: Base & { reason: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    const transition: OtTransition = ctx.ot.status === "recepcionada" ? "reject_conformity" : "reject_receipt"
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), transition))
    const reason = assertReason(transition, input.reason)
    const row = await applyChange(ctx, {
      status: "en_ejecucion",
      rejectionCount: ctx.ot.rejectionCount + 1,
      ...CLEARED,
    }, [{
      type: "rejected",
      reason,
      changeSet: {
        stage: transition === "reject_conformity" ? "conformidad" : "recepcion",
        rejectionCount: ctx.ot.rejectionCount + 1,
        previous: previousValues(ctx.ot),
      },
      clientOpId: input.clientOpId,
    }])
    await markVehicleInWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, actorUserId: actor.userId, reason: "Devuelta a taller" })
    return { row, notify: [planFor(row, "rejected", actor, reason)] }
  })
}

/**
 * «Recepción en faena» = conformidad: cierra la OT. La faena del equipo debe
 * ser del usuario (un rol global, cualquiera). Si la OT nació de un hallazgo de
 * inspección, acredita su CAPA y cierra el hallazgo en la misma transacción.
 */
export async function conformWorkOrder(actor: WorkOrderActor, input: Base & { faenaReceivedAt: string; faenaReceiverName: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "conform"))
    const receiverName = input.faenaReceiverName.trim()
    if (receiverName.length < 2) refuse("Indica el nombre de quien recibe en faena.", "invalid", "faenaReceiverName")
    const receivedAt = new Date(input.faenaReceivedAt)
    if (ctx.ot.receivedAt && receivedAt.getTime() < new Date(ctx.ot.receivedAt).getTime()) {
      refuse("La recepción en faena no puede ser anterior a la recepción del equipo.", "invalid", "faenaReceivedAt")
    }
    assertNotFuture(input.faenaReceivedAt, "La fecha y hora de la recepción en faena no pueden ser futuras.", "faenaReceivedAt")
    const closedAt = nowIso()
    const row = await applyChange(ctx, {
      status: "cerrada",
      faenaReceivedAt: receivedAt.toISOString(),
      faenaReceiverName: receiverName,
      faenaReceivedByUserId: actor.userId,
      closedAt,
    }, [{ type: "conformed", changeSet: { faenaReceivedAt: receivedAt.toISOString(), faenaReceiverName: receiverName }, clientOpId: input.clientOpId }])
    await activateWorkOrderCapaEvidence(ctx.tx, {
      workOrder: { id: row.id, folio: row.folio, inspectionFindingId: row.inspectionFindingId },
      actorUserId: actor.userId,
      conformedOn: todayInChile(receivedAt),
    })
    // Las líneas de nota de pedido que nadie alcanzó a resolver ya no tienen a quién llegar: se rechazan solas, con el motivo,
    // en esta misma transacción (NP4-7). Antes de liberar las reservas: la OT, luego las filas de la nota, luego las reservas.
    await rejectOpenLinesOfWorkOrderTx(ctx.tx, { workOrderId: row.id, actor: { userId: actor.userId }, end: { kind: "cerrada" } })
    // Lo reservado para la OT y no usado pasa a stock libre de la faena (ADR mantención 0001, D5). Con la OT ya bloqueada `FOR UPDATE`.
    await releaseWorkOrderAllocationsTx(ctx.tx, { workOrderId: row.id, actorUserId: actor.userId, reason: "OT cerrada" })
    return { row, notify: [planFor(row, "closed", actor)] }
  })
}

// ── Anular y reabrir ────────────────────────────────────────────────────────

/**
 * Anula la OT (jefatura, o quien la creó mientras no ha entrado a taller: «por asignar» o «asignada»). Si estaba en taller,
 * revierte el estado del equipo. Si nació de un hallazgo de inspección, su acción correctiva (CAPA) viva se cancela con el
 * motivo y el hallazgo vuelve a quedar abierto para derivarlo de nuevo (OT-1, `releaseWorkOrderCapaOnVoid`); y Prevención se
 * entera después del commit: aviso al responsable de la CAPA y al inspector (`capa_cancelled`, `notifications.ts`).
 */
export async function voidWorkOrder(actor: WorkOrderActor, input: Base & { reason: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "void"))
    const reason = assertReason("void", input.reason)
    const wasInWorkshop = ctx.ot.status === "en_ejecucion"
    // La CAPA del hallazgo, antes de escribir la OT: el evento de la anulación deja constancia de lo que se canceló.
    const capa = await releaseWorkOrderCapaOnVoid(ctx.tx, {
      workOrder: { id: ctx.ot.id, folio: ctx.ot.folio, inspectionFindingId: ctx.ot.inspectionFindingId },
      actorUserId: actor.userId,
      reason,
    })
    const row = await applyChange(ctx, {
      status: "anulada",
      voidedByUserId: actor.userId,
      voidedAt: nowIso(),
      voidReason: reason,
    }, [{ type: "voided", reason, changeSet: capa ? { capaCancelled: capa } : null, clientOpId: input.clientOpId }], {
      reason,
      ...(capa ? { newState: { capaCancelled: capa.capaCode, findingId: capa.findingId } } : {}),
    })
    if (wasInWorkshop) {
      await markVehicleOutOfWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, workOrderId: row.id, actorUserId: actor.userId, reason: "OT anulada" })
    }
    // Las líneas de nota de pedido sin resolver se rechazan solas con el motivo de la anulación, en esta misma transacción (NP4-7).
    await rejectOpenLinesOfWorkOrderTx(ctx.tx, { workOrderId: row.id, actor: { userId: actor.userId }, end: { kind: "anulada", reason } })
    // Anulada, la OT ya no usará lo reservado: pasa a stock libre de la faena (ADR mantención 0001, D5).
    await releaseWorkOrderAllocationsTx(ctx.tx, { workOrderId: row.id, actorUserId: actor.userId, reason: `OT anulada: ${reason}` })
    // Al mecánico asignado (que ya cuenta con ella) y a quien la solicitó. Si la anulación canceló la CAPA del hallazgo, Prevención
    // también se entera (D18): al responsable de la acción y al inspector de la inspección, después del commit y sin repetirse.
    return {
      row,
      notify: [
        planFor(row, "voided", actor, reason),
        ...(capa ? [{ ...planFor(row, "capa_cancelled", actor, reason), capa: { capaActionId: capa.capaActionId, capaCode: capa.capaCode, findingId: capa.findingId } }] : []),
      ],
    }
  })
}

/** Reabre una OT cerrada (jefatura): vuelve a taller, supersede la evidencia de la CAPA y el equipo vuelve a `mantencion`. */
export async function reopenWorkOrder(actor: WorkOrderActor, input: Base & { reason: string }): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canActOnWorkOrder(actor, accessFactsOf(ctx), "reopen"))
    const reason = assertReason("reopen", input.reason)
    // Un hallazgo puede tener una OT cerrada y otra viva (re-derivado tras cancelar la CAPA):
    // reabrir la vieja chocaría con el índice único y mezclaría dos intervenciones.
    if (ctx.ot.inspectionFindingId) {
      const [live] = await ctx.tx.select({ folio: mantWorkOrders.folio }).from(mantWorkOrders).where(and(
        eq(mantWorkOrders.inspectionFindingId, ctx.ot.inspectionFindingId),
        ne(mantWorkOrders.id, ctx.ot.id),
        notInArray(mantWorkOrders.status, ["anulada", "cerrada"]),
      )).limit(1)
      if (live) refuse(`El hallazgo ya tiene otra OT abierta (${live.folio}): sigue el trabajo en esa en vez de reabrir ésta.`, "conflict")
    }
    await supersedeWorkOrderCapaEvidence(ctx.tx, {
      workOrder: { id: ctx.ot.id, inspectionFindingId: ctx.ot.inspectionFindingId },
      actorUserId: actor.userId,
      reason,
    })
    const row = await applyChange(ctx, { status: "en_ejecucion", ...CLEARED }, [{
      type: "reopened", reason, changeSet: { previous: previousValues(ctx.ot) }, clientOpId: input.clientOpId,
    }], { reason })
    await markVehicleInWorkshop(ctx.tx, { vehicleId: row.vehicleId, folio: row.folio, actorUserId: actor.userId, reason: "Reabierta" })
    return { row, notify: [planFor(row, "reopened", actor, reason)] }
  })
}

// ── Editar la solicitud ─────────────────────────────────────────────────────

function summarize(ot: OtRow) {
  return {
    repair: ot.repair, maintenance: ot.maintenance, requestDate: ot.requestDate, requesterName: ot.requesterName,
    repairDescription: ot.repairDescription, observations: ot.observations,
    actionType: ot.actionType, specialties: ot.specialties, executionWorksiteId: ot.executionWorksiteId,
  }
}

/** Edita la cabecera y los ítems pedidos mientras la OT está «por asignar» o «asignada». */
export async function editWorkOrderRequest(actor: WorkOrderActor, input: EditWorkOrderInput): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canEditRequest(actor, accessFactsOf(ctx)))
    checkRequestFields(input)
    const { mantencionActionTypeRequired } = await getOperationalSettings(ctx.tx)
    // Un campo que el llamador no manda (undefined) se conserva; sólo `null` lo borra.
    const keep = {
      actionType: input.actionType === undefined ? ctx.ot.actionType : input.actionType,
      specialties: input.specialties === undefined ? ctx.ot.specialties : input.specialties,
      executionWorksiteId: input.executionWorksiteId === undefined ? ctx.ot.executionWorksiteId : input.executionWorksiteId,
    }
    const classification = await checkClassification(ctx.tx, keep, {
      imputationWorksiteId: ctx.ot.worksiteId, required: mantencionActionTypeRequired === 1, previousActionType: ctx.ot.actionType,
      previousExecutionWorksiteId: ctx.ot.executionWorksiteId, isEdit: true,
    })
    // Los ítems de un tipo desmarcado no se guardan (OT-5): sólo cuentan los de REPARACIÓN (anexos) y MANTENCIÓN.
    const items = normalizeItems(input.repair ? input.annexItems : [], input.maintenance ? input.maintenanceItems : [])
    const patch = {
      ...classification,
      repair: input.repair,
      maintenance: input.maintenance,
      requestDate: input.requestDate,
      requesterName: input.requesterName.trim(),
      repairDescription: input.repairDescription?.trim() || null,
      observations: input.observations?.trim() || null,
    }
    const previousItems = await ctx.tx.select({ kind: mantWorkOrderItems.kind, description: mantWorkOrderItems.description })
      .from(mantWorkOrderItems)
      .where(and(eq(mantWorkOrderItems.workOrderId, ctx.ot.id), eq(mantWorkOrderItems.origin, "solicitud")))
    await ctx.tx.delete(mantWorkOrderItems).where(and(eq(mantWorkOrderItems.workOrderId, ctx.ot.id), eq(mantWorkOrderItems.origin, "solicitud")))
    const rows = itemRows(ctx.ot.id, actor.userId, items)
    if (rows.length) await ctx.tx.insert(mantWorkOrderItems).values(rows)
    const row = await applyChange(ctx, patch, [{
      type: "edited",
      changeSet: {
        before: summarize(ctx.ot),
        after: patch,
        items: { before: previousItems, after: rows.map((item) => ({ kind: item.kind, description: item.description })) },
      },
    }], { oldState: summarize(ctx.ot), newState: patch })
    return { row }
  })
}

// ── Corregir la clasificación ───────────────────────────────────────────────

const sameList = (a: readonly string[] | null | undefined, b: readonly string[] | null | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])

/**
 * Corrige tipo de acción, especialidades, faena de ejecución y, si la OT ya pasó por la salida de
 * taller, horas hombre. Es la puerta para lo que «Editar orden» ya no alcanza (OT en taller, por
 * recibir, por conformidad o cerrada): sólo `mant:ot:manage`, en cualquier estado salvo anulada, con
 * motivo, y deja el evento `edited` con `scope: "clasificacion"` y qué cambió (antes → después). No
 * toca el estado ni la versión de nadie más: sólo `version + 1`. Un campo no enviado (`undefined`) se
 * conserva; `null` lo borra. Nada de esto viaja por la sincronización del teléfono.
 */
export async function reclassifyWorkOrder(actor: WorkOrderActor, input: ReclassifyWorkOrderInput): Promise<LockedResult> {
  return runLocked(actor, input, async (ctx) => {
    assertAct(canReclassifyWorkOrder(actor, accessFactsOf(ctx)))
    const reason = (input.reason ?? "").trim()
    if (!isValidReason(reason)) refuse(`Escribe un motivo de al menos ${REASON_MIN_LENGTH} caracteres.`, "invalid", "reason")
    const { mantencionActionTypeRequired } = await getOperationalSettings(ctx.tx)
    const ot = ctx.ot
    const keep = {
      actionType: input.actionType === undefined ? ot.actionType : input.actionType,
      specialties: input.specialties === undefined ? ot.specialties : input.specialties,
      executionWorksiteId: input.executionWorksiteId === undefined ? ot.executionWorksiteId : input.executionWorksiteId,
    }
    const classification = await checkClassification(ctx.tx, keep, {
      imputationWorksiteId: ot.worksiteId, required: mantencionActionTypeRequired === 1, previousActionType: ot.actionType,
      previousExecutionWorksiteId: ot.executionWorksiteId, isEdit: true,
    })

    // Las horas hombre se registran al salir del taller: mientras la OT no haya pasado por la salida, no hay qué corregir.
    let laborHours = ot.laborHours
    if (input.laborHours !== undefined && input.laborHours !== ot.laborHours) {
      if (!ot.workshopExitAt) refuse("Las horas hombre se registran en la salida de taller: esta orden todavía no pasa por ahí.", "invalid", "laborHours")
      laborHours = input.laborHours
      assertLaborHours(laborHours)
    }

    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    const patch: Partial<typeof mantWorkOrders.$inferInsert> = {}
    if (classification.actionType !== ot.actionType) {
      before.actionType = ot.actionType; after.actionType = classification.actionType; patch.actionType = classification.actionType
    }
    if (!sameList(classification.specialties, ot.specialties)) {
      before.specialties = ot.specialties ?? []; after.specialties = classification.specialties ?? []; patch.specialties = classification.specialties
    }
    if (classification.executionWorksiteId !== ot.executionWorksiteId) {
      before.executionWorksiteId = ot.executionWorksiteId; after.executionWorksiteId = classification.executionWorksiteId
      patch.executionWorksiteId = classification.executionWorksiteId
      // Los nombres quedan en el evento: el historial no vuelve a buscar una faena que después se desactive.
      const ids = [ot.executionWorksiteId, classification.executionWorksiteId].filter((value): value is string => !!value)
      const names = new Map((ids.length
        ? await ctx.tx.select({ id: worksites.id, name: worksites.name }).from(worksites).where(inArray(worksites.id, ids))
        : []).map((row) => [row.id, row.name]))
      before.executionWorksiteName = ot.executionWorksiteId ? names.get(ot.executionWorksiteId) ?? null : null
      after.executionWorksiteName = classification.executionWorksiteId ? names.get(classification.executionWorksiteId) ?? null : null
    }
    if (laborHours !== ot.laborHours) {
      before.laborHours = ot.laborHours; after.laborHours = laborHours; patch.laborHours = laborHours
    }
    if (Object.keys(after).length === 0) refuse("No cambiaste nada de la clasificación.", "invalid")

    const row = await applyChange(ctx, patch, [{
      type: "edited", reason, changeSet: { scope: "clasificacion", reason, before, after },
    }], { reason, oldState: before, newState: after })
    return { row }
  })
}
