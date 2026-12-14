/**
 * PV-10 (F58, F47): «Mis pendientes» trae la sesión convocada que ya pasó sin acta y la reunión extraordinaria por decidir,
 * sólo para quien puede resolverlas (`prevention:cphs:manage`) y sólo en su faena.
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

const NOW = new Date().toISOString()
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString()
const me = "user-cq-me"

const session = (permissions: string[], worksiteIds: string[]) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id: me, name: "T", email: `${me}@chome.cl`, roles: [], permissions, worksiteIds, primaryWorksiteId: worksiteIds[0] ?? null, avatarColor: null, isActive: true },
}) as Session

async function rows(s: Session, worksiteId?: string) {
  const result = await getOperationalWorkQueue(s, { module: "cphs", view: "team", limit: 100, worksiteId })
  return result.items
}
const keys = (items: Awaited<ReturnType<typeof rows>>) => items.map((item) => `${item.sourceType}:${item.sourceId}`).sort()

let seq = 0
async function meetingOf(committeeId: string, opts: { status?: string; scheduledFor: string }) {
  const id = `mt-cq-${++seq}`
  await inMemoryDb.insert(schema.preventionCommitteeMeetings).values({
    id, code: `CPHS-2026-${String(seq).padStart(4, "0")}`, committeeId, meetingType: "ordinary", scheduledFor: opts.scheduledFor,
    agenda: "Revisión de los accidentes del mes", status: opts.status ?? "scheduled", createdByUserId: me,
  } as never)
  return id
}
async function suggestionOf(committeeId: string, worksiteId: string, opts: { reason?: string; resolved?: string; dismissed?: boolean } = {}) {
  const id = `sg-cq-${++seq}`
  await inMemoryDb.insert(schema.preventionCommitteeMeetingSuggestions).values({
    id, committeeId, worksiteId, reason: opts.reason ?? "accidente_grave", sourceRef: `incident:${id}`,
    resolvedMeetingId: opts.resolved ?? null,
    ...(opts.dismissed ? { dismissedAt: NOW, dismissedByUserId: me, dismissReason: "Ya se trató en la sesión ordinaria" } : {}),
  })
  return id
}

describe("cola operacional — fuente «comité paritario» (PV-10)", () => {
  beforeAll(async () => {
    await migratePGlite(pg, migrationsFolder)
    await pg.exec("set time zone 'UTC'")
    await inMemoryDb.insert(schema.worksites).values(["ws-cq-a", "ws-cq-b"].map((id) => ({ id, name: id, code: id.toUpperCase(), isActive: true, createdAt: NOW, updatedAt: NOW })))
    await inMemoryDb.insert(schema.users).values({ id: me, name: me, email: `${me}@chome.cl`, hashedPassword: "h", isActive: true, createdAt: NOW, updatedAt: NOW })
    await inMemoryDb.insert(schema.preventionCommittees).values([
      { id: "c-cq-a", worksiteId: "ws-cq-a", name: "CPHS A", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: me },
      { id: "c-cq-b", worksiteId: "ws-cq-b", name: "CPHS B", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: me },
      { id: "c-cq-old", worksiteId: "ws-cq-a", name: "CPHS disuelto", status: "dissolved", constitutedOn: "2024-01-10", mandateEndsOn: "2026-01-10", createdByUserId: me },
    ] as never)
  })
  afterAll(async () => { await pg.close() })

  it("la sesión convocada cuya hora ya pasó pide cerrar su acta; la futura, la cerrada y la cancelada no", async () => {
    const pasada = await meetingOf("c-cq-a", { scheduledFor: day(-1) })
    await meetingOf("c-cq-a", { scheduledFor: day(+2) })
    await meetingOf("c-cq-a", { scheduledFor: day(-5), status: "closed" })
    await meetingOf("c-cq-a", { scheduledFor: day(-5), status: "cancelled" })
    const items = await rows(session(["prevention:cphs:manage"], ["ws-cq-a"]), "ws-cq-a")
    expect(keys(items)).toEqual([`cphs_minutes:${pasada}`])
    expect(items[0]).toMatchObject({ actionKey: "close_minutes", ctaLabel: "Cerrar acta", statusLabel: "Acta pendiente", href: "/prevencion/cphs/c-cq-a#sesiones" })
    expect(items[0]!.title).toMatch(/^Cerrar el acta de la sesión del \d{2}-\d{2}-\d{4}$/)
  })

  it("la sugerencia de reunión extraordinaria sin citar ni descartar aparece con el motivo en palabras de la pantalla", async () => {
    const abierta = await suggestionOf("c-cq-b", "ws-cq-b", { reason: "accidente_fatal" })
    const citada = await meetingOf("c-cq-b", { scheduledFor: day(+1) })
    await suggestionOf("c-cq-b", "ws-cq-b", { resolved: citada })
    await suggestionOf("c-cq-b", "ws-cq-b", { dismissed: true })
    const items = (await rows(session(["prevention:cphs:manage"], ["ws-cq-b"]), "ws-cq-b")).filter((item) => item.sourceType === "cphs_suggestion")
    expect(keys(items)).toEqual([`cphs_suggestion:${abierta}`])
    expect(items[0]).toMatchObject({ actionKey: "decide", ctaLabel: "Citar reunión", priority: "critical", href: "/prevencion/cphs/c-cq-b#reuniones-pendientes" })
    expect(items[0]!.title).toMatch(/^Decidir la reunión extraordinaria: /)
    expect(items[0]!.title).not.toContain("accidente_fatal")
  })

  it("ver el comité no es convocarlo: con sólo cphs:view la cola no ofrece nada", async () => {
    expect(await rows(session(["prevention:cphs:view"], ["ws-cq-a", "ws-cq-b"]))).toEqual([])
  })

  it("sólo se ve lo de la propia faena y nada de un comité disuelto", async () => {
    await meetingOf("c-cq-old", { scheduledFor: day(-3) })
    await suggestionOf("c-cq-old", "ws-cq-a")
    const onlyA = await rows(session(["prevention:cphs:manage"], ["ws-cq-a"]))
    expect(onlyA.every((item) => item.worksiteId === "ws-cq-a")).toBe(true)
    expect(onlyA.some((item) => item.subtitle === "CPHS disuelto")).toBe(false)
    expect(onlyA.some((item) => item.subtitle === "CPHS B")).toBe(false)
  })
})
