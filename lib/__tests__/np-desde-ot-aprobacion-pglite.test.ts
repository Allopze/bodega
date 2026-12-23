import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { eq, sql } from "drizzle-orm"
import type { Session } from "next-auth"
import * as schema from "@/db/schema"
import type { Tx } from "@/db"
import { NOTE_NEEDS_WORK_ORDER } from "@/lib/mantencion/contracts"
import { SYSTEM_PERMISSIONS, SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES } from "@/lib/auth/system-rbac"
import { mantencionEquiposModule } from "@/modules/mantencion-equipos/manifest"
import {
  APROBADOR_ID,
  IDS,
  NOW,
  OT_ID,
  SNAPSHOT,
  contextOf,
  eventsOf,
  expectDbError,
  expectInvariant,
  ingress,
  insertLegacyNote,
  insertOt,
  itemRow,
  link,
  makeProduct,
  noteValues,
  opId,
  phoneNote,
  phoneOtNote,
  refused,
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
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => undefined),
  sendBatchEmails: vi.fn(async () => undefined),
  getAppBaseUrl: () => "http://localhost",
}))

const transitions = await import("@/lib/services/mantencion/parts-notes/transitions")
const sendToPurchase = await import("@/lib/services/mantencion/parts-notes/send-to-purchase")
const resolve = await import("@/lib/services/mantencion/parts-notes/resolve")
const query = await import("@/lib/services/mantencion/parts-notes/query")
const create = await import("@/lib/services/mantencion/parts-notes/create")
const manual = await import("@/lib/services/mantencion/parts-notes/create-manual")
const parts = await import("@/lib/services/mantencion/parts")
const otTransitions = await import("@/lib/services/mantencion/work-orders/transitions")
const { unlinkNoteItemsFromRequestTx } = await import("@/lib/services/mantencion/parts-notes/request-link")

/**
 * Regla de la nota de pedido desde una OT (ADR 0001, D35 y D36, 2026-12-02), contra Postgres (PGlite) con los servicios reales:
 *  - una NP nace de una OT: el teléfono y la web la rechazan sin escribir nada, y la base lo exige;
 *  - las notas sin OT anteriores (y las importadas) se conservan: se leen, se reenvían y se siguen resolviendo;
 *  - aprobar (aceptar, enviar a compra) exige `mant:np:approve` y el alcance de la faena, validados en el servidor;
 *  - una OT no se cierra con líneas pendientes de recepción; al rechazarlas o anular la nota con motivo, sí cierra;
 *  - lo que una OT consume sale de la faena que abastece su NP: la de ejecución si la tiene, si no la del equipo.
 */

// Una OT con faena de ejecución distinta de la del equipo (la reserva y el consumo deben salir de ella).
const OT_EXEC = "ot-tr-exec"

beforeAll(async () => {
  await setupDatabase()
})

async function resetMyState() {
  await resetState()
  // Un registro firmado apunta a la OT: se quita antes que la OT.
  await testDb.delete(schema.mantRecords).where(sql`true`)
  await testDb.delete(schema.mantWorkOrders).where(sql`true`)
  await insertOt()
}
beforeEach(resetMyState)

const countNotes = async () => (await testDb.select({ id: schema.mantPartsNotes.id }).from(schema.mantPartsNotes)).length

const actorOf = async (userId: string) => {
  const { userName, viewer } = await contextOf(userId)
  return { userId: viewer.userId, name: userName, permissions: viewer.permissions, worksiteIds: viewer.worksiteIds, isGlobal: viewer.isGlobal }
}

/** La sesión que lee `sendPartsNoteLinesToPurchase`: el mismo viewer que el de las acciones. */
async function sessionOf(userId: string): Promise<Session> {
  const { userName, viewer } = await contextOf(userId)
  return {
    user: { id: viewer.userId, name: userName, email: viewer.email, permissions: viewer.permissions, worksiteIds: viewer.worksiteIds, isGlobal: viewer.isGlobal },
    expires: "2099-01-01T00:00:00.000Z",
  } as unknown as Session
}

const statusOf = async (workOrderId: string) =>
  (await testDb.select({ status: schema.mantWorkOrders.status }).from(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, workOrderId)))[0]!.status

/** Stock libre de la faena: lo que no está apartado para una OT (una reserva no mueve el total, sólo lo libre). */
const freeAt = (worksiteId: string, productId: string) => parts.freeStockTx(testDb as unknown as Tx, worksiteId, productId)

const stockAt = async (worksiteId: string, productId: string): Promise<number> => {
  const [row] = await testDb.select({ quantity: schema.worksiteStock.quantity }).from(schema.worksiteStock)
    .where(sql`${schema.worksiteStock.worksiteId} = ${worksiteId} AND ${schema.worksiteStock.productId} = ${productId}`)
  return Number(row?.quantity ?? 0)
}

/** Un registro firmado y vigente de la OT: lo que pide terminar el trabajo (`linkedRecordState`). */
async function signedRecordFor(workOrderId: string) {
  await testDb.insert(schema.mantRecords).values({
    id: `rec-${workOrderId}`, kind: "C", vehicleId: IDS.truckBio, equipmentSnapshot: SNAPSHOT, worksiteId: IDS.wsBio,
    workOrderId, reading: 687185, unit: "km", workDate: "2026-11-20", registeredBy: IDS.mecBio, executorKind: "yo",
    executorUserId: IDS.mecBio, executorName: "Javier Roa", signedAt: NOW,
  })
}

/** Lo que pide cerrar una correctiva con la regla de cierre 1 (diagnóstico y trabajo realizado, ≥5 caracteres). En una rama sin esa regla los campos se ignoran; con ella, son obligatorios. Se pasan con spread para que compile en ambas. */
const CORRECTIVE_CLOSURE = {
  diagnosis: "Fuga en el circuito hidráulico de la pluma",
  workPerformed: "Reparación de la fuga y prueba del circuito",
}

/** Lleva la OT a «por conformidad» con los servicios reales (registro firmado, terminada y recibida en taller). */
async function toConformity(workOrderId: string) {
  await signedRecordFor(workOrderId)
  const finished = await otTransitions.finishWorkOrder(await actorOf(IDS.mecBio), {
    workOrderId, exitAt: new Date(Date.now() - 60_000).toISOString(), note: null, ...CORRECTIVE_CLOSURE,
  })
  expect(finished.ok, finished.ok ? "" : finished.message).toBe(true)
  const received = await otTransitions.receiveWorkOrder(await actorOf(IDS.jefe), {
    workOrderId, receivedAt: new Date().toISOString(), receiverName: "Pedro Retira",
  })
  expect(received.ok, received.ok ? "" : received.message).toBe(true)
}

/** La conformidad («recepción en faena») la firma el administrador de contrato de la faena (`mant:ot:conform`). Sin afirmar. */
async function conform(workOrderId: string) {
  return otTransitions.conformWorkOrder(await actorOf(IDS.adminBio), {
    workOrderId, faenaReceivedAt: new Date().toISOString(), faenaReceiverName: "Ana Faena", ...CORRECTIVE_CLOSURE,
  })
}

/** El motivo de un resultado fallido (las dos formas de resultado comparten `message` sólo cuando fallan). */
function messageOf(result: unknown): string {
  return (result as { message?: string }).message ?? ""
}

describe("una nota nace de una OT", () => {
  it("el teléfono no crea una NP sin OT: lo rechaza, dice por qué y no escribe nada", async () => {
    const before = await countNotes()
    const result = await create.createPartsNoteFromDevice(
      phoneNote({ workOrderId: null, worksiteId: IDS.wsBio }),
      await contextOf(IDS.mecBio),
    )
    expect(result.status).toBe(422)
    expect(result.body).toMatchObject({ ok: false, message: NOTE_NEEDS_WORK_ORDER, field: "workOrderId" })
    expect(await countNotes()).toBe(before)
  })

  it("la web no crea una NP sin OT: lo rechaza antes de tocar la base", async () => {
    const before = await countNotes()
    const result = await manual.createPartsNote(await viewerOf(IDS.jefe), {
      clientOpId: opId(), worksiteId: IDS.wsBio, workOrderId: "", urgent: false,
      lines: [{ description: "Filtro de aceite", quantity: 2, unitOfMeasure: "unidad" }],
    })
    expect(result).toMatchObject({ ok: false, message: NOTE_NEEDS_WORK_ORDER })
    expect(await countNotes()).toBe(before)
  })

  it("el reenvío de una NP sin OT que ya se aplicó responde como duplicada: no se rechaza ni se pierde de la cola", async () => {
    const legacy = await insertLegacyNote({ requestedByUserId: IDS.mecBio, clientOpId: "op-legacy-reenvio-1" })
    const result = await create.createPartsNoteFromDevice(
      phoneNote({ id: "op-legacy-reenvio-1", workOrderId: null, worksiteId: IDS.wsBio }),
      await contextOf(IDS.mecBio),
    )
    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({ ok: true, noteId: legacy.noteId, duplicate: true })
  })

  it("la base rechaza una NP nueva sin OT ni origen; acepta la histórica (legado) y la importada del ERP", async () => {
    await expectDbError(
      () => testDb.insert(schema.mantPartsNotes).values(noteValues({ legacyWithoutWorkOrder: false })),
      /mant_parts_notes_work_order_required/,
    )
    await insertLegacyNote()
    await testDb.insert(schema.mantPartsNotes).values(noteValues({ externalRef: `CHOME-${crypto.randomUUID().slice(0, 6)}`, requestedByUserId: null }))
  })

  it("una NP histórica sin OT sigue visible, y se puede seguir resolviendo", async () => {
    const legacy = await insertLegacyNote({ requestedByUserId: IDS.mecBio })
    const detail = await query.getPartsNote(await viewerOf(IDS.jefe), legacy.noteId)
    expect(detail).toMatchObject({ code: legacy.code, workOrderId: null, status: "enviada" })
    const held = await transitions.holdPartsNote(await viewerOf(IDS.jefe), { noteId: legacy.noteId, reason: "Esperando presupuesto del proveedor" })
    expect(held.ok, held.ok ? "" : held.message).toBe(true)
    expect(await expectInvariant(legacy.noteId)).toBe("en_espera")
  })
})

describe("destino «taller»: insumos del taller sin OT (2026-12-11)", () => {
  const destinationOf = async (noteId: string) =>
    (await testDb.select({ destination: schema.mantPartsNotes.destination, workOrderId: schema.mantPartsNotes.workOrderId, vehicleId: schema.mantPartsNotes.vehicleId })
      .from(schema.mantPartsNotes).where(eq(schema.mantPartsNotes.id, noteId)))[0]!

  it("el teléfono crea una nota de taller sin OT, con su folio, en la faena elegida y sin equipo; y se aprueba", async () => {
    const result = await create.createPartsNoteFromDevice(
      phoneNote({ destination: "taller", workOrderId: null, worksiteId: IDS.wsBio, urgent: true }),
      await contextOf(IDS.mecBio),
    )
    expect(result.status).toBe(200)
    if (!result.body.ok) throw new Error(result.body.message)
    expect(result.body.code).toMatch(/^NP-\d{4}-\d{4}$/)
    expect(await destinationOf(result.body.noteId)).toEqual({ destination: "taller", workOrderId: null, vehicleId: null })

    const accepted = await transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: result.body.noteId })
    expect(accepted.ok, accepted.ok ? "" : accepted.message).toBe(true)
    expect(await expectInvariant(result.body.noteId)).toBe("aceptada")
    const detail = await query.getPartsNote(await viewerOf(IDS.jefe), result.body.noteId)
    expect(detail).toMatchObject({ destination: "taller", workOrderId: null, urgent: true })
  })

  it("la web crea una nota de taller sin OT; sin faena se rechaza", async () => {
    const created = await manual.createPartsNote(await viewerOf(IDS.jefe), {
      clientOpId: opId(), destination: "taller", worksiteId: IDS.wsBio, workOrderId: null, urgent: false,
      lines: [{ description: "Disco de corte 4,5", quantity: 10, unitOfMeasure: "unidad" }],
    })
    expect(created.ok, created.ok ? "" : created.message).toBe(true)
    if (created.ok) expect((await destinationOf(created.noteId)).destination).toBe("taller")

    const before = await countNotes()
    const noSite = await create.createPartsNoteFromDevice(phoneNote({ destination: "taller", workOrderId: null, worksiteId: null }), await contextOf(IDS.mecBio))
    expect(noSite.status).toBe(422)
    expect(noSite.body).toMatchObject({ ok: false, field: "worksiteId" })
    expect(await countNotes()).toBe(before)
  })

  it("una faena fuera del alcance no recibe la nota de taller", async () => {
    const result = await create.createPartsNoteFromDevice(phoneNote({ destination: "taller", workOrderId: null, worksiteId: IDS.wsCho }), await contextOf(IDS.mecBio))
    expect(result.status).toBe(403)
  })

  it("con destino faena y sin OT sigue el rechazo; un teléfono viejo (sin destino) es de faena; la base admite taller sin OT", async () => {
    const legacyPhone = { ...phoneNote({ workOrderId: OT_ID }) } as Record<string, unknown>
    delete legacyPhone.destination
    const parsed = (await import("@/lib/mantencion/contracts")).partsNoteSchema.parse(legacyPhone)
    expect(parsed.destination).toBe("faena")
    await testDb.insert(schema.mantPartsNotes).values(noteValues({ legacyWithoutWorkOrder: false, destination: "taller" }))
    await expectDbError(
      () => testDb.insert(schema.mantPartsNotes).values(noteValues({ legacyWithoutWorkOrder: false, destination: "faena" })),
      /mant_parts_notes_work_order_required/,
    )
    await expectDbError(
      () => testDb.insert(schema.mantPartsNotes).values(noteValues({ legacyWithoutWorkOrder: true, destination: "bodega" })),
      /mant_parts_notes_destination_valid/,
    )
  })
})

describe("aprobar la nota", () => {
  it("sin mant:np:approve no se acepta, y con el rol aprobador sí, con actor y fecha en el historial", async () => {
    const note = await phoneOtNote()
    const refusal = await refused(async () => transitions.acceptPartsNote(await viewerOf(IDS.jefe), { noteId: note.noteId }), note.noteId)
    expect(refusal.message).toMatch(/aprobar/)

    const accepted = await transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: note.noteId })
    expect(accepted.ok, accepted.ok ? "" : accepted.message).toBe(true)
    expect(await expectInvariant(note.noteId)).toBe("aceptada")
    const last = (await eventsOf(note.noteId)).at(-1)!
    expect(last).toMatchObject({ kind: "transicion", fromStatus: "enviada", toStatus: "aceptada", actorUserId: APROBADOR_ID })
    expect(last.createdAt).toBeTruthy()
  })

  it("aprobar respeta la faena: un aprobador de otra faena no acepta la nota", async () => {
    const note = await phoneOtNote()
    const otherSite = { userId: APROBADOR_ID, email: null, permissions: ["mant:np:approve", "mant:np:view_worksite"], worksiteIds: [IDS.wsCho], isGlobal: false }
    const refusal = await refused(async () => transitions.acceptPartsNote(otherSite, { noteId: note.noteId }), note.noteId)
    expect(refusal.message).toMatch(/alcance/)
  })

  it("enviar a compra es aprobar: sin el permiso no se crea solicitud ni se toca la línea", async () => {
    const note = await phoneOtNote()
    await expect(sendToPurchase.sendPartsNoteLinesToPurchase(await sessionOf(IDS.jefe), { noteId: note.noteId })).rejects.toThrow(/aprobar/)
    expect((await itemRow(note.itemIds[0]!)).resolution).toBe("pendiente")
    expect(await testDb.select({ id: schema.purchaseRequests.id }).from(schema.purchaseRequests)).toHaveLength(0)
  })

  it("las acciones de cabecera dan «aceptar» sólo a quien tiene el permiso de aprobar", () => {
    const facts = { rejectedLines: 0, workOrderOpen: true }
    expect(transitions.allowedNoteActions("enviada", { approve: true, manage: false, reopen: false }, facts)).toEqual(["aceptar"])
    const manager = transitions.allowedNoteActions("enviada", { approve: false, manage: true, reopen: false }, facts)
    expect(manager).not.toContain("aceptar")
    expect(manager).toContain("rechazar")
  })
})

describe("avisos de estado al autor de la nota (MEC-NP-2)", () => {
  const statusNotices = () => testDb.select().from(schema.notifications).where(eq(schema.notifications.type, "mant_np_status"))

  it("aceptar, poner en espera y anular avisan al mecánico que la pidió, con el motivo, y no a quien actúa", async () => {
    const accepted = await phoneOtNote()
    expect((await transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: accepted.noteId })).ok).toBe(true)
    await vi.waitFor(async () => expect((await statusNotices()).map((row) => row.userId)).toEqual([IDS.mecBio]))
    expect((await statusNotices())[0]).toMatchObject({ title: `Jefatura aceptó tu nota ${accepted.code}`, entityId: accepted.noteId, entityHref: `/mantencion/ot/${OT_ID}` })

    const held = await phoneOtNote()
    expect((await transitions.holdPartsNote(await viewerOf(IDS.jefe), { noteId: held.noteId, reason: "Falta cotizar con el proveedor" })).ok).toBe(true)
    await vi.waitFor(async () => expect(await statusNotices()).toHaveLength(2))
    expect((await statusNotices()).find((row) => row.entityId === held.noteId)).toMatchObject({
      userId: IDS.mecBio, title: `Tu nota ${held.code} quedó en espera`, body: "Motivo: Falta cotizar con el proveedor",
    })

    const voided = await phoneOtNote()
    expect((await transitions.voidPartsNote(await viewerOf(IDS.jefe), { noteId: voided.noteId, reason: "Se pidió dos veces" })).ok).toBe(true)
    await vi.waitFor(async () => expect(await statusNotices()).toHaveLength(3))
    expect((await statusNotices()).find((row) => row.entityId === voided.noteId)).toMatchObject({ title: `Se anuló tu nota ${voided.code}`, body: "Motivo: Se pidió dos veces" })
  })

  /** La app del mecánico conectada: una credencial de dispositivo vigente (lo que `resolveAppConnections` entiende por «conectada»). */
  const connectApp = (userId: string) => testDb.insert(schema.mantDeviceCredentials).values({
    id: `cred-${userId}`, userId, deviceId: `dev-${userId}`, tokenHash: `hash-${userId}`, expiresAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
  })

  it("con la app conectada el aviso abre en la app: la OT si es suya, «Mis notas» si no; sin app, la página de PC (F3)", async () => {
    await connectApp(IDS.mecBio)
    const held = await phoneOtNote()
    expect((await transitions.holdPartsNote(await viewerOf(IDS.jefe), { noteId: held.noteId, reason: "Falta cotizar" })).ok).toBe(true)
    await vi.waitFor(async () => expect(await statusNotices()).toHaveLength(1))
    expect((await statusNotices())[0]).toMatchObject({ userId: IDS.mecBio, entityHref: `/m/mantencion?ot=${OT_ID}`, dedupeKey: expect.stringMatching(/^mant-np-status:/) })

    // La nota es de otra persona que la ejecutora de la OT: abrir `?ot=` diría «Esa OT no está en tu lista»; va a «Mis notas».
    await connectApp(IDS.mecCho)
    await testDb.delete(schema.notifications)
    const voided = await phoneOtNote()
    await testDb.update(schema.mantPartsNotes).set({ requestedByUserId: IDS.mecCho }).where(eq(schema.mantPartsNotes.id, voided.noteId))
    expect((await transitions.voidPartsNote(await viewerOf(IDS.jefe), { noteId: voided.noteId, reason: "Se pidió dos veces" })).ok).toBe(true)
    await vi.waitFor(async () => expect(await statusNotices()).toHaveLength(1))
    expect((await statusNotices())[0]).toMatchObject({ userId: IDS.mecCho, entityHref: "/m/mantencion?notas=1" })

    // Sin app conectada, la página de PC de siempre.
    await testDb.delete(schema.mantDeviceCredentials).where(eq(schema.mantDeviceCredentials.userId, IDS.mecBio))
    await testDb.delete(schema.notifications)
    const accepted = await phoneOtNote()
    expect((await transitions.acceptPartsNote(await viewerOf(APROBADOR_ID), { noteId: accepted.noteId })).ok).toBe(true)
    await vi.waitFor(async () => expect(await statusNotices()).toHaveLength(1))
    expect((await statusNotices())[0]).toMatchObject({ userId: IDS.mecBio, entityHref: `/mantencion/ot/${OT_ID}` })
  })

  it("rechazar la nota no repite el aviso de rechazo con uno de estado", async () => {
    const rejected = await phoneOtNote()
    expect((await transitions.rejectPartsNote(await viewerOf(IDS.jefe), { noteId: rejected.noteId, reason: "Se repara en taller externo" })).ok).toBe(true)
    await vi.waitFor(async () => expect(await testDb.select().from(schema.notifications).where(eq(schema.notifications.type, "mant_np_rejected"))).toHaveLength(rejected.itemIds.length))
    expect(await statusNotices()).toEqual([])
  })

  it("un cambio de estado viejo no se anuncia, y repetir el aviso no lo duplica", async () => {
    const { notifyPartsNoteStatusChanged } = await import("@/lib/services/mantencion/parts-notes/notifications")
    const note = await phoneOtNote()
    expect((await transitions.holdPartsNote(await viewerOf(IDS.jefe), { noteId: note.noteId, reason: "Espera la cotización" })).ok).toBe(true)
    await vi.waitFor(async () => expect(await statusNotices()).toHaveLength(1))
    await notifyPartsNoteStatusChanged([note.noteId])
    await notifyPartsNoteStatusChanged([note.noteId, note.noteId])
    expect(await statusNotices()).toHaveLength(1)

    // Pasada media hora el cambio ya no es noticia (un reintento tardío no avisa).
    await testDb.delete(schema.notifications)
    await notifyPartsNoteStatusChanged([note.noteId], Date.now() + 30 * 60_000)
    expect(await statusNotices()).toEqual([])
  })
})

describe("cierre de la OT con notas pendientes", () => {
  it("no se cierra con una NP pendiente de recepción, y dice cuál", async () => {
    const note = await phoneOtNote()
    await toConformity(OT_ID)
    const result = await conform(OT_ID)
    expect(result.ok).toBe(false)
    expect(messageOf(result)).toContain(note.code)
    expect(messageOf(result)).toContain("Filtro de aceite")
    expect(await statusOf(OT_ID)).toBe("recepcionada")
  })

  it("al rechazar sus líneas con motivo, la OT cierra y las líneas quedan con su motivo", async () => {
    const note = await phoneOtNote()
    await toConformity(OT_ID)
    for (const itemId of note.itemIds) {
      const rejected = await resolve.rejectNoteItem(await viewerOf(IDS.jefe), { itemId, reason: "El equipo sale de servicio, no se compra" })
      expect(rejected.ok, rejected.ok ? "" : rejected.message).toBe(true)
    }
    const closed = await conform(OT_ID)
    expect(closed.ok, closed.ok ? "" : closed.message).toBe(true)
    expect(await statusOf(OT_ID)).toBe("cerrada")
    expect((await itemRow(note.itemIds[0]!)).resolution).toBe("rechazada")
  })

  it("al anular la NP con motivo, la OT cierra", async () => {
    const note = await phoneOtNote()
    await toConformity(OT_ID)
    expect((await conform(OT_ID)).ok).toBe(false)
    const voided = await transitions.voidPartsNote(await viewerOf(IDS.jefe), { noteId: note.noteId, reason: "Se pidió por error, la OT ya no lo necesita" })
    expect(voided.ok, voided.ok ? "" : voided.message).toBe(true)
    const closed = await conform(OT_ID)
    expect(closed.ok, closed.ok ? "" : closed.message).toBe(true)
    expect(await statusOf(OT_ID)).toBe("cerrada")
  })

  it("una línea en compra también bloquea el cierre, y lo dice", async () => {
    const note = await phoneOtNote()
    const request = await requestFor(note.itemIds[0]!, "approved")
    await link(note.itemIds[0]!, request.itemId)
    await toConformity(OT_ID)
    const result = await conform(OT_ID)
    expect(result.ok).toBe(false)
    expect(messageOf(result)).toMatch(/en compra/)
    expect(await statusOf(OT_ID)).toBe("recepcionada")
    // Al cancelar la solicitud la compra muere y la línea vuelve a pendiente (la misma vía que la cancelación real).
    await testDb.update(schema.purchaseRequests).set({ status: "cancelled" }).where(eq(schema.purchaseRequests.id, request.requestId))
    await testDb.transaction((tx) => unlinkNoteItemsFromRequestTx(tx as unknown as Tx, { noteItemIds: [note.itemIds[0]!], actorUserId: IDS.jefe }))
    expect((await itemRow(note.itemIds[0]!)).resolution).toBe("pendiente")
  })
})

describe("consumo desde la faena que abastece la OT", () => {
  it("un repuesto apartado para la OT sale del stock de la faena y el consumo queda contra la OT", async () => {
    const product = await makeProduct("Filtro hidráulico TR")
    await ingress(product, 10)
    const note = await phoneOtNote({
      lines: [{ description: "Filtro hidráulico TR", quantity: 2, unitOfMeasure: "unidad", partNumber: null, productId: product }],
    })
    const reserved = await resolve.resolveNoteItemFromStock(await viewerOf(IDS.jefe), { itemId: note.itemIds[0]!, productId: product, quantity: 2 })
    expect(reserved.ok, reserved.ok ? "" : reserved.message).toBe(true)
    expect(await stockAt(IDS.wsBio, product)).toBe(10)
    expect(await freeAt(IDS.wsBio, product)).toBe(8)

    const [allocation] = await testDb.select().from(schema.mantPartsAllocations).where(eq(schema.mantPartsAllocations.workOrderId, OT_ID))
    expect(allocation).toMatchObject({ worksiteId: IDS.wsBio, productId: product, status: "activa" })

    const used = await testDb.transaction((tx) => parts.consumePartTx(tx as unknown as Tx, {
      recordId: "rec-np-consumo-1", workOrderId: OT_ID, recordWorksiteId: IDS.wsBio, productId: product,
      allocationId: allocation!.id, quantity: 2, actorUserId: IDS.mecBio,
    }))
    expect(used.status).toBe("descontado")
    expect(await stockAt(IDS.wsBio, product)).toBe(8)
    const [movement] = await testDb.select().from(schema.inventoryMovements).where(eq(schema.inventoryMovements.referenceId, "rec-np-consumo-1"))
    expect(movement).toMatchObject({ type: "egreso_mantencion", worksiteId: IDS.wsBio, productId: product, performedBy: IDS.mecBio })
    // La línea del registro (que enlaza el consumo con la reserva) la guarda el servicio del registro: lo cubre np-consumption.
    expect(used).toMatchObject({ allocationId: allocation!.id, worksiteId: IDS.wsBio })
  })

  it("con faena de ejecución, la reserva sale de esa faena y no de la del equipo", async () => {
    const product = await makeProduct("Correa de transmisión TR")
    await ingress(product, 10)
    await testDb.insert(schema.worksiteStock).values({ id: `ws-stock-cho-${product}`, worksiteId: IDS.wsCho, productId: product, quantity: 5, updatedAt: NOW })
    await testDb.insert(schema.mantWorkOrders).values({
      id: OT_EXEC, folio: "OT-TR-EXE", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, executionWorksiteId: IDS.wsCho,
      equipmentSnapshot: SNAPSHOT, repair: true, maintenance: false, requestDate: "2026-11-01", requestedByUserId: IDS.jefe,
      requesterName: "Alexis Morales", repairDescription: "Correa rota en faena", status: "en_ejecucion",
      assignedToUserId: IDS.mecBio, assignedByUserId: IDS.jefe, assignedAt: "2026-11-01T12:00:00Z",
      workshopKind: "interno", workshopEntryAt: "2026-11-02T08:00:00Z", estimatedDeliveryDate: "2026-12-31",
      startedAt: "2026-11-02T08:00:00Z", startedByUserId: IDS.mecBio,
    })
    const note = await phoneOtNote({
      workOrderId: OT_EXEC,
      lines: [{ description: "Correa de transmisión TR", quantity: 3, unitOfMeasure: "unidad", partNumber: null, productId: product }],
    })
    const reserved = await resolve.resolveNoteItemFromStock(await viewerOf(IDS.jefe), { itemId: note.itemIds[0]!, productId: product, quantity: 3 })
    expect(reserved.ok, reserved.ok ? "" : reserved.message).toBe(true)
    expect(await stockAt(IDS.wsCho, product)).toBe(5)
    expect(await freeAt(IDS.wsCho, product)).toBe(2)
    expect(await freeAt(IDS.wsBio, product)).toBe(10)
    const [allocation] = await testDb.select().from(schema.mantPartsAllocations).where(eq(schema.mantPartsAllocations.workOrderId, OT_EXEC))
    expect(allocation).toMatchObject({ worksiteId: IDS.wsCho, productId: product })
  })
})

describe("paridad del permiso de aprobar", () => {
  it("mant:np:approve está en el manifiesto y lo reciben el administrador de contrato, el rol aprobador y el administrador por su rol", () => {
    expect(mantencionEquiposModule.permissions).toContain("mant:np:approve")
    expect(mantencionEquiposModule.permissionMeta["mant:np:approve"]?.id).toBe("p-mant-np-approve")
    const granted = mantencionEquiposModule.defaultGrants.filter((grant) => grant.permission === "mant:np:approve").map((grant) => grant.roleSlug)
    expect(granted).toEqual(["admin_contrato", "aprobador_np"])

    const role = SYSTEM_ROLES.find((entry) => entry.name === "aprobador_np")
    expect(role).toMatchObject({ id: "rol-aprobador-np", isGlobal: true })
    const approveId = SYSTEM_PERMISSIONS.find((entry) => entry.name === "mant:np:approve")!.id
    const holders = SYSTEM_ROLE_PERMISSIONS.filter((grant) => grant.permissionId === approveId).map((grant) => grant.roleId)
    expect(new Set(holders)).toEqual(new Set(["rol-admin", "rol-admin-contrato", "rol-aprobador-np"]))
  })
})
