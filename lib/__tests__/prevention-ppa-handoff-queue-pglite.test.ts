/**
 * PV-5 (F84): cada etapa del PPA existe en la cola sólo para quien puede darla, con su verbo, y un trabajo
 * detenido va arriba aunque la persona tenga decenas de filas con plazo. PGlite propio.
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

import { getOperationalWorkQueue } from "@/lib/services/operational-work-queue"

const now = "2026-12-13T12:00:00.000Z"
const ws = "ws-ppa-q"

const session = (id: string, permissions: string[]) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id, name: id, email: `${id}@chome.cl`, roles: [], permissions, worksiteIds: [ws], primaryWorksiteId: ws, avatarColor: null, isActive: true },
}) as Session

let seq = 0
async function addPpa(estado: string, extra: Partial<typeof schema.ppaSubmissions.$inferInsert> = {}) {
  const id = `ppa-q-${++seq}`
  await inMemoryDb.insert(schema.ppaSubmissions).values({
    id, worksiteId: ws, workerName: "Trabajador", workerRut: "11.111.111-1", workerCompany: "Chome", manualIdentificacion: true,
    tipoTrabajo: "trabajo_altura", esCritica: false, answersJson: {}, resultado: "detenido", triggeredReasons: [],
    estado, publicToken: `tok-${id}`, version: 1, createdAt: now, updatedAt: now, ...extra,
  })
  return id
}

async function rows(s: Session, limit = 100) {
  const result = await getOperationalWorkQueue(s, { view: "team", limit })
  return result.items.filter((i) => i.sourceType === "ppa")
}
const byId = (items: Awaited<ReturnType<typeof rows>>, id: string) => items.find((i) => i.sourceId === id)

describe("cola operacional — PPA por etapa (PV-5)", () => {
  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    await pg.exec("set time zone 'UTC'")
    await inMemoryDb.insert(schema.worksites).values({ id: ws, name: "Faena", code: "PQ", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.users).values({ id: "x", name: "x", email: "x@chome.cl", hashedPassword: "h", isActive: true, createdAt: now, updatedAt: now })
  })
  afterAll(async () => { await pg.close() })

  it("cada etapa le llega sólo a quien tiene su permiso, con su verbo", async () => {
    const detenido = await addPpa("detenido")
    const correccion = await addPpa("en_correccion")
    const porVerificar = await addPpa("pendiente_verificacion")
    const porAutorizar = await addPpa("pendiente_verificacion", { verifiedAt: now, verifiedByUserId: "x" })

    const prevFaena = await rows(session("prev", ["ppa:review", "ppa:correct"]))
    expect(byId(prevFaena, detenido)).toMatchObject({ ctaLabel: "Revisar caso PPA" })
    expect(byId(prevFaena, correccion)).toMatchObject({ ctaLabel: "Declarar controles" })
    // F84: quien declara no ve «Verificar corrección» ni «Autorizar reinicio».
    expect(byId(prevFaena, porVerificar)).toBeUndefined()
    expect(byId(prevFaena, porAutorizar)).toBeUndefined()

    const jefa = await rows(session("jefa", ["ppa:verify", "ppa:authorize_restart"]))
    expect(byId(jefa, porVerificar)).toMatchObject({ ctaLabel: "Verificar corrección" })
    expect(byId(jefa, porAutorizar)).toMatchObject({ ctaLabel: "Autorizar reinicio" })
    expect(byId(jefa, detenido)).toBeUndefined()
    expect(byId(jefa, correccion)).toBeUndefined()

    expect(await rows(session("lector", ["ppa:view"]))).toEqual([])
  })

  /*
   * Paso 0 de PV-5 (F84): por qué la jefa no veía la fila. No era el permiso (lo tiene) sino el orden: la cola abre
   * ordenada por plazo y la fila de PPA no tenía plazo, así que `due_sort` la mandaba a `9999-12-31`, detrás de cada
   * acción con fecha. Con ~160 ítems y páginas de 50 caía en la cuarta. Este caso la reproduce (sin plazo en la fila
   * falla: sale en la página 4) y fija la corrección: cada etapa trae el día desde el que espera.
   */
  it("un PPA abierto sale en la primera página, en el orden por defecto, aunque la persona tenga ~160 filas con plazo", async () => {
    const detenido = await addPpa("detenido")
    const porVerificar = await addPpa("pendiente_verificacion", { correctionDeclaredAt: now, correctionDeclaredByUserId: "x" })
    const enCorreccion = await addPpa("en_correccion", { reviewedAt: now })
    await inMemoryDb.insert(schema.preventionCapaActions).values(Array.from({ length: 160 }, (_, i) => ({
      id: `capa-relleno-${i}`, code: `CAPA-REL-${i}`, sourceType: "manual", sourceId: `rel-${i}`, worksiteId: ws,
      finding: "Hallazgo", actionDescription: "Acción", priority: "high", targetDate: "2026-12-20", status: "pending",
      evidenceRequired: true, createdByUserId: "x", createdAt: now, updatedAt: now,
    })))
    const s = session("jefa-todo", ["ppa:review", "ppa:correct", "ppa:verify", "prevention:capa:manage", "prevention:capa:complete"])
    const page = await getOperationalWorkQueue(s, { view: "team", limit: 50 })
    expect(page.total).toBeGreaterThan(160)
    for (const id of [detenido, porVerificar, enCorreccion]) {
      const row = page.items.find((i) => i.sourceType === "ppa" && i.sourceId === id)
      expect(row, id).toBeDefined()
      expect(row?.sourceDueAt).toBe("2026-12-13")
    }
    // Por prioridad también encabeza: un trabajo detenido es crítico en cada etapa.
    const byPriority = await getOperationalWorkQueue(s, { view: "team", limit: 50, sort: "priority" })
    expect(byPriority.items.slice(0, 3).every((i) => i.sourceType === "ppa" && i.priority === "critical")).toBe(true)
  })

  it("la fila dice su paso en el título y en el estado, sin guiones bajos", async () => {
    const id = await addPpa("en_correccion")
    const [row] = (await rows(session("prev-solo", ["ppa:correct"]))).filter((i) => i.sourceId === id)
    expect(row).toMatchObject({ title: "PPA: declara los controles de la corrección", statusLabel: "En corrección", ctaLabel: "Declarar controles" })
  })
})
