import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { eq, sql } from "drizzle-orm"
import { readFileSync } from "node:fs"
import { NOTE_NEEDS_WORK_ORDER } from "@/lib/mantencion/contracts"
import {
  APROBADOR_ID,
  IDS,
  legacyNote,
  MIGRATION_0405,
  NOW,
  OT_ID,
  eventsOf,
  expectDbError,
  expectInvariant,
  ingress,
  itemRow,
  link,
  makeProduct,
  manualNote,
  noteRow,
  orderFor,
  phoneOtNote,
  refused,
  registerReceipt,
  requestFor,
  resetState,
  setupDatabase,
  testDb,
  viewerOf,
} from "./np-transiciones-fixtures"

vi.mock("@/db", () => ({
  get db() { return (globalThis as { __db?: unknown }).__db },
  get Tx() { return undefined },
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => undefined),
  sendBatchEmails: vi.fn(async () => undefined),
  getAppBaseUrl: () => "http://localhost",
}))

const transitions = await import("@/lib/services/mantencion/parts-notes/transitions")
const manual = await import("@/lib/services/mantencion/parts-notes/create-manual")
const context = await import("@/lib/services/mantencion/parts-notes/context")
const query = await import("@/lib/services/mantencion/parts-notes/query")
const { allowedNoteActions } = transitions
const resolver = await import("@/lib/services/mantencion/parts-notes/resolve")
const voidOwn = await import("@/lib/services/mantencion/parts-notes/void-own")

/**
 * Transiciones de cabecera de la nota de pedido (ADR 0001, 2026-11-27) contra Postgres de verdad: cada acción válida e
 * inválida por estado, el motivo, el permiso, el alcance de faena, la espera, la reapertura, el historial append-only y el
 * backfill de la migración 0405. Tras cada operación se verifica la invariante: el estado de la nota es el de su último
 * evento (el de mayor `seq`). Las notas sin OT están en `np-sin-ot-pglite.test.ts`.
 */

beforeAll(async () => {
  await setupDatabase()
})

beforeEach(resetState)

describe("matriz de acciones de cabecera (función pura)", () => {
  // Aceptar es aprobar (2026-12-02, ADR 0001 D38): `approve`. Resolver (espera, rechazar, anular) es `manage`.
  const manage = { approve: false, manage: true, reopen: false }
  const approver = { approve: true, manage: false, reopen: false }
  const both = { approve: true, manage: true, reopen: true }
  const open = { rejectedLines: 0, workOrderOpen: true }

  it("cada estado ofrece sólo sus acciones válidas, con el permiso y los hechos que piden", () => {
    expect(allowedNoteActions("enviada", manage, open)).toEqual(["en_espera", "rechazar", "anular"])
    expect(allowedNoteActions("enviada", approver, open)).toEqual(["aceptar"])
    expect(allowedNoteActions("aceptada", manage, open)).toEqual(["en_espera", "rechazar", "anular"])
    expect(allowedNoteActions("en_espera", manage, open)).toEqual(["rechazar", "anular"])
    expect(allowedNoteActions("en_espera", approver, open)).toEqual(["aceptar"])
    expect(allowedNoteActions("en_gestion", manage, open)).toEqual(["rechazar", "anular"])
    expect(allowedNoteActions("en_compra", manage, open)).toEqual(["anular"])
    expect(allowedNoteActions("recibida_parcial", manage, open)).toEqual(["anular"])
    for (const status of ["cerrada", "rechazada", "anulada"] as const) {
      expect(allowedNoteActions(status, both, { rejectedLines: 0, workOrderOpen: true }).includes("anular")).toBe(false)
    }
  })

  it("reabrir: sólo una rechazada o una cerrada con líneas rechazadas, de una OT abierta, y con el permiso de reabrir", () => {
    expect(allowedNoteActions("rechazada", both, { rejectedLines: 2, workOrderOpen: true })).toEqual(["reabrir"])
    expect(allowedNoteActions("cerrada", both, { rejectedLines: 1, workOrderOpen: true })).toEqual(["reabrir"])
    expect(allowedNoteActions("cerrada", both, { rejectedLines: 0, workOrderOpen: true })).toEqual([])
    expect(allowedNoteActions("rechazada", both, { rejectedLines: 2, workOrderOpen: false })).toEqual([])
    expect(allowedNoteActions("rechazada", manage, { rejectedLines: 2, workOrderOpen: true })).toEqual([])
  })

  it("sin permiso de gestión no hay acciones de cabecera; anulada no admite ninguna", () => {
    expect(allowedNoteActions("enviada", { approve: false, manage: false, reopen: false }, open)).toEqual([])
    expect(allowedNoteActions("anulada", both, { rejectedLines: 3, workOrderOpen: true })).toEqual([])
  })
})

describe("la ficha dice qué impide anular, en lectura (UI-NP-1)", () => {
  it("una línea apartada de la bodega impide anular: la ficha lo dice y enlaza la OT donde se libera; sin permiso no se calcula", async () => {
    const jefe = await viewerOf(IDS.jefe)
    // Dos líneas: una se aparta de la bodega y la otra sigue pendiente, así la nota sigue abierta y ofrece «Anular nota».
    const note = await phoneOtNote()
    const [first] = note.itemIds as [string, string]
    const product = await makeProduct("Filtro de combustible")
    await ingress(product, 4)
    expect((await resolver.resolveNoteItemFromStock(jefe, { itemId: first, productId: product, quantity: 2 })).ok).toBe(true)
    const detail = await query.getPartsNote(jefe, note.noteId)
    expect(detail?.actions).toContain("anular")
    expect(detail?.voidBlocker).toMatchObject({ href: `/mantencion/ot/${OT_ID}` })
    expect(detail?.voidBlocker?.text).toContain("libérala en la OT")
    const mecanico = await viewerOf(IDS.mecBio)
    expect((await query.getPartsNote(mecanico, note.noteId))?.voidBlocker ?? null).toBeNull()
  })
})

describe("el rastro de la OT dice qué repuesto y cuánto se rechazó (UI-NP-15)", () => {
  it("rechazar una línea deja en el evento de la OT el repuesto, la cantidad y el código de la nota", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const note = await phoneOtNote()
    const [first] = note.itemIds as [string, string]
    expect((await resolver.rejectNoteItem(jefe, { itemId: first, reason: "Ya hay en la faena" })).ok).toBe(true)
    const events = await testDb.select().from(schema.mantWorkOrderEvents).where(eq(schema.mantWorkOrderEvents.workOrderId, OT_ID))
    const event = events.find((row) => row.type === "parts_note_resolved" && (row.changeSet as Record<string, unknown> | null)?.itemId === first)
    expect(event?.changeSet).toMatchObject({ noteCode: note.code, noteId: note.noteId, itemDescription: "Filtro de aceite", quantity: 2, reason: "Ya hay en la faena" })
  })
})

describe("equipo detenido con OT, como en la app (UI-NP-25; sin OT no hay alta, ADR 0001 D35)", () => {
  it("con OT la nota guarda «equipo detenido» y es urgente; sin OT la web no la da de alta", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const withOt = await manual.createPartsNote(jefe, {
      clientOpId: "op-np25-con-ot", worksiteId: IDS.wsBio, workOrderId: OT_ID, urgent: false, equipmentStopped: true,
      lines: [{ description: "Filtro de aceite", quantity: 2, unitOfMeasure: "unidad" }],
    })
    expect(withOt.ok).toBe(true)
    if (!withOt.ok) return
    // Con OT, el detenido es también urgente: así la nota no queda sin urgencia (B1).
    expect(await noteRow(withOt.noteId)).toMatchObject({ equipmentStopped: true, urgent: true })
    const withoutOt = await manual.createPartsNote(jefe, {
      clientOpId: "op-np25-sin-ot", worksiteId: IDS.wsBio, workOrderId: "", urgent: true, equipmentStopped: true,
      lines: [{ description: "Filtro de aceite", quantity: 2, unitOfMeasure: "unidad" }],
    })
    expect(withoutOt).toMatchObject({ ok: false, message: NOTE_NEEDS_WORK_ORDER })
  })
})

describe("impedimento para anular (UI-NP-1, función pura)", () => {
  // Una compra viva bloquea y enlaza su solicitud; una cancelada o rechazada no. Una línea apartada de la bodega se libera en la OT.
  const purchase = (over: Record<string, unknown>) => ({
    noteItemId: "i-live", requestItemId: "ri-1", status: "approved", requestId: "req-7", requestCode: "SOL-0007",
    requestStatus: "approved", orderId: null, orderCode: null, ...over,
  })

  it("una compra en curso bloquea, dice «Anula primero la solicitud» y enlaza su folio; una compra muerta no bloquea", () => {
    const live = transitions.voidBlockerOf({
      code: "NP-1", workOrder: null,
      items: [{ id: "i-live", description: "Filtro", resolution: "en_compra" }],
      purchases: new Map([["i-live", [purchase({})]]]),
    })
    expect(live).toMatchObject({ text: "Anula primero la solicitud", linkLabel: "SOL-0007", href: "/solicitudes/req-7", target: "solicitud" })
    expect(live!.reason).toContain("anula esa solicitud antes de anular la nota NP-1")

    const dead = transitions.voidBlockerOf({
      code: "NP-1", workOrder: null,
      items: [{ id: "i-dead", description: "Filtro", resolution: "en_compra" }],
      purchases: new Map([["i-dead", [purchase({ noteItemId: "i-dead", status: "rejected", requestStatus: "cancelled", requestId: "req-8", requestCode: "SOL-0008" })]]]),
    })
    expect(dead).toBeNull()
  })

  it("una línea apartada de la bodega bloquea y lleva a la OT donde se libera", () => {
    const blocker = transitions.voidBlockerOf({
      code: "NP-2", workOrder: { id: "ot-9", folio: "OT-9" },
      items: [{ id: "i-stock", description: "Manguera", resolution: "desde_stock" }],
      purchases: new Map(),
    })
    expect(blocker).toMatchObject({ linkLabel: "OT-9", href: "/mantencion/ot/ot-9", target: "ot" })
    expect(blocker!.text).toContain("libérala en la OT")
    expect(transitions.voidBlockerOf({ code: "NP-2", workOrder: null, items: [{ id: "i-stock", description: "Manguera", resolution: "desde_stock" }], purchases: new Map() })).toMatchObject({ href: null, linkLabel: null })
  })

  it("el motivo de anular se pide con el umbral único de 10 caracteres (requireReason de context.ts)", () => {
    expect(() => context.requireReason("123456789", "de la anulación")).toThrow("al menos 10 caracteres")
    expect(context.requireReason("  1234567890  ", "de la anulación")).toBe("1234567890")
  })
})

describe("transiciones de cabecera sobre una nota con OT", () => {
  it("aceptar, poner en espera, aceptar de nuevo, rechazar, reabrir y anular: cada paso deja su estado y su evento", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const note = await phoneOtNote()
    expect(await expectInvariant(note.noteId)).toBe("enviada")

    expect(await transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: note.noteId })).toMatchObject({ ok: true })
    expect(await expectInvariant(note.noteId)).toBe("aceptada")

    expect(await transitions.holdPartsNote(jefe, { noteId: note.noteId, reason: "Falta cotizar el aceite" })).toMatchObject({ ok: true })
    expect(await expectInvariant(note.noteId)).toBe("en_espera")
    expect((await noteRow(note.noteId)).holdReason).toBe("Falta cotizar el aceite")

    // Quien vuelve a aceptar la saca de la espera: sin líneas resueltas, vuelve a «aceptada» y el motivo se borra.
    expect(await transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: note.noteId })).toMatchObject({ ok: true })
    expect(await expectInvariant(note.noteId)).toBe("aceptada")
    expect((await noteRow(note.noteId)).holdReason).toBeNull()

    expect(await transitions.rejectPartsNote(jefe, { noteId: note.noteId, reason: "No corresponde al equipo" })).toMatchObject({ ok: true })
    expect(await expectInvariant(note.noteId)).toBe("rechazada")
    expect((await itemRow(note.itemIds[0]!)).resolution).toBe("rechazada")
    expect((await itemRow(note.itemIds[1]!)).resolution).toBe("rechazada")

    expect(await transitions.reopenPartsNote(jefe, { noteId: note.noteId, reason: "Sí corresponde, se volvió a pedir" })).toMatchObject({ ok: true })
    expect(await expectInvariant(note.noteId)).toBe("enviada")
    expect((await itemRow(note.itemIds[0]!)).resolution).toBe("pendiente")

    expect(await transitions.voidPartsNote(jefe, { noteId: note.noteId, reason: "Se pidió por error" })).toMatchObject({ ok: true })
    expect(await expectInvariant(note.noteId)).toBe("anulada")
    expect(await noteRow(note.noteId)).toMatchObject({ voidReason: "Se pidió por error", voidedByUserId: IDS.jefe })

    // Cada paso queda en el historial, en orden, con quien lo hizo y su motivo.
    const kinds = (await eventsOf(note.noteId)).map((event) => [event.kind, event.toStatus])
    expect(kinds).toEqual([
      ["creada", "enviada"], ["transicion", "aceptada"], ["transicion", "en_espera"], ["transicion", "aceptada"],
      ["transicion", "rechazada"], ["transicion", "enviada"], ["transicion", "anulada"],
    ])
  })

  it("una acción que no vale para el estado se rechaza con su motivo y no escribe nada", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const note = await phoneOtNote()
    await transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: note.noteId })
    expect((await refused(async () => transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: note.noteId }), note.noteId)).message)
      .toBe(`La nota ${note.code} está aceptada: no se puede aceptar.`)
    expect((await refused(() => transitions.reopenPartsNote(jefe, { noteId: note.noteId, reason: "Motivo de prueba" }), note.noteId)).message)
      .toBe(`La nota ${note.code} está aceptada: no se puede reabrir.`)

    await transitions.voidPartsNote(jefe, { noteId: note.noteId, reason: "Se pidió por error" })
    expect((await refused(() => transitions.holdPartsNote(jefe, { noteId: note.noteId, reason: "Espera tardía" }), note.noteId)).message)
      .toBe(`La nota ${note.code} ya está anulada.`)
  })

  it("el motivo es obligatorio (al menos 10 caracteres) para poner en espera, rechazar, anular y reabrir", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const note = await phoneOtNote()
    expect(await refused(() => transitions.holdPartsNote(jefe, { noteId: note.noteId, reason: "  abc " }), note.noteId))
      .toEqual({ message: "Escribe el motivo de la espera (al menos 10 caracteres).", field: "reason" })
    expect(await refused(() => transitions.rejectPartsNote(jefe, { noteId: note.noteId }), note.noteId))
      .toEqual({ message: "Escribe el motivo del rechazo (al menos 10 caracteres).", field: "reason" })
    expect(await refused(() => transitions.voidPartsNote(jefe, { noteId: note.noteId, reason: "    " }), note.noteId))
      .toEqual({ message: "Escribe el motivo de la anulación (al menos 10 caracteres).", field: "reason" })
    // Aceptar no pide motivo.
    expect(await transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: note.noteId })).toMatchObject({ ok: true })
  })

  it("sin permiso de gestión no se actúa; reabrir exige su propio permiso; otra faena queda fuera", async () => {
    const note = await phoneOtNote()
    const mechanic = await viewerOf(IDS.mecBio)
    expect((await refused(() => transitions.acceptPartsNote(mechanic, { noteId: note.noteId }), note.noteId)).message)
      .toBe("No tienes permiso para aprobar notas de pedido.")

    const supervisor = await viewerOf(IDS.supBio)
    await transitions.rejectPartsNote(await viewerOf(IDS.jefe), { noteId: note.noteId, reason: "No corresponde al equipo" })
    expect((await refused(() => transitions.reopenPartsNote(supervisor, { noteId: note.noteId, reason: "Motivo de prueba" }), note.noteId)).message)
      .toBe("No tienes permiso para reabrir notas de pedido.")

    // Una faena que no es del alcance de quien actúa: Cholguán para el supervisor de Biodiversa.
    const cho = await legacyNote([{ description: "Bomba hidráulica especial", quantity: 1 }], IDS.jefe)
    await testDb.update(schema.mantPartsNotes).set({ worksiteId: IDS.wsCho }).where(eq(schema.mantPartsNotes.id, cho.noteId))
    // Aprobar exige el permiso de aprobar: el alcance se prueba con un aprobador de Biodiversa, no con el supervisor.
    const bioApprover = { ...(await viewerOf(APROBADOR_ID)), worksiteIds: [IDS.wsBio], isGlobal: false }
    const choReason = await refused(() => transitions.acceptPartsNote(bioApprover, { noteId: cho.noteId }), cho.noteId)
    expect(choReason.message).toBe("Esta nota de pedido es de una faena que no es de tu alcance.")
  })

  it("en espera: las líneas no se resuelven; sí se puede rechazar la nota entera", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const filter = await makeProduct("Filtro de aceite")
    await ingress(filter, 5)
    const note = await phoneOtNote()
    await transitions.holdPartsNote(jefe, { noteId: note.noteId, reason: "Esperando presupuesto" })
    expect(await refused(() => resolver.rejectNoteItem(jefe, { itemId: note.itemIds[0]!, reason: "Ya no hace falta" }), note.noteId))
      .toMatchObject({ message: "La nota está en espera: acéptala primero." })
    expect(await refused(() => resolver.resolveNoteItemFromStock(jefe, { itemId: note.itemIds[0]!, productId: filter, quantity: 1 }), note.noteId))
      .toMatchObject({ message: "La nota está en espera: acéptala primero." })

    expect(await transitions.rejectPartsNote(jefe, { noteId: note.noteId, reason: "El equipo ya no lo necesita" })).toMatchObject({ ok: true })
    expect(await expectInvariant(note.noteId)).toBe("rechazada")
  })

  it("reabrir una nota cerrada sin líneas rechazadas no pasa: hay que pedir con una nota nueva", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const note = await manualNote([{ description: "Correa de transmisión", quantity: 1 }])
    const [item] = note.itemIds as [string]
    const request = await requestFor(item, "purchased")
    await link(item, request.itemId)
    const product = await makeProduct("Correa de transmisión")
    const order = await orderFor(request.itemId, product, 1)
    await registerReceipt({ purchaseOrderId: order.orderId, receivedBy: IDS.mecBio, stage: "faena", worksiteId: IDS.wsBio, items: [{ purchaseOrderItemId: order.ocItemId, quantityReceived: 1 }] })
    expect(await expectInvariant(note.noteId)).toBe("cerrada")
    expect((await refused(() => transitions.reopenPartsNote(jefe, { noteId: note.noteId, reason: "Se quiere pedir de nuevo" }), note.noteId)).message)
      .toBe("Todo lo pedido ya llegó a la faena: pide con una nota nueva.")
  })

  it("reabrir una rechazada de una OT que ya terminó no pasa: la línea no volvería a nadie", async () => {
    const jefe = await viewerOf(IDS.jefe)
    const note = await phoneOtNote()
    await transitions.rejectPartsNote(jefe, { noteId: note.noteId, reason: "No corresponde al equipo" })
    await testDb.update(schema.mantWorkOrders).set({ status: "anulada", voidedAt: NOW, voidedByUserId: IDS.jefe, voidReason: "Equipo dado de baja" }).where(eq(schema.mantWorkOrders.id, OT_ID))
    const refusal = await refused(() => transitions.reopenPartsNote(jefe, { noteId: note.noteId, reason: "Motivo de prueba" }), note.noteId)
    expect(refusal.message).toBe("La orden OT-TR-1 ya terminó: pide con una nota nueva.")
    await testDb.update(schema.mantWorkOrders).set({ status: "en_ejecucion", voidedAt: null, voidedByUserId: null, voidReason: null }).where(eq(schema.mantWorkOrders.id, OT_ID))
  })
})

describe("el mecánico anula su propio pedido mientras siga «Enviada» (MEC-COR-4)", () => {
  const REASON = "Lo pedí dos veces por error"
  const NOT_FOUND_TEXT = "Esa nota de pedido ya no existe."
  /** Todo lo que deja una anulación: estado, historial, auditoría de la NP y evento de la OT (para probar que repetirla no suma nada). */
  async function footprint(noteId: string) {
    return {
      note: await noteRow(noteId),
      events: await eventsOf(noteId),
      audits: (await testDb.select().from(schema.auditLog)).filter((audit) => audit.entityType === "mant_parts_note" && audit.entityId === noteId),
      otEvents: (await testDb.select().from(schema.mantWorkOrderEvents)).filter((event) => (event.changeSet as { noteId?: string } | null)?.noteId === noteId),
    }
  }

  it("la anula con su motivo sin ningún permiso de jefatura, y la anulación de la web sigue cerrada para él", async () => {
    const note = await phoneOtNote()
    const mechanic = await viewerOf(IDS.mecBio)
    expect(mechanic.permissions).toContain("mant:np:create")
    expect(mechanic.permissions).not.toContain("mant:np:manage")
    // La web no se relajó: el mismo mecánico no puede anular con la acción de jefatura.
    expect((await refused(() => transitions.voidPartsNote(mechanic, { noteId: note.noteId, reason: REASON }), note.noteId)).message)
      .toBe("No tienes permiso para resolver notas de pedido.")

    expect(await voidOwn.voidOwnPartsNote(mechanic, { noteId: note.noteId, reason: `  ${REASON}  ` })).toEqual({ ok: true, message: `Anulaste el pedido ${note.code}.` })
    expect(await expectInvariant(note.noteId)).toBe("anulada")
    expect(await noteRow(note.noteId)).toMatchObject({ voidReason: REASON, voidedByUserId: IDS.mecBio })
    // El mismo cambio de estado que la jefatura: un evento «transición» con quién y por qué.
    const last = (await eventsOf(note.noteId)).at(-1)
    expect(last).toMatchObject({ kind: "transicion", fromStatus: "enviada", toStatus: "anulada", actorUserId: IDS.mecBio, reason: REASON })

    // Y el mismo rastro: la auditoría de la NP (cancelar, con el motivo) y el evento de la OT.
    const { audits, otEvents } = await footprint(note.noteId)
    const cancel = audits.find((audit) => audit.action === "cancel")
    expect(cancel).toMatchObject({ userId: IDS.mecBio, entityCode: note.code, reason: REASON })
    expect(JSON.parse(String(cancel!.oldState))).toEqual({ status: "enviada" })
    expect(JSON.parse(String(cancel!.newState))).toEqual({ status: "anulada", reason: REASON, byRequester: true })
    expect(otEvents.find((event) => (event.changeSet as { status?: string }).status === "anulada")).toMatchObject({ type: "parts_note_resolved", actorUserId: IDS.mecBio, reason: REASON })
  })

  it("repetirla no cambia nada: ni estado, ni historial, ni auditoría (dos corridas dejan cero diferencias)", async () => {
    const note = await phoneOtNote()
    const mechanic = await viewerOf(IDS.mecBio)
    expect((await voidOwn.voidOwnPartsNote(mechanic, { noteId: note.noteId, reason: REASON })).ok).toBe(true)
    const first = await footprint(note.noteId)

    const again = await voidOwn.voidOwnPartsNote(mechanic, { noteId: note.noteId, reason: "Otro motivo distinto, que no debe pisar al primero" })
    expect(again).toEqual({ ok: true, message: `El pedido ${note.code} ya estaba anulado.` })
    expect(await footprint(note.noteId)).toEqual(first)
    expect((await noteRow(note.noteId)).voidReason).toBe(REASON)
    expect(await expectInvariant(note.noteId)).toBe("anulada")
  })

  it("una anulada por la jefatura se contesta igual: ya estaba anulada, y el motivo de la jefatura se conserva", async () => {
    const note = await phoneOtNote()
    expect((await transitions.voidPartsNote(await viewerOf(IDS.jefe), { noteId: note.noteId, reason: "Se pidió con la OT equivocada" })).ok).toBe(true)
    const before = await footprint(note.noteId)
    expect(await voidOwn.voidOwnPartsNote(await viewerOf(IDS.mecBio), { noteId: note.noteId, reason: REASON })).toEqual({ ok: true, message: `El pedido ${note.code} ya estaba anulado.` })
    expect(await footprint(note.noteId)).toEqual(before)
    expect(await noteRow(note.noteId)).toMatchObject({ voidReason: "Se pidió con la OT equivocada", voidedByUserId: IDS.jefe })
  })

  it("sólo quien la pidió: otro mecánico, el supervisor y la jefatura reciben «ya no existe», como con una nota inexistente, y no se escribe nada", async () => {
    const note = await phoneOtNote()
    const messages: Record<string, string> = {}
    for (const userId of [IDS.mecBio2, IDS.jefe, IDS.supBio]) {
      const viewer = await viewerOf(userId)
      messages[userId] = (await refused(() => voidOwn.voidOwnPartsNote(viewer, { noteId: note.noteId, reason: REASON }), note.noteId)).message
    }
    expect(messages).toEqual({ [IDS.mecBio2]: NOT_FOUND_TEXT, [IDS.jefe]: NOT_FOUND_TEXT, [IDS.supBio]: NOT_FOUND_TEXT })
    // El mismo mensaje que una nota inexistente: no se revela que existe.
    expect(await voidOwn.voidOwnPartsNote(await viewerOf(IDS.mecBio), { noteId: "np-que-no-existe", reason: REASON })).toEqual({ ok: false, message: NOT_FOUND_TEXT })
  })

  it("sólo mientras siga «Enviada»: aceptada, en espera o rechazada ya es de la jefatura, y el mensaje manda a pedir la corrección", async () => {
    const mechanic = await viewerOf(IDS.mecBio)
    const jefe = await viewerOf(IDS.jefe)
    const accepted = await phoneOtNote()
    expect((await transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: accepted.noteId })).ok).toBe(true)
    expect((await refused(() => voidOwn.voidOwnPartsNote(mechanic, { noteId: accepted.noteId, reason: REASON }), accepted.noteId)).message)
      .toBe(`El pedido ${accepted.code} ya está «Aceptada»: sólo se anula mientras está «Enviada». Pide la corrección a tu jefatura.`)

    const held = await phoneOtNote()
    expect((await transitions.holdPartsNote(jefe, { noteId: held.noteId, reason: "Falta cotizar el aceite" })).ok).toBe(true)
    expect((await refused(() => voidOwn.voidOwnPartsNote(mechanic, { noteId: held.noteId, reason: REASON }), held.noteId)).message)
      .toBe(`El pedido ${held.code} ya está «En espera»: sólo se anula mientras está «Enviada». Pide la corrección a tu jefatura.`)

    const rejected = await phoneOtNote()
    expect((await transitions.rejectPartsNote(jefe, { noteId: rejected.noteId, reason: "No corresponde al equipo" })).ok).toBe(true)
    expect((await refused(() => voidOwn.voidOwnPartsNote(mechanic, { noteId: rejected.noteId, reason: REASON }), rejected.noteId)).message)
      .toBe(`El pedido ${rejected.code} ya está «Rechazada»: sólo se anula mientras está «Enviada». Pide la corrección a tu jefatura.`)
  })

  it("el motivo es obligatorio (10 caracteres) y sin permiso de pedir repuestos no se anula", async () => {
    const note = await phoneOtNote()
    const mechanic = await viewerOf(IDS.mecBio)
    expect(await refused(() => voidOwn.voidOwnPartsNote(mechanic, { noteId: note.noteId, reason: "  error " }), note.noteId))
      .toEqual({ message: "Escribe el motivo de la anulación (al menos 10 caracteres).", field: "reason" })
    const withoutCreate = await viewerOf(IDS.mecBio, (permissions) => permissions.filter((permission) => permission !== "mant:np:create"))
    expect((await refused(() => voidOwn.voidOwnPartsNote(withoutCreate, { noteId: note.noteId, reason: REASON }), note.noteId)).message)
      .toBe("No tienes permiso para anular pedidos de repuestos.")
  })

  it("una nota sin OT (pedido de taller) del mecánico también se anula, sin evento de OT", async () => {
    const note = await legacyNote([{ description: "Correa de ventilador", quantity: 1 }], IDS.mecBio)
    expect(await voidOwn.voidOwnPartsNote(await viewerOf(IDS.mecBio), { noteId: note.noteId, reason: REASON })).toEqual({ ok: true, message: `Anulaste el pedido ${note.code}.` })
    expect(await expectInvariant(note.noteId)).toBe("anulada")
    expect((await footprint(note.noteId)).otEvents).toEqual([])
  })
})

describe("historial de la nota", () => {
  it("es append-only: un evento no se edita ni se borra", async () => {
    const note = await manualNote()
    const [event] = await eventsOf(note.noteId)
    await expectDbError(() => testDb.update(schema.mantPartsNoteEvents).set({ reason: "cambiado" }).where(eq(schema.mantPartsNoteEvents.id, event!.id)), /append-only/)
    await expectDbError(() => testDb.delete(schema.mantPartsNoteEvents).where(eq(schema.mantPartsNoteEvents.id, event!.id)), /append-only/)
    expect(await eventsOf(note.noteId)).toHaveLength(1)
  })

  it("el backfill de la migración 0405 es idempotente: una nota sin historial recibe UN evento «migrada» con su estado y su fecha", async () => {
    await testDb.insert(schema.mantPartsNotes).values({
      id: "np-tr-old", code: "NP-TR-OLD", workOrderId: OT_ID, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio,
      requestedByUserId: IDS.mecBio, status: "cerrada", createdAt: "2026-10-01T10:00:00.000Z", updatedAt: "2026-10-01T10:00:00.000Z",
    })
    // Las sentencias del propio archivo de la migración (el trozo que inserta el historial), tal cual salen en el repo.
    const migration = readFileSync(MIGRATION_0405, "utf8")
    const backfill = migration.slice(migration.indexOf('INSERT INTO "mant_parts_note_events"'))
    const statement = backfill.split(";")[0]! + ";"
    await testDb.execute(sql.raw(statement))
    await testDb.execute(sql.raw(statement))
    const events = await eventsOf("np-tr-old")
    expect(events.map((event) => [event.kind, event.fromStatus, event.toStatus, new Date(event.createdAt).toISOString()])).toEqual([
      ["migrada", null, "cerrada", "2026-10-01T10:00:00.000Z"],
    ])
  })
})
