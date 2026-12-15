import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { asc, eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

/*
 * Cancelar la solicitud de una nota de pedido (A7, NP-9, D34). La solicitud que nace de una nota la crea quien aprueba o compra,
 * que no es quien necesita cancelarla cuando el repuesto no se consigue: la cancela quien resuelve, compra o aprueba notas, con
 * motivo, y se avisa a quien pidió la solicitud, al autor de la nota y (si quien cancela no resuelve notas) a jefatura. El motivo
 * viaja a la línea. Una solicitud común NO se cancela por esta vía. Ejerce la acción real contra la migración real.
 */

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite compatibility
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

interface Notice { userIds: string[]; input: Record<string, unknown> }
const notified = vi.hoisted(() => [] as Notice[])
const pending = vi.hoisted(() => [] as Promise<unknown>[])
const current = vi.hoisted(() => ({ session: null as unknown }))
vi.mock("@/lib/services/notification-create", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notification-create")>()),
  notifyManyUser: vi.fn(async (userIds: string[], input: Record<string, unknown>) => { notified.push({ userIds, input }) }),
  notifyAfterCommit: vi.fn((thunk: () => unknown) => { pending.push(Promise.resolve().then(thunk)) }),
}))
vi.mock("@/lib/auth/can", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/can")>()),
  requireAuth: vi.fn(async () => current.session),
}))
vi.mock("@/lib/auth/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/services/operational-cache", () => ({ revalidateOperationalViews: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT:${to}`) }) }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await pg.exec("set time zone 'UTC'")
await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { cancelRequest } = await import("@/app/(app)/solicitudes/actions-module/cancel")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const WS = "ws-1"
const JEFE = "u-jefe"
const SECRETARIA = "u-secretaria"
const APROBADOR = "u-aprobador"
const AUTOR = "u-autor"
const OTRO = "u-otro"
const now = new Date().toISOString()

function loginAs(id: string, permissions: string[]) {
  current.session = {
    expires: "2099-01-01",
    user: { id, email: `${id}@example.test`, name: id, roles: [], permissions, isGlobal: false, worksiteIds: [WS] },
  } as unknown as Session
}

function form(requestId: string, reason: string) {
  const data = new FormData()
  data.set("requestId", requestId)
  data.set("reason", reason)
  return data
}
const cancel = (requestId: string, reason = "El repuesto no se consigue en el mercado") =>
  cancelRequest({ ok: false, message: "" }, form(requestId, reason)).catch((error: Error) => {
    if (error.message.startsWith("NEXT_REDIRECT")) return { ok: true as const, message: error.message }
    throw error
  })

beforeEach(async () => {
  notified.length = 0
  pending.length = 0
  // Los eventos de la nota son sólo de inserción (sin DELETE): se vacía por TRUNCATE en cascada.
  await pg.exec("truncate table users, worksites, permissions cascade")

  await inMemoryDb.insert(schema.worksites).values({ id: WS, name: "Faena Norte", code: "FNO", isActive: true })
  await inMemoryDb.insert(schema.users).values(
    [JEFE, SECRETARIA, APROBADOR, AUTOR, OTRO].map((id) => ({ id, name: id, email: `${id}@example.test`, hashedPassword: "x" })),
  )
  await inMemoryDb.insert(schema.permissions).values({ id: "perm-np-manage", name: "mant:np:manage", module: "mantencion" })
  await inMemoryDb.insert(schema.worksiteUsers).values({ userId: JEFE, worksiteId: WS })
  await inMemoryDb.insert(schema.userPermissions).values({ userId: JEFE, permissionId: "perm-np-manage" })

  // La nota la escribió AUTOR (mecánico); la solicitud que la compra la creó APROBADOR al enviarla a compra.
  await inMemoryDb.insert(schema.mantPartsNotes).values({
    id: "np-1", code: "NP-2026-0007", worksiteId: WS, requestedByUserId: AUTOR, destination: "taller", status: "en_compra",
  })
  await inMemoryDb.insert(schema.mantPartsNoteItems).values({
    id: "npi-1", noteId: "np-1", description: "Filtro de aceite", quantity: 2, resolution: "en_compra",
    resolvedByUserId: APROBADOR, resolvedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseRequests).values([
    { id: "req-nota", code: "REP-2026-0001", worksiteId: WS, requesterId: APROBADOR, requestType: "repuestos", urgency: "normal", status: "approved", createdAt: now, updatedAt: now },
    { id: "req-comun", code: "SOL-0042", worksiteId: WS, requesterId: APROBADOR, requestType: "otro", urgency: "normal", status: "approved", createdAt: now, updatedAt: now },
  ])
  await inMemoryDb.insert(schema.purchaseRequestItems).values([
    { id: "ri-nota", requestId: "req-nota", productNameFree: "Filtro de aceite", quantity: 2, unitOfMeasure: "unidad", status: "approved", partsNoteItemId: "npi-1", createdAt: now, updatedAt: now },
    { id: "ri-comun", requestId: "req-comun", productNameFree: "Cinta de embalaje", quantity: 4, unitOfMeasure: "unidad", status: "approved", createdAt: now, updatedAt: now },
  ])
})

const statusOf = async (requestId: string) =>
  (await inMemoryDb.select({ status: schema.purchaseRequests.status }).from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, requestId)))[0]!.status
const lineOf = async () => (await inMemoryDb.select().from(schema.mantPartsNoteItems).where(eq(schema.mantPartsNoteItems.id, "npi-1")))[0]!
const recipients = (type = "mant_np_request_cancelled") => notified.filter((n) => n.input.type === type).flatMap((n) => n.userIds).sort()

describe("la solicitud que compraba una nota", () => {
  it("la cancela quien resuelve notas aunque no la haya pedido: la línea vuelve a pendiente con el motivo, y se avisa al autor y a quien la pidió", async () => {
    loginAs(JEFE, ["mant:np:manage", "mant:np:view_worksite"])
    const result = await cancel("req-nota")
    expect(result.ok).toBe(true)
    await Promise.all(pending)

    expect(await statusOf("req-nota")).toBe("cancelled")
    const line = await lineOf()
    expect(line.resolution).toBe("pendiente")
    // El motivo viaja al rastro de la nota (antes la línea sólo decía «la solicitud ya no existe»).
    const audit = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, "np-1"))
    expect(audit.map((row) => row.reason).join("\n")).toContain("se canceló la solicitud REP-2026-0001 que la compraba. Motivo: El repuesto no se consigue en el mercado")
    // A7: la línea misma muestra el motivo (la ficha lo lee de `resolution_reason`) y el historial de la nota lo registra.
    expect(line.resolutionReason).toBe("Vuelve a pendiente: se canceló la solicitud REP-2026-0001 que la compraba. Motivo: El repuesto no se consigue en el mercado")
    const events = await inMemoryDb.select().from(schema.mantPartsNoteEvents).where(eq(schema.mantPartsNoteEvents.noteId, "np-1")).orderBy(asc(schema.mantPartsNoteEvents.seq))
    expect(events.at(-1)).toMatchObject({ kind: "transicion", fromStatus: "en_compra" })
    expect(events.at(-1)!.reason).toContain("se canceló la solicitud REP-2026-0001 que la compraba. Motivo: El repuesto no se consigue en el mercado")

    expect(recipients()).toEqual([APROBADOR, AUTOR])
    const forAuthor = notified.find((n) => n.userIds[0] === AUTOR)!.input
    expect(forAuthor).toMatchObject({
      title: "Se canceló la compra de lo que pediste en NP-2026-0007",
      body: "La solicitud REP-2026-0001 se canceló y sus líneas vuelven a pendiente. Motivo: El repuesto no se consigue en el mercado",
      entityHref: "/mantencion/notas-pedido/np-1",
    })
    const forRequester = notified.find((n) => n.userIds[0] === APROBADOR)!.input
    expect(forRequester).toMatchObject({ title: "Se canceló tu solicitud REP-2026-0001", entityHref: "/solicitudes/req-nota" })
  })

  it("la cancela quien la compra o la aprueba, y entonces jefatura también se entera de que las líneas vuelven a pendiente", async () => {
    loginAs(SECRETARIA, ["mant:np:purchase"])
    expect((await cancel("req-nota")).ok).toBe(true)
    await Promise.all(pending)
    expect(await statusOf("req-nota")).toBe("cancelled")
    expect(recipients()).toEqual([APROBADOR, AUTOR, JEFE].sort())
    const forManager = notified.find((n) => n.userIds[0] === JEFE)!.input
    expect(forManager.title).toBe("Se canceló la solicitud REP-2026-0001 de NP-2026-0007")
  })

  it("si quien pidió la solicitud es también jefatura, recibe un solo aviso", async () => {
    await inMemoryDb.update(schema.purchaseRequests).set({ requesterId: JEFE })
    loginAs(SECRETARIA, ["mant:np:purchase"])
    expect((await cancel("req-nota")).ok).toBe(true)
    await Promise.all(pending)
    expect(notified.filter((n) => n.userIds.includes(JEFE))).toHaveLength(1)
  })

  it("quien aprueba notas la cancela sin permisos de solicitudes; quien sólo las ve, no, y el mensaje dice quién puede", async () => {
    loginAs(OTRO, ["requests:create", "mant:np:view_worksite"])
    const denied = await cancel("req-nota")
    expect(denied.ok).toBe(false)
    expect(denied.message).toMatch(/NP-2026-0007/)
    expect(denied.message).toMatch(/quien la pidió o quienes resuelven, compran o aprueban notas de pedido/)
    expect(await statusOf("req-nota")).toBe("approved")
    expect(notified).toHaveLength(0)

    loginAs(OTRO, ["mant:np:approve"])
    expect((await cancel("req-nota")).ok).toBe(true)
    expect(await statusOf("req-nota")).toBe("cancelled")
  })

  it("quien no tiene ni permisos de solicitudes ni de notas recibe el rechazo general", async () => {
    loginAs(OTRO, ["mant:np:view_worksite"])
    expect(await cancel("req-nota")).toEqual({ ok: false, message: "Sin permisos para cancelar solicitudes" })
    expect(await statusOf("req-nota")).toBe("approved")
  })

  it("exige el motivo", async () => {
    loginAs(JEFE, ["mant:np:manage"])
    const result = await cancel("req-nota", "   ")
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/motivo/i)
    expect(await statusOf("req-nota")).toBe("approved")
    expect((await lineOf()).resolution).toBe("en_compra")
  })

  it("quien pidió la solicitud la cancela por la vía de siempre, sin avisarse a sí mismo (y como no resuelve notas, jefatura se entera)", async () => {
    loginAs(APROBADOR, ["requests:create"])
    expect((await cancel("req-nota")).ok).toBe(true)
    await Promise.all(pending)
    expect(recipients()).toEqual([AUTOR, JEFE])
  })
})

describe("NEGATIVO: una solicitud común no se cancela por la vía de las notas", () => {
  it("quien resuelve, compra y aprueba notas, sin ser el solicitante, no puede cancelarla", async () => {
    loginAs(JEFE, ["mant:np:manage", "mant:np:purchase", "mant:np:approve"])
    const denied = await cancel("req-comun")
    expect(denied).toEqual({ ok: false, message: "Sin permisos para cancelar solicitudes" })
    expect(await statusOf("req-comun")).toBe("approved")
    expect(notified).toHaveLength(0)
  })

  it("con requests:create pero siendo otra persona, sigue rigiendo «sólo tus propias solicitudes»", async () => {
    loginAs(JEFE, ["mant:np:manage", "requests:create"])
    expect(await cancel("req-comun")).toEqual({ ok: false, message: "Solo puedes cancelar tus propias solicitudes" })
    expect(await statusOf("req-comun")).toBe("approved")
  })

  it("quien la pidió sí la cancela, y no se manda ningún aviso de notas", async () => {
    loginAs(APROBADOR, ["requests:create"])
    expect((await cancel("req-comun", "Ya no se necesita")).ok).toBe(true)
    await Promise.all(pending)
    expect(await statusOf("req-comun")).toBe("cancelled")
    expect(notified).toHaveLength(0)
  })
})
