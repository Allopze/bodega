/**
 * D18 (aviso de «Verifica y cierra»): al pasar a `pending_verification` el aviso va a quien PUEDE cerrar. Quien terminó
 * el informe definitivo y los integrantes del equipo investigador tienen `incidents:close` pero `assertIncidentTransition`
 * los bloquea, así que no lo reciben (los mismos hechos que usa la guarda). Se sacan ANTES de elegir nivel: si eran los
 * únicos dueños locales, el aviso sube a los globales en vez de perderse. `prevention:sign_own_work` los exime.
 *
 * Dueños reales (`resolveWorksiteOwners` sin mock), sembrados con roles; sólo se intercepta el envío.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import { RE20_QUALITY_CRITERIA } from "@/lib/prevention/incidents"
import type { IncidentAccess } from "@/lib/services/prevention-incidents"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite compatibility
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const mocks = vi.hoisted(() => ({ createNotifications: vi.fn(async (..._args: unknown[]) => {}) }))
vi.mock("@/lib/services/notifications", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notifications")>()),
  createNotifications: mocks.createNotifications,
}))
vi.mock("@/lib/services/pdtp-adapters/incident-accreditation-connector", () => {
  const hook = () => vi.fn(async () => {})
  return {
    onIncidentReported: hook(), reconcileIncidentObligationsAfterTriage: hook(), onIncidentPreliminaryReported: hook(),
    onIncidentStatementRecorded: hook(), onIncidentDiatIssued: hook(), onIncidentInvestigationCompleted: hook(),
    onIncidentShiftDiffused: hook(), onIncidentMeasuresDiffused: hook(), onIncidentFollowupRecorded: hook(),
    onIncidentClosed: hook(), onIncidentOnePageDiffused: hook(), reconcileIncidentRe20Obligations: hook(),
  }
})

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
afterAll(async () => { delete testGlobal.__db; await pg.close() })

const WS = "ws-vn-1"
const WRITER = "u-vn-writer"
const MEMBER = "u-vn-member"
const CLOSER = "u-vn-closer"
const GLOBAL = "u-vn-global"
const ACTOR = "u-vn-actor"
const REVIEWER = "u-vn-reviewer"
const CLOSE = "prevention:incidents:close"
const OWN = "prevention:sign_own_work"
const scope: IncidentAccess["scope"] = { mode: "all", ids: [] }
const actor: IncidentAccess = { ctx: { userId: ACTOR }, scope, permissions: ["prevention:incidents:view", "prevention:incidents:investigate"] }
const writer: IncidentAccess = { ctx: { userId: WRITER }, scope, permissions: ["prevention:incidents:view", "prevention:incidents:investigate"] }

const NOW = new Date().toISOString()

/** `holders`: quién tiene `incidents:close` (todos locales en la faena salvo GLOBAL, que es global). */
async function seed(opts: { locals: string[]; withOwnWork?: string[] }) {
  for (const table of [
    schema.auditLog, schema.preventionIncidentInvestigations, schema.preventionIncidentRe20Mutations, schema.preventionIncidentRe20Workspaces,
    schema.preventionCapaActions, schema.preventionIncidentPeople, schema.preventionIncidents, schema.worksiteUsers, schema.userRoles,
    schema.rolePermissions, schema.roles, schema.permissions, schema.worksites, schema.users,
  ]) await inMemoryDb.delete(table)
  await inMemoryDb.insert(schema.users).values([WRITER, MEMBER, CLOSER, GLOBAL, ACTOR, REVIEWER].map((id) => ({ id, name: id, email: `${id}@vn.test`, hashedPassword: "x", isActive: true })))
  await inMemoryDb.insert(schema.worksites).values({ id: WS, name: "Faena VN", code: "FVN", isActive: true })
  await inMemoryDb.insert(schema.permissions).values([CLOSE, OWN].map((name) => ({ id: `perm-${name}`, name, module: "prevention" })))
  await inMemoryDb.insert(schema.roles).values([
    { id: "role-vn-local", name: "vn_local", label: "Cierre local", isGlobal: false },
    { id: "role-vn-global", name: "vn_global", label: "Cierre global", isGlobal: true },
    { id: "role-vn-own", name: "vn_own", label: "Firma propia", isGlobal: false },
  ])
  await inMemoryDb.insert(schema.rolePermissions).values([
    { roleId: "role-vn-local", permissionId: `perm-${CLOSE}` }, { roleId: "role-vn-global", permissionId: `perm-${CLOSE}` }, { roleId: "role-vn-own", permissionId: `perm-${OWN}` },
  ])
  await inMemoryDb.insert(schema.userRoles).values([
    ...opts.locals.map((userId) => ({ userId, roleId: "role-vn-local" })),
    { userId: GLOBAL, roleId: "role-vn-global" },
    ...(opts.withOwnWork ?? []).map((userId) => ({ userId, roleId: "role-vn-own" })),
  ])
  await inMemoryDb.insert(schema.worksiteUsers).values(opts.locals.map((userId) => ({ userId, worksiteId: WS })))
  await inMemoryDb.insert(schema.preventionIncidents).values({
    id: "inc-vn", code: "INC-VN", clientSubmissionId: "sub-vn", worksiteId: WS, companyName: "Empresa Test", eventType: "work_accident",
    occurredAt: NOW, knownAt: NOW, location: "Planta", initialNarrative: "Corte en la mano al limpiar la transmisión.",
    reportedByUserId: WRITER, actualSeverity: "lost_time", potentialSeverity: "high", status: "pending_capa", createdAt: NOW, updatedAt: NOW,
  })
  await inMemoryDb.insert(schema.preventionCapaActions).values({
    id: "capa-vn", code: "CAPA-VN", sourceType: "incident", sourceId: "inc-vn", worksiteId: WS, finding: "Resguardo suelto",
    actionDescription: "Instalar resguardo", responsibleUserId: WRITER, priority: "high", targetDate: "2027-01-01", status: "verified",
    createdByUserId: WRITER, createdAt: NOW, updatedAt: NOW,
  })
  const { savePreventionIncidentRe20Workspace } = await import("@/lib/services/prevention-incidents")
  const events = [{ id: "H1", description: "Lesión en la mano", verified: true }, { id: "H2", description: "La mano entró en la transmisión", verified: true }, { id: "H3", description: "Resguardo retirado", verified: true }]
  await savePreventionIncidentRe20Workspace({
    access: writer,
    input: {
      incidentId: "inc-vn", expectedVersion: 0, mutationId: "vn-mutation-0001",
      data: {
        methodology: "causal_tree",
        team: [{ userId: WRITER, role: "Investigador responsable" }, { userId: MEMBER, role: "Apoyo" }],
        tasks: [{ id: "definitive_report", sheet: "INV.DEF.ACC", label: "Informe definitivo", status: "completed", completedAt: "2026-12-10T12:00:00.000Z" }],
        definitive: { conclusion: "El resguardo retirado permitió el contacto con la transmisión.", chronology: [], preventiveInstruments: [] },
        causalTree: { events, relations: [{ from: "H3", to: "H2", type: "chain", justification: "Sin resguardo la transmisión quedó expuesta" }, { from: "H2", to: "H1", type: "chain" }] },
        measures: [{ id: "m1", rootCauseId: "H3", description: "Instalar resguardo fijo con enclavamiento", controlType: "Ingeniería", priority: "Alta", responsibleUserId: WRITER, verifierUserId: MEMBER, dueAt: "2027-01-15T12:00:00.000Z" }],
      },
    },
  })
  // La aprobación de la revisión de calidad (la hace otra persona) deja la investigación completada por WRITER, con su equipo.
  const { reviewPreventionIncidentRe20Quality } = await import("@/lib/services/prevention-incidents")
  await reviewPreventionIncidentRe20Quality({
    input: { incidentId: "inc-vn", expectedWorkspaceVersion: 1, decision: "approved", criteria: RE20_QUALITY_CRITERIA.map(({ id }) => ({ id, result: "meets" as const })) },
    access: { ctx: { userId: REVIEWER }, scope, permissions: ["prevention:incidents:view", "prevention:incidents:investigate", "prevention:incidents:review_quality"] },
  })
  mocks.createNotifications.mockClear()
}

async function toVerification() {
  const { transitionPreventionIncident } = await import("@/lib/services/prevention-incidents")
  const [incident] = await inMemoryDb.select().from(schema.preventionIncidents)
  await transitionPreventionIncident({ access: actor, input: { incidentId: "inc-vn", expectedVersion: incident!.version, toStatus: "pending_verification", reason: "CAPA verificadas y medidas listas" } })
  // Guardar el expediente también avisa («Te toca…»): sólo importa el aviso de verificación.
  const verification = () => mocks.createNotifications.mock.calls
    .map((call) => call as unknown as [string[], { title: string }])
    .filter(([, payload]) => payload.title === "Verifica y cierra: INC-VN")
  await vi.waitFor(() => expect(verification()).toHaveLength(1))
  return [...verification()[0]![0]].sort()
}

beforeEach(() => { mocks.createNotifications.mockClear() })

describe("D18: «Verifica y cierra» va a quien puede cerrar", () => {
  it("quien terminó el informe y el equipo no lo reciben; sí otro dueño local de cierre", async () => {
    await seed({ locals: [WRITER, MEMBER, CLOSER] })
    expect(await toVerification()).toEqual([CLOSER])
  })

  it("si eran los únicos dueños locales, el aviso sube a los globales en vez de perderse", async () => {
    await seed({ locals: [WRITER, MEMBER] })
    expect(await toVerification()).toEqual([GLOBAL])
  })

  it("`sign_own_work` los exime: pueden cerrar, así que reciben el aviso", async () => {
    await seed({ locals: [WRITER, MEMBER, CLOSER], withOwnWork: [MEMBER] })
    expect(await toVerification()).toEqual([CLOSER, MEMBER].sort())
  })
})
