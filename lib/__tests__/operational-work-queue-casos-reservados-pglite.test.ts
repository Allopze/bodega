/**
 * C1: «Mis pendientes» trae los casos reservados abiertos de los que quien mira es investigadora, con su código, su etapa y
 * su plazo, y nunca el relato. Sólo con los dos permisos del caso (`investigate` + `view`) Y siendo miembro activo del caso.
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

import { getOperationalWorkQueue } from "@/lib/services/operational-work-queue"
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "@/lib/utils"

const NOW = new Date().toISOString()
const SECRET = "RELATO-CIFRADO-NO-DEBE-SALIR"
const me = "user-rc-me"
const other = "user-rc-other"
const VIEW = "prevention:reserved_case:view"
const INVESTIGATE = "prevention:reserved_case:investigate"

const session = (permissions: string[], worksiteIds: string[]) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id: me, name: "T", email: `${me}@chome.cl`, roles: [], permissions, worksiteIds, primaryWorksiteId: worksiteIds[0] ?? null, avatarColor: null, isActive: true },
}) as Session

async function rows(s: Session, worksiteId?: string) {
  const result = await getOperationalWorkQueue(s, { module: "casos_reservados", view: "team", limit: 100, worksiteId })
  return result.items
}
const keys = (items: Awaited<ReturnType<typeof rows>>) => items.map((item) => item.sourceId).sort()

const today = todayInChile()
const instant = (plainDay: string) => chileDayStartInstant(plainDay)

let seq = 0
async function caseOf(worksiteId: string, opts: {
  category?: string; status?: string; derived?: boolean; reportSent?: boolean; closed?: boolean
  derivationDueOn?: string; investigationDueOn?: string; members?: Array<{ userId: string; role?: string; removed?: boolean }>
} = {}) {
  const id = `prc-rc-${++seq}`
  await inMemoryDb.insert(schema.preventionReservedCases).values({
    id, code: `RES-2026-RC${String(seq).padStart(6, "0")}`, worksiteId, category: opts.category ?? "ley_karin", status: opts.status ?? "abierto",
    encryptedPayload: SECRET, iv: "iv", authTag: "tag", keyVersion: "v1",
    receivedAt: instant(addDaysToPlainDate(today, -1)),
    derivationDueAt: instant(opts.derivationDueOn ?? addDaysToPlainDate(today, 2)),
    investigationDueAt: instant(opts.investigationDueOn ?? addDaysToPlainDate(today, 29)),
    derivedToDtAt: opts.derived ? NOW : null,
    reportSentToDtAt: opts.reportSent ? NOW : null,
    closedAt: opts.closed ? NOW : null,
    createdByUserId: other, createdAt: NOW, updatedAt: NOW,
  } as never)
  for (const m of opts.members ?? [{ userId: me }]) {
    await inMemoryDb.insert(schema.preventionReservedCaseMembers).values({
      caseId: id, userId: m.userId, memberRole: m.role ?? "investigador", purpose: "denuncia_recibida", assignedByUserId: other, assignedAt: NOW,
      ...(m.removed ? { removedAt: NOW, removedByUserId: other, removalReason: "Conflicto de interés" } : {}),
    })
  }
  return id
}

describe("cola operacional — fuente «casos reservados» (C1)", () => {
  beforeAll(async () => {
    await migratePGlite(pg, migrationsFolder)
    await pg.exec("set time zone 'UTC'")
    await inMemoryDb.insert(schema.worksites).values(["ws-rc-a", "ws-rc-b"].map((id) => ({ id, name: id, code: id.toUpperCase(), isActive: true, createdAt: NOW, updatedAt: NOW })))
    await inMemoryDb.insert(schema.users).values([me, other].map((id) => ({ id, name: id, email: `${id}@chome.cl`, hashedPassword: "h", isActive: true, createdAt: NOW, updatedAt: NOW })))
  })
  afterAll(async () => { await pg.close() })

  it("un caso Karin recién recibido trae el plazo de 3 días para derivar a la IT, y nunca el relato", async () => {
    const id = await caseOf("ws-rc-a")
    const items = await rows(session([VIEW, INVESTIGATE], ["ws-rc-a"]), "ws-rc-a")
    expect(keys(items)).toEqual([id])
    expect(items[0]).toMatchObject({
      sourceType: "reserved_case", actionKey: "step", module: "casos_reservados",
      statusLabel: "Recibida", sourceDueAt: addDaysToPlainDate(today, 2), priority: "high",
      ctaLabel: "Derivar o investigar", href: `/prevencion/casos-reservados/${id}`,
    })
    expect(items[0]!.title).toMatch(/^Derivar a la IT o iniciar la investigación del caso RES-2026-RC/)
    expect(items[0]!.subtitle).toBe("Ley Karin · Recibida")
    expect(JSON.stringify(items)).not.toContain(SECRET)
  })

  it("con el plazo de derivación vencido la fila es crítica", async () => {
    const id = await caseOf("ws-rc-b", { derivationDueOn: addDaysToPlainDate(today, -2) })
    const items = await rows(session([VIEW, INVESTIGATE], ["ws-rc-b"]), "ws-rc-b")
    expect(items.find((item) => item.sourceId === id)).toMatchObject({ priority: "critical", sourceDueAt: addDaysToPlainDate(today, -2) })
  })

  it("con la investigación iniciada el plazo es el de 30 días y la acción, el informe a la DT", async () => {
    const id = await caseOf("ws-rc-a", { status: "en_investigacion", investigationDueOn: addDaysToPlainDate(today, 20) })
    const item = (await rows(session([VIEW, INVESTIGATE], ["ws-rc-a"]), "ws-rc-a")).find((row) => row.sourceId === id)!
    expect(item).toMatchObject({ statusLabel: "En investigación interna", sourceDueAt: addDaysToPlainDate(today, 20), priority: "high", ctaLabel: "Registrar informe a la DT" })
    expect(item.title).toMatch(/^Enviar el informe a la DT del caso /)
  })

  it("derivado o con informe enviado, sólo espera el cierre y no lleva fecha; una categoría sin reloj tampoco", async () => {
    const derivado = await caseOf("ws-rc-a", { derived: true })
    const informe = await caseOf("ws-rc-a", { status: "en_investigacion", reportSent: true })
    const interna = await caseOf("ws-rc-a", { category: "investigacion_interna" })
    const items = await rows(session([VIEW, INVESTIGATE], ["ws-rc-a"]), "ws-rc-a")
    for (const id of [derivado, informe, interna]) {
      const item = items.find((row) => row.sourceId === id)!
      expect(item, id).toMatchObject({ sourceDueAt: null, priority: "normal", ctaLabel: "Cerrar caso" })
      expect(item.title).toMatch(/^Cerrar el caso /)
    }
    expect(items.find((row) => row.sourceId === derivado)!.statusLabel).toBe("Derivada a la Inspección del Trabajo")
    expect(items.find((row) => row.sourceId === informe)!.statusLabel).toBe("Informe enviado a la DT")
  })

  it("un caso cerrado o archivado no es un pendiente", async () => {
    const cerrado = await caseOf("ws-rc-a", { status: "cerrado", closed: true, derived: true })
    const archivado = await caseOf("ws-rc-a", { status: "archivado" })
    const ids = keys(await rows(session([VIEW, INVESTIGATE], ["ws-rc-a"]), "ws-rc-a"))
    expect(ids).not.toContain(cerrado)
    expect(ids).not.toContain(archivado)
  })

  it("sin ser miembro activo investigador no hay fila: ni por tener los permisos, ni retirado, ni como revisor", async () => {
    const ajeno = await caseOf("ws-rc-a", { members: [{ userId: other }] })
    const retirado = await caseOf("ws-rc-a", { members: [{ userId: me, removed: true }, { userId: other }] })
    const revisor = await caseOf("ws-rc-a", { members: [{ userId: me, role: "revisor" }, { userId: other }] })
    const ids = keys(await rows(session([VIEW, INVESTIGATE], ["ws-rc-a"]), "ws-rc-a"))
    for (const id of [ajeno, retirado, revisor]) expect(ids).not.toContain(id)
  })

  it("necesita investigar Y ver el caso: uno solo de los dos permisos no ofrece nada", async () => {
    await caseOf("ws-rc-a")
    expect(await rows(session([VIEW], ["ws-rc-a"]))).toEqual([])
    expect(await rows(session([INVESTIGATE], ["ws-rc-a"]))).toEqual([])
    expect(await rows(session(["prevention:reserved_case:report", VIEW], ["ws-rc-a"]))).toEqual([])
  })

  it("sólo trae los casos de la faena en el alcance de la sesión", async () => {
    const items = await rows(session([VIEW, INVESTIGATE], ["ws-rc-b"]))
    expect(items.length).toBeGreaterThan(0)
    expect(items.every((item) => item.worksiteId === "ws-rc-b")).toBe(true)
  })
})
