/**
 * IC-4 (F70): la fila de CAPA dice el verbo del paso que sigue y sólo le llega a quien puede darlo.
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

import { getOperationalWorkQueue } from "@/lib/services/operational-work-queue"

const now = "2026-12-13T12:00:00.000Z"
const ws = "ws-capa-est"
const [jefa, jt, creador, otro] = ["u-jefa", "u-jt", "u-creador", "u-otro"]

const session = (id: string, permissions: string[]) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id, name: id, email: `${id}@chome.cl`, roles: [], permissions, worksiteIds: [ws], primaryWorksiteId: ws, avatarColor: null, isActive: true },
}) as Session

let seq = 0
async function addCapa(opts: { status: string; responsible?: string | null; createdBy?: string; completedBy?: string | null; verifiedBy?: string | null; sourceType?: string }) {
  const id = `capa-${++seq}`
  await inMemoryDb.insert(schema.preventionCapaActions).values({
    id, code: `CAPA-EST-${seq}`, sourceType: opts.sourceType ?? "manual", sourceId: `src-${seq}`, worksiteId: ws,
    finding: "Hallazgo", actionDescription: "Acción", responsibleUserId: opts.responsible ?? null,
    priority: "high", targetDate: "2026-12-31", status: opts.status, evidenceRequired: true,
    createdByUserId: opts.createdBy ?? creador, completedByUserId: opts.completedBy ?? null, verifiedByUserId: opts.verifiedBy ?? null, createdAt: now, updatedAt: now,
  })
  return id
}

async function capas(s: Session) {
  const result = await getOperationalWorkQueue(s, { view: "team", limit: 100 })
  return result.items.filter((i) => i.sourceType === "capa")
}
const byId = (items: Awaited<ReturnType<typeof capas>>, id: string) => items.find((i) => i.sourceId === id)

describe("cola operacional — CAPA por estado (IC-4)", () => {
  beforeAll(async () => {
    await migratePGlite(pg, migrationsFolder)
    await pg.exec("set time zone 'UTC'")
    await inMemoryDb.insert(schema.worksites).values({ id: ws, name: "Faena", code: "EST", isActive: true, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.users).values([jefa, jt, creador, otro].map((id) => ({
      id, name: id, email: `${id}@chome.cl`, hashedPassword: "h", isActive: true, createdAt: now, updatedAt: now,
    })))
  })
  afterAll(async () => { await pg.close() })

  it("cada estado dice su verbo y exige el permiso de su paso", async () => {
    const pendiente = await addCapa({ status: "pending", responsible: jt })
    const enVerificacion = await addCapa({ status: "pending_verification", responsible: jt, completedBy: jt })
    const verificada = await addCapa({ status: "verified", responsible: jt })

    const gestor = await capas(session(jefa, ["prevention:capa:manage", "prevention:capa:complete"]))
    expect(byId(gestor, pendiente)).toMatchObject({ title: expect.stringMatching(/^Iniciar CAPA-EST-/), ctaLabel: "Iniciar" })
    expect(byId(gestor, enVerificacion)).toBeUndefined()
    expect(byId(gestor, verificada)).toBeUndefined()

    const verificador = await capas(session(otro, ["prevention:capa:verify"]))
    expect(byId(verificador, enVerificacion)).toMatchObject({ title: expect.stringMatching(/^Verificar CAPA-EST-/), ctaLabel: "Verificar" })
    expect(byId(verificador, pendiente)).toBeUndefined()

    const cierre = await capas(session(otro, ["prevention:capa:close"]))
    expect(byId(cierre, verificada)).toMatchObject({ title: expect.stringMatching(/^Cerrar CAPA-EST-/) })
  })

  it("la jefa no ve la CAPA que derivó, creó o completó; con la excepción de segregación sí", async () => {
    const propia = await addCapa({ status: "pending_verification", createdBy: jefa, responsible: jt })
    const completada = await addCapa({ status: "pending_verification", completedBy: jefa, responsible: jt })
    const ajena = await addCapa({ status: "pending_verification", responsible: jt })
    const verify = await capas(session(jefa, ["prevention:capa:verify"]))
    expect(byId(verify, propia)).toBeUndefined()
    expect(byId(verify, completada)).toBeUndefined()
    expect(byId(verify, ajena)).toBeDefined()
    const conExcepcion = await capas(session(jefa, ["prevention:capa:verify", "prevention:capa:override_segregation"]))
    expect(byId(conExcepcion, propia)).toBeDefined()
  })

  it("verificar ≠ cerrar (AR-7): quien verificó no ve «Cerrar» de su acción; con la excepción sí; otra persona sí", async () => {
    const verificadaPorJefa = await addCapa({ status: "verified", verifiedBy: jefa })
    const verificadaPorOtro = await addCapa({ status: "verified", verifiedBy: otro })
    const cierra = await capas(session(jefa, ["prevention:capa:close"]))
    expect(byId(cierra, verificadaPorJefa)).toBeUndefined()
    expect(byId(cierra, verificadaPorOtro)).toMatchObject({ ctaLabel: "Cerrar" })
    const conExcepcion = await capas(session(jefa, ["prevention:capa:close", "prevention:capa:override_segregation"]))
    expect(byId(conExcepcion, verificadaPorJefa)).toBeDefined()
    expect(byId(await capas(session(otro, ["prevention:capa:close"])), verificadaPorJefa)).toBeDefined()
  })

  it("una CAPA de PPA verificada no ofrece «Cerrar» (la cierra el PPA y el motor genérico la rechaza), ni con la excepción", async () => {
    const dePpa = await addCapa({ status: "verified", verifiedBy: otro, sourceType: "ppa" })
    const manual = await addCapa({ status: "verified", verifiedBy: otro })
    for (const permissions of [["prevention:capa:close"], ["prevention:capa:close", "prevention:capa:override_segregation"]]) {
      const items = await capas(session(jefa, permissions))
      expect(byId(items, dePpa)).toBeUndefined()
      expect(byId(items, manual)).toMatchObject({ ctaLabel: "Cerrar" })
    }
  })

  it("una CAPA de PPA no segrega por persona", async () => {
    const ppa = await addCapa({ status: "pending_verification", createdBy: jefa, sourceType: "ppa" })
    expect(byId(await capas(session(jefa, ["prevention:capa:verify"])), ppa)).toBeDefined()
  })

  it("el jefe de terreno (ejecuta sin gestionar) sólo ve las CAPA que tiene asignadas", async () => {
    const suya = await addCapa({ status: "in_progress", responsible: jt })
    const ajena = await addCapa({ status: "in_progress", responsible: otro })
    const sinDueno = await addCapa({ status: "in_progress", responsible: null })
    const pendAjena = await addCapa({ status: "pending", responsible: otro })
    const items = await capas(session(jt, ["prevention:capa:view", "prevention:capa:complete"]))
    expect(byId(items, suya)).toMatchObject({ title: expect.stringMatching(/^Completar CAPA-EST-/) })
    for (const id of [ajena, sinDueno, pendAjena]) expect(byId(items, id), id).toBeUndefined()
  })

  it("en proceso: quien gestiona la ve si no hay responsable, no si la tiene otro", async () => {
    const sinDueno = await addCapa({ status: "in_progress", responsible: null })
    const deOtro = await addCapa({ status: "in_progress", responsible: jt })
    const items = await capas(session(jefa, ["prevention:capa:manage", "prevention:capa:complete"]))
    expect(byId(items, sinDueno)).toBeDefined()
    expect(byId(items, deOtro)).toBeUndefined()
  })

  it("un perfil de sólo lectura no recibe filas de CAPA", async () => {
    expect(await capas(session(otro, ["prevention:capa:view"]))).toEqual([])
  })
})
