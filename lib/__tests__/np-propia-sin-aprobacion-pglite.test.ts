import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { eq } from "drizzle-orm"
import * as schema from "@/db/schema"
import {
  contextOf, createPartsNote, createPartsNoteFromDevice, eventsOf, expectInvariant, IDS, ingress, itemsOf, makeProduct,
  noteRow, opId, OT_CHO_ID, OT_ID, phoneNote, phoneOtNote, resetState, setupDatabase, testDb, viewerOf,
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

const hooks = vi.hoisted(() => ({ failSubmit: null as Error | null }))
vi.mock("@/lib/services/repuestos", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/services/repuestos")>()
  return {
    ...real,
    submitRepuestoRequest: (input: Parameters<typeof real.submitRepuestoRequest>[0]) =>
      hooks.failSubmit ? Promise.reject(hooks.failSubmit) : real.submitRepuestoRequest(input),
  }
})

const { acceptPartsNote } = await import("@/lib/services/mantencion/parts-notes/transitions")

/**
 * ADR 0001, D41 (2026-12-22): el administrador de contrato aprueba las notas de sus faenas y la que pide él mismo no espera
 * aprobación. Nace aceptada y sus líneas van solas a Compras; la compra se decide al hacer la OC.
 */

type Line = { description: string; quantity?: number; productId?: string | null }
const webInput = (lines: Line[], extra: { workOrderId?: string; worksiteId?: string } = {}) => ({
  clientOpId: opId(), worksiteId: IDS.wsBio, workOrderId: OT_ID, urgent: false,
  lines: lines.map((line) => ({ quantity: 2, unitOfMeasure: "unidad", ...line })), ...extra,
})
async function askFromWeb(userId: string, lines: Line[]) {
  const result = await createPartsNote(await viewerOf(userId), webInput(lines))
  if (!result.ok) throw new Error(result.message)
  return result
}
const requests = () => testDb.select().from(schema.purchaseRequests)
const resolutions = async (noteId: string) => (await testDb.select({ description: schema.mantPartsNoteItems.description, resolution: schema.mantPartsNoteItems.resolution })
  .from(schema.mantPartsNoteItems).where(eq(schema.mantPartsNoteItems.noteId, noteId)).orderBy(schema.mantPartsNoteItems.sortOrder))
const createdNotices = async () => (await testDb.select().from(schema.notifications)).filter((row) => row.type === "mant_np_created")
const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

beforeAll(setupDatabase)
beforeEach(async () => {
  hooks.failSubmit = null
  await settle()
  await testDb.delete(schema.approvalDecisions)
  await resetState()
})

describe("la nota que pide el administrador de contrato", () => {
  it("desde la web nace aceptada y sale a Compras en una solicitud aprobada, sin avisar a nadie que la apruebe", async () => {
    const result = await askFromWeb(IDS.adminBio, [{ description: "Filtro de aceite" }, { description: "Correa" }])
    expect(result.purchase).toMatchObject({ sent: { approved: true, lineCount: 2 }, inStock: 0, problem: null })
    expect(await expectInvariant(result.noteId)).toBe("en_compra")
    expect((await eventsOf(result.noteId)).map((event) => event.toStatus)).toEqual(["enviada", "aceptada", "en_compra"])
    expect((await eventsOf(result.noteId)).every((event) => event.actorUserId === IDS.adminBio)).toBe(true)
    expect(await requests()).toMatchObject([{ id: result.purchase!.sent!.requestId, status: "approved", worksiteId: IDS.wsBio, requesterId: IDS.adminBio }])
    await settle()
    expect(await createdNotices()).toEqual([])
  })

  it("desde el teléfono también, y el reenvío no compra dos veces", async () => {
    const payload = phoneNote()
    const context = await contextOf(IDS.adminBio)
    const first = await createPartsNoteFromDevice(payload, context)
    const again = await createPartsNoteFromDevice(payload, context)
    expect(first.body).toMatchObject({ ok: true, duplicate: false })
    expect(again.body).toMatchObject({ ok: true, duplicate: true })
    if (!first.body.ok) throw new Error("no se creó")
    expect((await noteRow(first.body.noteId)).status).toBe("en_compra")
    expect(await requests()).toHaveLength(1)
  })

  it("no compra lo que la bodega de la faena ya tiene libre: esa línea queda para reservarla", async () => {
    const productId = await makeProduct("Filtro en bodega")
    await ingress(productId, 3)
    const result = await askFromWeb(IDS.adminBio, [
      { description: "Filtro en bodega", productId }, { description: "Otro par del mismo", productId }, { description: "Correa" },
    ])
    // Con 3 libres alcanza para la primera línea (2) y no para la segunda.
    expect(result.purchase).toMatchObject({ sent: { lineCount: 2 }, inStock: 1 })
    expect((await resolutions(result.noteId)).map((line) => line.resolution)).toEqual(["pendiente", "en_compra", "en_compra"])
    expect(await expectInvariant(result.noteId)).toBe("en_gestion")
  })

  it("si el envío a Compras falla, la nota queda aceptada con sus líneas pendientes y el motivo", async () => {
    hooks.failSubmit = new Error("La orden OT-TR-1 ya no está abierta")
    const result = await askFromWeb(IDS.adminBio, [{ description: "Filtro de aceite" }])
    expect(result.purchase).toMatchObject({ sent: null })
    expect(result.purchase?.problem).toBeTruthy()
    expect(await expectInvariant(result.noteId)).toBe("aceptada")
    expect((await resolutions(result.noteId)).map((line) => line.resolution)).toEqual(["pendiente"])
    expect(await requests()).toEqual([])
  })
})

describe("lo que piden los demás sigue esperando aprobación", () => {
  it("la nota del mecánico la aprueba el administrador de su faena, no el de otra", async () => {
    const note = await phoneOtNote()
    expect((await noteRow(note.noteId)).status).toBe("enviada")
    expect(await requests()).toEqual([])
    expect(await acceptPartsNote(await viewerOf(IDS.adminCho), { noteId: note.noteId })).toMatchObject({ ok: false, message: expect.stringContaining("no es de tu alcance") })
    expect((await acceptPartsNote(await viewerOf(IDS.adminBio), { noteId: note.noteId })).ok).toBe(true)
    expect((await noteRow(note.noteId)).status).toBe("aceptada")
  })

  it("quien resuelve pero no aprueba (la jefatura, la supervisión) tampoco se salta la aprobación", async () => {
    const result = await askFromWeb(IDS.jefe, [{ description: "Filtro de aceite" }])
    expect(result.purchase).toBeUndefined()
    expect((await noteRow(result.noteId)).status).toBe("enviada")
    expect(await itemsOf(result.noteId)).toHaveLength(1)
    await settle()
    expect((await createdNotices()).map((row) => row.userId)).toContain(IDS.adminBio)
  })

  it("el administrador no puede pedir para una faena ajena", async () => {
    const result = await createPartsNote(await viewerOf(IDS.adminBio), webInput([{ description: "Filtro" }], { workOrderId: OT_CHO_ID, worksiteId: IDS.wsCho }))
    expect(result.ok).toBe(false)
    expect(await requests()).toEqual([])
  })
})
