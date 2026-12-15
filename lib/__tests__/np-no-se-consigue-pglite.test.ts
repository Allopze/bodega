import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

/*
 * «No se consigue» desde /compras (A7, NP-10, D35). Compras rechaza el ÍTEM de la solicitud con el motivo y, si venía de una nota de
 * pedido, la LÍNEA queda rechazada con ese motivo (no vuelve a «pendiente»: ése era el callejón); jefatura puede reabrirla. Los demás
 * ítems de la solicitud siguen su curso. Se avisa al autor de la nota, a quien pidió y (si quien lo marcó no resuelve notas) a jefatura.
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
vi.mock("@/lib/services/notification-create", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notification-create")>()),
  // Además de registrarlo, escribe la fila con el índice único (userId, dedupeKey) real: un aviso con clave repetida no llega.
  notifyManyUser: vi.fn(async (userIds: string[], input: Record<string, unknown>) => {
    notified.push({ userIds, input })
    const { notifications } = await import("@/db/schema")
    const { nanoid } = await import("@/lib/id")
    await testGlobal.__db!.insert(notifications).values(userIds.map((userId) => ({
      id: nanoid(), userId, type: String(input.type), title: String(input.title), body: String(input.body ?? ""),
      dedupeKey: (input.dedupeKey as string | undefined) ?? null,
    }))).onConflictDoNothing()
  }),
  notifyAfterCommit: vi.fn((thunk: () => unknown) => { pending.push(Promise.resolve().then(thunk)) }),
}))
vi.mock("@/lib/auth/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await pg.exec("set time zone 'UTC'")
await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { markItemUnavailable } = await import("@/lib/services/purchasing-module/unavailable-items")
const { reopenPartsNote } = await import("@/lib/services/mantencion/parts-notes/transitions")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const WS = "ws-1"
const OTRA = "ws-otra"
const COMPRADOR = "u-comprador"
const APROBADOR = "u-aprobador"
const AUTOR = "u-autor"
const JEFE = "u-jefe"
const now = new Date().toISOString()
const REASON = "El proveedor descontinuó el filtro y no hay alternativa en el mercado"

const actor = { userId: COMPRADOR, email: "comprador@example.test" }
const run = (itemId: string, overrides: Partial<Parameters<typeof markItemUnavailable>[0]> = {}) =>
  markItemUnavailable({ itemId, reason: REASON, actor, scope: "all", ...overrides })

beforeEach(async () => {
  // Los avisos de un test que no los esperó (salen después del commit) terminan aquí, antes de vaciar usuarios y faenas.
  await Promise.allSettled(pending)
  notified.length = 0
  pending.length = 0
  // Los eventos de la nota son sólo de inserción (sin DELETE): se vacía por TRUNCATE en cascada.
  await pg.exec("truncate table users, worksites, permissions cascade")
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS, name: "Faena Norte", code: "FNO", isActive: true },
    { id: OTRA, name: "Faena Sur", code: "FSU", isActive: true },
  ])
  await inMemoryDb.insert(schema.users).values(
    [COMPRADOR, APROBADOR, AUTOR, JEFE].map((id) => ({ id, name: id, email: `${id}@example.test`, hashedPassword: "x" })),
  )
  await inMemoryDb.insert(schema.permissions).values({ id: "perm-np-manage", name: "mant:np:manage", module: "mantencion" })
  await inMemoryDb.insert(schema.worksiteUsers).values({ userId: JEFE, worksiteId: WS })
  await inMemoryDb.insert(schema.userPermissions).values({ userId: JEFE, permissionId: "perm-np-manage" })

  // La nota la escribió AUTOR (mecánico); la solicitud que compra sus líneas la creó APROBADOR al enviarla a compra.
  await inMemoryDb.insert(schema.mantPartsNotes).values({
    id: "np-1", code: "NP-2026-0007", worksiteId: WS, requestedByUserId: AUTOR, destination: "taller", status: "en_compra",
  })
  await inMemoryDb.insert(schema.mantPartsNoteItems).values([
    { id: "npi-1", noteId: "np-1", description: "Filtro de aceite", quantity: 2, resolution: "en_compra", resolvedByUserId: APROBADOR, resolvedAt: now, sortOrder: 0 },
    { id: "npi-2", noteId: "np-1", description: "Correa del alternador", quantity: 1, resolution: "en_compra", resolvedByUserId: APROBADOR, resolvedAt: now, sortOrder: 1 },
  ])
  await inMemoryDb.insert(schema.purchaseRequests).values({
    id: "req-1", code: "REP-2026-0001", worksiteId: WS, requesterId: APROBADOR, requestType: "repuestos", urgency: "normal", status: "approved",
    createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.purchaseRequestItems).values([
    { id: "ri-1", requestId: "req-1", productNameFree: "Filtro de aceite", quantity: 2, unitOfMeasure: "unidad", status: "approved", partsNoteItemId: "npi-1", sortOrder: 0, createdAt: now, updatedAt: now },
    { id: "ri-2", requestId: "req-1", productNameFree: "Correa del alternador", quantity: 1, unitOfMeasure: "unidad", status: "approved", partsNoteItemId: "npi-2", sortOrder: 1, createdAt: now, updatedAt: now },
  ])
})

const item = async (id: string) => (await inMemoryDb.select().from(schema.purchaseRequestItems).where(eq(schema.purchaseRequestItems.id, id)))[0]!
const request = async () => (await inMemoryDb.select().from(schema.purchaseRequests).where(eq(schema.purchaseRequests.id, "req-1")))[0]!
const line = async (id: string) => (await inMemoryDb.select().from(schema.mantPartsNoteItems).where(eq(schema.mantPartsNoteItems.id, id)))[0]!
const note = async () => (await inMemoryDb.select().from(schema.mantPartsNotes).where(eq(schema.mantPartsNotes.id, "np-1")))[0]!
const recipients = (type: string) => notified.filter((n) => n.input.type === type).flatMap((n) => n.userIds).sort()

describe("«No se consigue»", () => {
  it("rechaza el ítem y la línea de la nota con el motivo; los demás ítems siguen su curso", async () => {
    const result = await run("ri-1")
    await Promise.all(pending)

    expect(result).toEqual({ requestId: "req-1", requestCode: "REP-2026-0001", itemName: "Filtro de aceite", rejectedNoteLines: 1 })
    expect((await item("ri-1")).status).toBe("rejected")
    expect((await item("ri-2")).status).toBe("approved")
    // La solicitud sigue viva por el ítem que queda.
    expect((await request()).status).toBe("approved")

    const rejected = await line("npi-1")
    expect(rejected.resolution).toBe("rechazada")
    expect(rejected.resolutionReason).toBe(`No se consigue: ${REASON}`)
    expect(rejected.resolvedByUserId).toBe(COMPRADOR)
    // La otra línea no se toca.
    expect((await line("npi-2")).resolution).toBe("en_compra")

    const decisions = await inMemoryDb.select().from(schema.approvalDecisions).where(eq(schema.approvalDecisions.requestItemId, "ri-1"))
    expect(decisions).toHaveLength(1)
    expect(decisions[0]).toMatchObject({ type: "reject", decidedBy: COMPRADOR, roleContext: "compras", reason: `No se consigue: ${REASON}` })
    const history = await inMemoryDb.select().from(schema.statusHistory).where(eq(schema.statusHistory.entityId, "ri-1"))
    expect(history.map((row) => `${row.fromStatus}>${row.toStatus}:${row.reason}`)).toEqual([`approved>rejected:No se consigue: ${REASON}`])
  })

  it("si era el único ítem, la solicitud queda rechazada y la nota también", async () => {
    await run("ri-1")
    await run("ri-2")
    await Promise.all(pending)
    expect((await request()).status).toBe("rejected")
    expect((await note()).status).toBe("rechazada")
  })

  it("avisa al autor de la nota (con el motivo), a quien pidió la solicitud y a jefatura, sin avisar a quien lo marcó", async () => {
    await run("ri-1")
    await Promise.all(pending)

    const forAuthor = notified.find((n) => n.input.type === "mant_np_rejected" && n.userIds[0] === AUTOR)!.input
    expect(forAuthor.title).toBe("Se rechazó un repuesto de NP-2026-0007")
    expect(forAuthor.body).toBe(`Filtro de aceite · Rechazado: No se consigue: ${REASON}`)

    const forRequester = notified.find((n) => n.input.type === "request_rejected")!
    expect(forRequester.userIds).toEqual([APROBADOR])
    expect(forRequester.input).toMatchObject({
      title: "No se consigue «Filtro de aceite» de REP-2026-0001", entityHref: "/solicitudes/req-1",
      body: `Compras no logró conseguirlo. Motivo: ${REASON}`,
    })

    const forManager = notified.find((n) => n.input.type === "mant_np_rejected" && n.userIds[0] === JEFE)!.input
    expect(forManager.title).toBe("No se consigue «Filtro de aceite» de NP-2026-0007")
    expect(forManager.body).toContain("Puedes reabrirla desde la nota")
    expect(recipients("mant_np_rejected")).toEqual([AUTOR, JEFE])
    expect(notified.flatMap((n) => n.userIds)).not.toContain(COMPRADOR)
  })

  it("si quien lo marca ya resuelve notas, jefatura no recibe el aviso de más", async () => {
    await run("ri-1", { actorResolvesNotes: true })
    await Promise.all(pending)
    expect(recipients("mant_np_rejected")).toEqual([AUTOR])
  })

  it("jefatura puede reabrir la línea rechazada: vuelve a pendiente y la nota se recalcula", async () => {
    await run("ri-1")
    await run("ri-2")
    await Promise.all(pending)
    expect((await note()).status).toBe("rechazada")

    const viewer = { userId: JEFE, email: "jefe@example.test", permissions: ["mant:np:view_worksite", "mant:np:manage", "mant:np:reopen"], worksiteIds: [WS], isGlobal: false }
    const reopened = await reopenPartsNote(viewer, { noteId: "np-1", reason: "Apareció otro proveedor con el repuesto" })
    expect(reopened.ok).toBe(true)
    expect((await line("npi-1")).resolution).toBe("pendiente")
    expect((await line("npi-2")).resolution).toBe("pendiente")
    expect((await note()).status).not.toBe("rechazada")
  })

  it("tras reabrir la línea y volver a comprarla, un segundo «No se consigue» vuelve a avisar (la clave lleva el ítem de solicitud)", async () => {
    await run("ri-1")
    await Promise.all(pending)
    expect(notified.filter((n) => n.input.type === "mant_np_rejected" && n.userIds[0] === AUTOR)).toHaveLength(1)
    const firstKeys = notified.map((n) => n.input.dedupeKey)
    expect(firstKeys).toContain("mant-np:npi-1:rejected:ri-1")
    expect(firstKeys).toContain("mant-np:npi-1:unavailable:ri-1")
    // Con la otra línea también rechazada, la nota queda «rechazada» y se puede reabrir.
    await run("ri-2")
    await Promise.all(pending)

    const viewer = { userId: JEFE, email: "jefe@example.test", permissions: ["mant:np:view_worksite", "mant:np:manage", "mant:np:reopen"], worksiteIds: [WS], isGlobal: false }
    expect((await reopenPartsNote(viewer, { noteId: "np-1", reason: "Apareció otro proveedor con el repuesto" })).ok).toBe(true)
    // Se vuelve a comprar: una solicitud nueva, y la línea en compra otra vez.
    await inMemoryDb.insert(schema.purchaseRequests).values({
      id: "req-3", code: "REP-2026-0003", worksiteId: WS, requesterId: APROBADOR, requestType: "repuestos", urgency: "normal", status: "approved",
      createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.purchaseRequestItems).values({
      id: "ri-1c", requestId: "req-3", productNameFree: "Filtro de aceite", quantity: 2, unitOfMeasure: "unidad", status: "approved", partsNoteItemId: "npi-1",
      createdAt: now, updatedAt: now,
    })
    await inMemoryDb.update(schema.mantPartsNoteItems).set({ resolution: "en_compra", resolvedByUserId: APROBADOR, resolvedAt: now }).where(eq(schema.mantPartsNoteItems.id, "npi-1"))

    notified.length = 0
    pending.length = 0
    await run("ri-1c")
    await Promise.all(pending)
    expect(notified.filter((n) => n.input.type === "mant_np_rejected" && n.userIds[0] === AUTOR)).toHaveLength(1)
    // En la base (con el índice único) el autor tiene los dos avisos de «No se consigue» sobre la misma línea.
    const stored = await inMemoryDb.select().from(schema.notifications).where(eq(schema.notifications.userId, AUTOR))
    expect(stored.filter((row) => row.type === "mant_np_rejected" && row.title === "Se rechazó un repuesto de NP-2026-0007" && row.body?.startsWith("Filtro de aceite"))).toHaveLength(2)
    expect(notified.map((n) => n.input.dedupeKey)).toContain("mant-np:npi-1:rejected:ri-1c")
    expect(notified.map((n) => n.input.dedupeKey)).toContain("mant-np:npi-1:unavailable:ri-1c")
  })

  it("el rechazo manual sigue con su clave por línea (un solo aviso por línea)", async () => {
    const { notifyPartsNoteItemRejected } = await import("@/lib/services/mantencion/parts-notes/notifications")
    await notifyPartsNoteItemRejected({ noteId: "np-1", noteItemId: "npi-1", code: "NP-2026-0007", workOrderId: null, description: "Filtro", reason: "motivo largo", authorUserId: AUTOR, actorUserId: JEFE })
    expect(notified.at(-1)!.input.dedupeKey).toBe("mant-np:npi-1:rejected")
  })

  it("el aviso de rechazo abre en la app si el autor la tiene conectada, y en la página de PC si no (F3)", async () => {
    const { notifyPartsNoteItemRejected } = await import("@/lib/services/mantencion/parts-notes/notifications")
    const notice = { noteId: "np-1", noteItemId: "npi-1", code: "NP-2026-0007", workOrderId: null, description: "Filtro", reason: "motivo largo", authorUserId: AUTOR, actorUserId: JEFE }
    await notifyPartsNoteItemRejected(notice)
    expect(notified.at(-1)!.input.entityHref).toBe("/mantencion/notas-pedido/np-1")

    await inMemoryDb.insert(schema.mantDeviceCredentials).values({
      id: "cred-autor", userId: AUTOR, deviceId: "dev-autor", tokenHash: "hash-autor", expiresAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
    })
    try {
      await notifyPartsNoteItemRejected({ ...notice, dedupeKey: "mant-np:npi-1:rejected:con-app" })
      expect(notified.at(-1)!.input).toMatchObject({ entityHref: "/m/mantencion?notas=1", dedupeKey: "mant-np:npi-1:rejected:con-app" })
      expect(notified.at(-1)!.userIds).toEqual([AUTOR])
    } finally {
      await inMemoryDb.delete(schema.mantDeviceCredentials).where(eq(schema.mantDeviceCredentials.id, "cred-autor"))
    }
  })

  it("si quien pidió la solicitud es también jefatura, recibe un solo aviso", async () => {
    await inMemoryDb.update(schema.purchaseRequests).set({ requesterId: JEFE })
    await run("ri-1")
    await Promise.all(pending)
    expect(notified.filter((n) => n.userIds.includes(JEFE))).toHaveLength(1)
    expect(notified.find((n) => n.userIds.includes(JEFE))!.input.type).toBe("request_rejected")
  })

  it("un ítem que no viene de una nota sólo se rechaza, y avisa a quien pidió", async () => {
    await inMemoryDb.insert(schema.purchaseRequestItems).values({
      id: "ri-libre", requestId: "req-1", productNameFree: "Cinta de embalaje", quantity: 4, unitOfMeasure: "unidad", status: "pending_purchase", sortOrder: 2,
      createdAt: now, updatedAt: now,
    })
    const result = await run("ri-libre")
    await Promise.all(pending)
    expect(result.rejectedNoteLines).toBe(0)
    expect((await item("ri-libre")).status).toBe("rejected")
    expect(recipients("request_rejected")).toEqual([APROBADOR])
    expect(recipients("mant_np_rejected")).toEqual([])
  })

  it("con otra compra viva sobre la misma línea, la línea sigue en compra", async () => {
    await inMemoryDb.insert(schema.purchaseRequests).values({
      id: "req-2", code: "REP-2026-0002", worksiteId: WS, requesterId: APROBADOR, requestType: "repuestos", urgency: "normal", status: "approved",
      createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.purchaseRequestItems).values({
      id: "ri-1b", requestId: "req-2", productNameFree: "Filtro de aceite", quantity: 1, unitOfMeasure: "unidad", status: "approved", partsNoteItemId: "npi-1",
      createdAt: now, updatedAt: now,
    })
    const result = await run("ri-1")
    expect(result.rejectedNoteLines).toBe(0)
    expect((await item("ri-1")).status).toBe("rejected")
    expect((await line("npi-1")).resolution).toBe("en_compra")
  })
})

describe("«No se consigue»: lo que no se puede", () => {
  const untouched = async () => {
    expect((await item("ri-1")).status).toBe("approved")
    expect((await line("npi-1")).resolution).toBe("en_compra")
    expect(notified).toHaveLength(0)
  }

  it("exige un motivo de al menos 10 caracteres", async () => {
    await expect(run("ri-1", { reason: "   corto " })).rejects.toThrow(/al menos 10 caracteres/)
    await untouched()
  })

  it("no toca un ítem que ya está en una orden de compra", async () => {
    await inMemoryDb.update(schema.purchaseRequestItems).set({ status: "in_purchase_order" }).where(eq(schema.purchaseRequestItems.id, "ri-1"))
    await expect(run("ri-1")).rejects.toThrow(/ya no está pendiente de compra/)
    expect((await line("npi-1")).resolution).toBe("en_compra")
  })

  it("no toca un ítem aprobado cubierto por una línea de OC vigente", async () => {
    await inMemoryDb.insert(schema.suppliers).values({ id: "sup-1", name: "Proveedor", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.purchaseOrders).values({
      id: "oc-1", code: "OC-2026-0001", worksiteId: WS, supplierId: "sup-1", createdBy: COMPRADOR, status: "draft", createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.purchaseOrderItems).values({
      id: "oci-1", purchaseOrderId: "oc-1", requestItemId: "ri-1", productNameFree: "Filtro de aceite", quantity: 2, unitOfMeasure: "unidad", status: "issued",
    })
    await expect(run("ri-1")).rejects.toThrow(/ya está en una orden de compra/)
    await untouched()
  })

  it("no vuelve a rechazar un ítem rechazado, y la segunda llamada no cambia nada", async () => {
    await run("ri-1")
    notified.length = 0
    await expect(run("ri-1")).rejects.toThrow(/ya está rechazado/)
    const decisions = await inMemoryDb.select().from(schema.approvalDecisions).where(eq(schema.approvalDecisions.requestItemId, "ri-1"))
    expect(decisions).toHaveLength(1)
  })

  it("no toca los ítems de una solicitud cancelada", async () => {
    await inMemoryDb.update(schema.purchaseRequests).set({ status: "cancelled" })
    await expect(run("ri-1")).rejects.toThrow(/ya está cancelada/)
    expect((await item("ri-1")).status).toBe("approved")
  })

  it("respeta el alcance de faena de quien lo marca", async () => {
    await expect(run("ri-1", { scope: [OTRA] })).rejects.toThrow(/No tienes acceso a la faena/)
    await untouched()
    await expect(run("ri-1", { scope: [WS] })).resolves.toMatchObject({ requestCode: "REP-2026-0001" })
  })

  it("un ítem inexistente se dice con claridad", async () => {
    await expect(run("ri-fantasma")).rejects.toThrow(/ya no existe/)
  })
})
