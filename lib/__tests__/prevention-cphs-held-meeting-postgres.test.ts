/**
 * CPHS-5 (F50): «Registrar sesión realizada» bajo concurrencia, contra PostgreSQL real.
 *
 * El rechazo del reintento idéntico (la señal cayó tras guardar y la persona reenvía) es un SELECT, y `nextval` del folio no
 * bloquea: dos envíos simultáneos pasaban los dos el chequeo y dejaban dos sesiones cerradas iguales con sus CAPA
 * duplicadas. `recordHeldCommitteeMeeting` bloquea la fila del comité (FOR UPDATE) antes del chequeo. PGlite es de una sola
 * conexión: sólo Postgres real ejerce esta garantía.
 *
 * Gate: PREVENTION_CPHS_DATABASE_URL + PREVENTION_CPHS_ALLOW_DESTRUCTIVE_RESET=true (la misma pareja que `prevention-cphs-postgres`).
 */
import path from "node:path"
import postgres from "postgres"
import { and, eq, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import {
  assertSafeDestructiveDatabase,
  getDatabaseNameFromUrl,
  getMaintenanceDatabaseUrl,
  quotePostgresIdentifier,
} from "@/lib/testing/destructive-database-guard"

const databaseUrl = process.env.PREVENTION_CPHS_DATABASE_URL
const canReset = process.env.PREVENTION_CPHS_ALLOW_DESTRUCTIVE_RESET === "true"
const describeIf = databaseUrl && canReset ? describe : describe.skip
const previousDatabaseUrl = process.env.DATABASE_URL
let client: postgres.Sql | undefined
let testDb: ReturnType<typeof drizzle<typeof schema>> | undefined

const MANAGER = {
  userId: "hm-manager",
  scope: { mode: "some", ids: ["ws-hm"] } as WorksiteScope,
  permissions: ["prevention:cphs:view", "prevention:cphs:manage"],
}
const HELD_AT = "2026-08-10T14:00:00.000Z"
const MINUTES = "Se revisaron las condiciones de trabajo y se acordó reforzar la señalización del patio."

function getDb() {
  if (!testDb) throw new Error("Test database not initialised")
  return testDb
}

async function upload(name: string) {
  const filePath = `storage/cphs-evidence/${name}.pdf`
  await getDb().insert(schema.preventionEvidenceUploads).values({
    path: filePath, domain: "cphs", uploadedByUserId: MANAGER.userId, worksiteId: null, sha256: "c".repeat(64), sizeBytes: 10, mimeType: "application/pdf", createdAt: new Date().toISOString(),
  })
  return filePath
}

const held = (minutesPath: string, extra: Record<string, unknown> = {}) => ({
  committeeId: "c-hm", meetingType: "ordinary", heldAt: HELD_AT, minutes: MINUTES, minutesPath,
  attendedMemberIds: ["m-hm-workers", "m-hm-company"],
  agreements: [{ description: "Reforzar la señalización", actionDescription: "Instalar letreros", targetDate: "2026-09-09" }],
  ...extra,
})

describeIf("«Registrar sesión realizada» concurrente on real PostgreSQL", () => {
  beforeAll(async () => {
    assertSafeDestructiveDatabase({ databaseUrl: databaseUrl!, allowDestructiveReset: canReset, context: "PREVENTION_CPHS" })
    await ensureDatabaseExists(databaseUrl!)
    await resetDatabase(databaseUrl!)
    const migrationClient = postgres(databaseUrl!, { max: 1, onnotice: () => undefined })
    await migrate(drizzle(migrationClient), { migrationsFolder: path.resolve(process.cwd(), "db/migrations") })
    await migrationClient.end()
    client = postgres(databaseUrl!, { max: 10, onnotice: () => undefined })
    testDb = drizzle(client, { schema })
    ;(globalThis as typeof globalThis & { __db?: typeof testDb }).__db = testDb
    process.env.DATABASE_URL = databaseUrl
    vi.resetModules()

    const now = new Date().toISOString()
    const db = getDb()
    await db.insert(schema.users).values({ id: MANAGER.userId, name: "Prevencionista", email: "held-manager@test.local", hashedPassword: "x", isActive: true, createdAt: now, updatedAt: now })
    await db.insert(schema.worksites).values({ id: "ws-hm", name: "Faena held", code: "HM", isActive: true, createdAt: now, updatedAt: now })
    await db.insert(schema.workers).values([
      { id: "wk-hm-1", firstName: "Ana", lastName: "Rojas", worksiteId: "ws-hm", isActive: true, createdAt: now },
      { id: "wk-hm-2", firstName: "Luis", lastName: "Soto", worksiteId: "ws-hm", isActive: true, createdAt: now },
    ])
    await db.insert(schema.preventionCommittees).values({ id: "c-hm", worksiteId: "ws-hm", name: "CPHS held", constitutedOn: "2026-01-15", mandateEndsOn: "2028-01-15", createdByUserId: MANAGER.userId })
    await db.insert(schema.preventionCommitteeMembers).values([
      { id: "m-hm-workers", committeeId: "c-hm", workerId: "wk-hm-1", representation: "workers", seat: "titular", status: "active" },
      { id: "m-hm-company", committeeId: "c-hm", workerId: "wk-hm-2", representation: "company", seat: "titular", status: "active" },
    ])
  }, 120_000)

  afterAll(async () => {
    ;(globalThis as typeof globalThis & { __db?: unknown }).__db = undefined
    await client?.end()
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = previousDatabaseUrl
  })

  it("cinco envíos idénticos simultáneos dejan UNA sesión cerrada y UNA serie de CAPA; los demás se rechazan como duplicados", async () => {
    const service = await import("@/lib/services/prevention-cphs")
    const minutesPath = await upload("acta-dup")
    const attempts = await Promise.allSettled(Array.from({ length: 5 }, () => service.recordHeldCommitteeMeeting(held(minutesPath), MANAGER)))

    const ok = attempts.filter((attempt) => attempt.status === "fulfilled")
    const rejected = attempts.filter((attempt): attempt is PromiseRejectedResult => attempt.status === "rejected")
    expect(ok).toHaveLength(1)
    expect(rejected).toHaveLength(4)
    for (const attempt of rejected) expect((attempt.reason as Error).message).toMatch(/ya quedó registrada como CPHS-\d{4}-\d{4}/)

    const meetings = await getDb().select().from(schema.preventionCommitteeMeetings).where(eq(schema.preventionCommitteeMeetings.committeeId, "c-hm"))
    expect(meetings).toHaveLength(1)
    expect(meetings[0]).toMatchObject({ status: "closed", minutesPath })
    const capas = await getDb().select().from(schema.preventionCapaActions).where(eq(schema.preventionCapaActions.sourceType, "cphs"))
    expect(capas).toHaveLength(1)
    const agreements = await getDb().select().from(schema.preventionCommitteeAgreements)
    expect(agreements).toHaveLength(1)
    const attendance = await getDb().select().from(schema.preventionCommitteeAttendance).where(eq(schema.preventionCommitteeAttendance.meetingId, meetings[0]!.id))
    expect(attendance).toHaveLength(2)
  }, 60_000)

  it("dos sesiones DISTINTAS del mismo comité en paralelo se registran las dos, con folios distintos y sin bloquearse", async () => {
    const service = await import("@/lib/services/prevention-cphs")
    const [first, second] = [await upload("acta-a"), await upload("acta-b")]
    const results = await Promise.all([
      service.recordHeldCommitteeMeeting(held(first, { minutes: `${MINUTES} Primera sesión del día.` }), MANAGER),
      service.recordHeldCommitteeMeeting(held(second, { minutes: `${MINUTES} Segunda sesión del día.` }), MANAGER),
    ])
    expect(new Set(results.map((result) => result.meeting.code)).size).toBe(2)
    const closed = await getDb().select().from(schema.preventionCommitteeMeetings)
      .where(and(eq(schema.preventionCommitteeMeetings.committeeId, "c-hm"), eq(schema.preventionCommitteeMeetings.status, "closed")))
    expect(closed).toHaveLength(3)
  }, 60_000)

  it("las comprobaciones previsibles se rechazan ANTES de reservar folios: ni la sesión ni la CAPA dejan huecos en su serie", async () => {
    const service = await import("@/lib/services/prevention-cphs")
    const folioOf = (code: string) => Number(code.slice(-4))
    const agreement = { description: "Reforzar la señalización", actionDescription: "Instalar letreros", targetDate: "2026-09-09" }
    const first = await service.recordHeldCommitteeMeeting(held(await upload("acta-gap-0"), { minutes: `${MINUTES} Base de folios.`, agreements: [agreement] }), MANAGER)
    const [firstCapa] = await getDb().select().from(schema.preventionCapaActions).where(eq(schema.preventionCapaActions.sourceId, first.meeting.id))

    // Un archivo que ya respalda un registro de otra faena, uno que no se subió, un incidente y un responsable inexistentes y una
    // sugerencia ya resuelta: cada uno rechazaba el cierre DESPUÉS de reservar el folio (SEQUENCE nativa: no se revierte).
    const now = new Date().toISOString()
    await getDb().insert(schema.worksites).values({ id: "ws-hm-otra", name: "Faena ajena", code: "HMO", isActive: true, createdAt: now, updatedAt: now })
    const foreign = await upload("acta-gap-ajena")
    await getDb().update(schema.preventionEvidenceUploads).set({ worksiteId: "ws-hm-otra", claimedAt: now }).where(eq(schema.preventionEvidenceUploads.path, foreign))
    const fresh = await upload("acta-gap-1")
    const attempt = (extra: Record<string, unknown>) => service.recordHeldCommitteeMeeting(held(fresh, { minutes: `${MINUTES} Intento ${Math.random()}.`, ...extra }), MANAGER)
    await expect(service.recordHeldCommitteeMeeting(held(foreign, { minutes: `${MINUTES} Ajena.` }), MANAGER)).rejects.toThrow(/otra faena/)
    await expect(attempt({ minutesPath: "storage/cphs-evidence/inventada.pdf" })).rejects.toThrow(/subido a la plataforma/)
    await expect(attempt({ negligenceRulings: [{ incidentId: "inc-no-existe", subject: "Caída", decision: "no_hubo" }] })).rejects.toThrow(/incidente del pronunciamiento no existe/)
    await expect(attempt({ agreements: [agreement, { ...agreement, responsibleUserId: "u-no-existe" }] })).rejects.toThrow(/responsable no existe/)
    await expect(attempt({ meetingType: "extraordinary", extraordinaryReason: "accidente_grave", suggestionId: "sg-no-existe" })).rejects.toThrow(/ya fue resuelta o descartada/)

    const next = await service.recordHeldCommitteeMeeting(held(fresh, { minutes: `${MINUTES} Siguiente.`, agreements: [agreement] }), MANAGER)
    expect(folioOf(next.meeting.code)).toBe(folioOf(first.meeting.code) + 1)
    const [nextCapa] = await getDb().select().from(schema.preventionCapaActions).where(eq(schema.preventionCapaActions.sourceId, next.meeting.id))
    expect(folioOf(nextCapa!.code)).toBe(folioOf(firstCapa!.code) + 1)
  }, 60_000)
})

async function resetDatabase(url: string) {
  const setupClient = postgres(url, { max: 1, onnotice: () => undefined })
  const setupDb = drizzle(setupClient)
  try {
    await setupDb.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`)
    await setupDb.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`)
    await setupDb.execute(sql`CREATE SCHEMA public`)
    await setupDb.execute(sql`CREATE SCHEMA drizzle`)
    await setupDb.execute(sql`GRANT ALL ON SCHEMA public TO PUBLIC`)
  } finally { await setupClient.end() }
}

async function ensureDatabaseExists(url: string) {
  const databaseName = getDatabaseNameFromUrl(url)
  const maintenanceClient = postgres(getMaintenanceDatabaseUrl(url), { max: 1, onnotice: () => undefined })
  try {
    const rows = await maintenanceClient<{ exists: number }[]>`SELECT 1 AS exists FROM pg_database WHERE datname = ${databaseName} LIMIT 1`
    if (rows.length === 0) await maintenanceClient.unsafe(`CREATE DATABASE ${quotePostgresIdentifier(databaseName)}`)
  } finally { await maintenanceClient.end() }
}
