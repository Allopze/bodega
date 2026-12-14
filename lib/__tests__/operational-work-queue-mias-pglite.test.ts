/**
 * B-COLA (CQ-1, CQ-2): una fila por solicitud, el solicitante no ve su solicitud enviada como pendiente
 * y «Mías» es la vista por defecto: lo de ejecución asignado a otra persona pasa a «Del equipo» y el
 * contador del menú cuenta lo mismo que la lista.
 *
 * PGlite propio: los fixtures compartidos tienen asserts sobre totales globales de la cola.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import path from "node:path"
import type { Session } from "next-auth"
import * as schema from "@/db/schema"
import type { DB } from "@/db"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))

const migrationsFolder = path.resolve(process.cwd(), "db/migrations")

import { getOperationalWorkCount, getOperationalWorkQueue } from "@/lib/services/operational-work-queue"

describe("cola operacional — una fila por solicitud y vista «Mías»", () => {
  const now = "2026-08-13T12:00:00.000Z"
  const ws = "ws-mias"
  const me = "user-mias"
  const other = "user-otra"

  const session = (id: string, permissions: string[]) => ({
    expires: "2099-01-01T00:00:00.000Z",
    user: { id, name: "T", email: `${id}@chome.cl`, roles: [], permissions, worksiteIds: [ws], primaryWorksiteId: ws, avatarColor: null, isActive: true },
  }) as Session

  beforeAll(async () => {
    await migratePGlite(pg, migrationsFolder)
    await inMemoryDb.insert(schema.worksites).values({ id: ws, name: "Faena Mías", code: "MIAS", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.users).values([
      { id: me, name: "Yo", email: "yo@chome.cl", hashedPassword: "h", isActive: true, createdAt: now, updatedAt: now },
      { id: other, name: "Otra", email: "otra@chome.cl", hashedPassword: "h", isActive: true, createdAt: now, updatedAt: now },
    ])
    // Solicitud enviada por mí con tres ítems por decidir, y un borrador mío.
    await inMemoryDb.insert(schema.purchaseRequests).values([
      { id: "req-env", code: "SOL-ENV", worksiteId: ws, requesterId: me, requestType: "epp", status: "submitted", createdAt: now, updatedAt: now },
      { id: "req-rep", code: "SOL-REP", worksiteId: ws, requesterId: me, requestType: "repuestos", status: "draft", createdAt: now, updatedAt: now },
      { id: "req-bor", code: "SOL-BOR", worksiteId: ws, requesterId: me, requestType: "epp", status: "draft", createdAt: now, updatedAt: now },
    ])
    await inMemoryDb.insert(schema.purchaseRequestItems).values([0, 1, 2].map((n) => ({
      id: `it-${n}`, requestId: "req-env", productNameFree: `Cosa ${n}`, quantity: 1, unitOfMeasure: "unidad",
      status: "requested", sortOrder: n, createdAt: now, updatedAt: now,
    })))
    // Dos CAPA por hacer: una mía y una de otra persona.
    const capa = (id: string, responsible: string) => ({
      id, code: id.toUpperCase(), sourceType: "manual", sourceId: id, sourceItemId: `${id}-1`, worksiteId: ws,
      finding: "Hallazgo", actionDescription: "Acción", responsibleUserId: responsible, responsibleSnapshot: "x",
      responsibleRole: "x", priority: "high", targetDate: "2099-12-31", status: "pending",
      evidenceRequired: true, createdByUserId: me, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.preventionCapaActions).values([capa("capa-mia", me), capa("capa-otra", other)])
  })

  afterAll(async () => { await pg.close() })

  it("quien envió la solicitud no la ve como pendiente: sólo ve su borrador", async () => {
    const result = await getOperationalWorkQueue(session(me, ["requests:view_own", "requests:create"]), { module: "solicitudes" })
    expect(result.items.map((i) => [i.sourceId, i.actionKey])).toEqual([["req-bor", "complete"]])
  })

  it("el borrador se completa con el permiso de su tipo: repuestos pide repuestos:submit", async () => {
    const ids = async (permissions: string[]) =>
      (await getOperationalWorkQueue(session(me, permissions), { module: "solicitudes" })).items.map((i) => i.sourceId)
    expect(await ids(["requests:view_own", "repuestos:submit"])).toEqual(["req-rep"])
    expect((await ids(["requests:view_own", "requests:create", "repuestos:submit"])).sort()).toEqual(["req-bor", "req-rep"])
  })

  it("quien aprueba ve UNA fila por solicitud, aunque tenga tres ítems por decidir", async () => {
    const result = await getOperationalWorkQueue(session(other, ["approvals:approve"]), { module: "aprobaciones" })
    expect(result.items.map((i) => i.id)).toEqual(["purchase_request:req-env:approve"])
    expect(result.items[0]?.title).toBe("Aprobar Cosa 0 y 2 ítems más")
  })

  it("«Mías» es la vista por defecto y «Del equipo» muestra lo ajeno con su conteo", async () => {
    const s = session(me, ["prevention:capa:manage", "prevention:capa:complete"])
    const mine = await getOperationalWorkQueue(s, { module: "capa" })
    expect(mine.items.map((i) => i.sourceId)).toEqual(["capa-mia"])
    expect(mine.summary).toMatchObject({ viewMine: 1, otherCount: 1 })

    const team = await getOperationalWorkQueue(s, { module: "capa", view: "team" })
    expect(team.items.map((i) => i.sourceId).sort()).toEqual(["capa-mia", "capa-otra"])
  })

  it("el número del menú es el de «Mías»", async () => {
    const s = session(me, ["prevention:capa:manage", "prevention:capa:complete"])
    expect(await getOperationalWorkCount(s)).toBe(1)
    expect((await getOperationalWorkQueue(s)).total).toBe(1)
  })
})
