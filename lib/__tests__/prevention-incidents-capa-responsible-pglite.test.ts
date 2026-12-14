import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { IncidentAccess } from "@/lib/services/prevention-incidents"

/*
 * AR-4 y AR-3 con los permisos reales (sin mocks de la guarda): la CAPA que nace del incidente exige
 * responsable que pueda cumplirla (`capa:complete`) y le avisa; la lista de responsables de la DIAT
 * marca a quien puede abrir los datos reservados (D10: `incidents:notify` + `view_sensitive`).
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
vi.mock("@/lib/email/smtp", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email/smtp")>()),
  sendEmail: vi.fn(async () => undefined),
  sendBatchEmails: vi.fn(async () => undefined),
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const ACTOR = "u-inv"
const TERRENO = "u-terreno"
const SIN_PERMISO = "u-sin-permiso"
const DIAT_RESERVADO = "u-diat-reservado"
const DIAT_COMUN = "u-diat-comun"
const WS_ID = "ws-capa-resp"
const OCCURRED_AT = new Date(Date.now() - 60 * 60_000).toISOString()
const KNOWN_AT = new Date(Date.now() - 50 * 60_000).toISOString()

const access: IncidentAccess = {
  ctx: { userId: ACTOR },
  scope: { mode: "all", ids: [] },
  permissions: [
    "prevention:incidents:view", "prevention:incidents:report", "prevention:incidents:triage",
    "prevention:incidents:investigate", "prevention:capa:manage",
  ],
}

const PERMISSION_IDS = {
  "prevention:capa:complete": "p-capa-complete",
  "prevention:incidents:notify": "p-inc-notify",
  "prevention:incidents:view_sensitive": "p-inc-sensitive",
} as const

beforeEach(async () => {
  await inMemoryDb.delete(schema.notifications)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.preventionCapaActions)
  await inMemoryDb.delete(schema.preventionIncidentNotifications)
  await inMemoryDb.delete(schema.preventionIncidentPeople)
  await inMemoryDb.delete(schema.preventionIncidents)
  await inMemoryDb.delete(schema.userPermissions)
  await inMemoryDb.delete(schema.permissions)
  await inMemoryDb.delete(schema.worksiteUsers)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values([ACTOR, TERRENO, SIN_PERMISO, DIAT_RESERVADO, DIAT_COMUN].map((id) => (
    { id, name: id, email: `${id}@example.test`, hashedPassword: "x" }
  )))
  await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena CAPA", code: "FCAPA", isActive: true })
  await inMemoryDb.insert(schema.worksiteUsers).values([TERRENO, SIN_PERMISO, DIAT_RESERVADO, DIAT_COMUN].map((userId) => ({ userId, worksiteId: WS_ID })))
  await inMemoryDb.insert(schema.permissions).values(Object.entries(PERMISSION_IDS).map(([name, id]) => ({ id, name, module: "prevention" })))
  const grant = (userId: string, name: keyof typeof PERMISSION_IDS) => ({ userId, permissionId: PERMISSION_IDS[name] })
  await inMemoryDb.insert(schema.userPermissions).values([
    grant(TERRENO, "prevention:capa:complete"),
    grant(DIAT_RESERVADO, "prevention:incidents:notify"),
    grant(DIAT_RESERVADO, "prevention:incidents:view_sensitive"),
    grant(DIAT_COMUN, "prevention:incidents:notify"),
  ])
})

async function report() {
  const { reportPreventionIncident } = await import("@/lib/services/prevention-incidents")
  const { incident } = await reportPreventionIncident({
    access,
    input: {
      worksiteId: WS_ID, companyName: "Empresa Test", eventType: "work_accident",
      occurredAt: OCCURRED_AT, knownAt: KNOWN_AT, location: "Planta",
      initialNarrative: "Caída desde una plataforma de trabajo.",
      actualSeverity: "lost_time", potentialSeverity: "high", people: [],
      clientSubmissionId: "sub-capa-resp-1",
    },
  })
  return incident
}

const capaInput = (incident: { id: string; version: number }, extra: Record<string, unknown> = {}) => ({
  incidentId: incident.id, expectedVersion: incident.version, finding: "Resguardo retirado", actionDescription: "Reinstalar el resguardo",
  priority: "high", targetDate: "2027-02-01", ...extra,
})

describe("AR-4: la CAPA del incidente nace con un responsable que puede cumplirla", () => {
  it("sin responsable la rechaza y pide elegirlo", async () => {
    const { createPreventionIncidentCapa } = await import("@/lib/services/prevention-incidents")
    const incident = await report()
    await expect(createPreventionIncidentCapa({ input: capaInput(incident), access })).rejects.toThrow("Elige quién se hace cargo")
    expect(await inMemoryDb.select().from(schema.preventionCapaActions)).toHaveLength(0)
  })

  it("con un responsable que no puede completar CAPA la rechaza y no deja nada", async () => {
    const { createPreventionIncidentCapa } = await import("@/lib/services/prevention-incidents")
    const incident = await report()
    await expect(createPreventionIncidentCapa({ input: capaInput(incident, { responsibleUserId: SIN_PERMISO }), access }))
      .rejects.toThrow("no puede completar acciones CAPA en esta faena")
    expect(await inMemoryDb.select().from(schema.preventionCapaActions)).toHaveLength(0)
  })

  it("con quien puede cumplirla la crea y le avisa, con enlace a la CAPA y una sola vez", async () => {
    const { createPreventionIncidentCapa } = await import("@/lib/services/prevention-incidents")
    const incident = await report()
    const created = await createPreventionIncidentCapa({ input: capaInput(incident, { responsibleUserId: TERRENO }), access })
    expect(created.capa).toMatchObject({ sourceType: "incident", sourceId: incident.id, responsibleUserId: TERRENO })

    await vi.waitFor(async () => expect(await inMemoryDb.select().from(schema.notifications).where(eq(schema.notifications.userId, TERRENO))).toHaveLength(1))
    const [notice] = await inMemoryDb.select().from(schema.notifications).where(eq(schema.notifications.userId, TERRENO))
    expect(notice).toMatchObject({ entityHref: `/prevencion/capa/${created.capa.id}`, entityType: "prevention_capa" })
    // El actor, que la asignó, no recibe el aviso de su propia acción.
    expect(await inMemoryDb.select().from(schema.notifications).where(eq(schema.notifications.userId, ACTOR))).toHaveLength(0)
  })
})

describe("AR-3: el responsable de la DIAT que se ofrece puede abrir lo reservado", () => {
  it("marca a quien tiene `view_sensitive` y lo ofrece primero; el resto sigue en la lista", async () => {
    const { listIncidentNotificationResponsibles } = await import("@/lib/services/prevention-incidents")
    const list = await listIncidentNotificationResponsibles(access, WS_ID)
    expect(list.map((person) => [person.id, person.canSensitive])).toEqual([[DIAT_RESERVADO, true], [DIAT_COMUN, false]])
  })

  it("sin nadie con `incidents:notify` en la faena la lista queda vacía", async () => {
    const { listIncidentNotificationResponsibles } = await import("@/lib/services/prevention-incidents")
    await inMemoryDb.delete(schema.userPermissions)
    expect(await listIncidentNotificationResponsibles(access, WS_ID)).toEqual([])
  })
})
