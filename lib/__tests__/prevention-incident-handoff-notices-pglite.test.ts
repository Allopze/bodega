import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { IncidentAccess } from "@/lib/services/prevention-incidents"

/*
 * Avisos de traspaso del evento (PV-1, PV-2, F1, C3): el evento nuevo avisa al triage de la
 * faena (y a los globales si es grave o fatal, D5); el triage avisa al responsable de la DIAT;
 * cada entrega del RE-20 avisa a quien sigue, nominal si la tarea tiene responsable.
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

const mocks = vi.hoisted(() => ({
  createNotifications: vi.fn(async () => {}),
  resolveWorksiteOwners: vi.fn(async (..._args: unknown[]) => ["u-dueno", "u-actor"]),
}))
vi.mock("@/lib/services/notifications", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notifications")>()),
  createNotifications: mocks.createNotifications,
}))
vi.mock("@/lib/services/notification-owners", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notification-owners")>()),
  resolveWorksiteOwners: mocks.resolveWorksiteOwners,
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const ACTOR = "u-actor"
const RESP = "u-diat"
/** Registra avisos pero no abre datos reservados: no puede ser responsable de la DIAT (F73). */
const NO_SENSITIVE = "u-sin-reservados"
const WS_ID = "ws-handoff-1"
const OCCURRED_AT = new Date(Date.now() - 60 * 60_000).toISOString()
const KNOWN_AT = new Date(Date.now() - 50 * 60_000).toISOString()

const access: IncidentAccess = {
  ctx: { userId: ACTOR },
  scope: { mode: "all", ids: [] },
  permissions: ["prevention:incidents:view", "prevention:incidents:report", "prevention:incidents:triage", "prevention:incidents:investigate"],
}

beforeEach(async () => {
  mocks.createNotifications.mockClear()
  mocks.resolveWorksiteOwners.mockClear()
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.preventionIncidentNotifications)
  await inMemoryDb.delete(schema.preventionIncidentRe20Mutations)
  await inMemoryDb.delete(schema.preventionIncidentRe20Workspaces)
  await inMemoryDb.delete(schema.preventionIncidentPeople)
  await inMemoryDb.delete(schema.preventionIncidents)
  await inMemoryDb.delete(schema.preventionCommitteeMeetingSuggestions)
  await inMemoryDb.delete(schema.preventionCommittees)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.userPermissions)
  await inMemoryDb.delete(schema.worksiteUsers)
  await inMemoryDb.delete(schema.permissions)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values([
    { id: ACTOR, name: "Quien reporta", email: "actor@example.test", hashedPassword: "x" },
    { id: RESP, name: "Responsable DIAT", email: "diat@example.test", hashedPassword: "x" },
    { id: NO_SENSITIVE, name: "Prevencionista sin reservados", email: "sin-reservados@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena traspaso", code: "FHND", isActive: true })
  // F73: la DIAT la completa quien registra avisos Y abre datos reservados, en la faena del evento.
  await inMemoryDb.insert(schema.permissions).values([
    { id: "perm-notify", name: "prevention:incidents:notify", module: "prevention" },
    { id: "perm-sensitive", name: "prevention:incidents:view_sensitive", module: "prevention" },
  ])
  await inMemoryDb.insert(schema.userPermissions).values([
    { userId: RESP, permissionId: "perm-notify" }, { userId: RESP, permissionId: "perm-sensitive" },
    { userId: NO_SENSITIVE, permissionId: "perm-notify" },
  ])
  await inMemoryDb.insert(schema.worksiteUsers).values([RESP, NO_SENSITIVE].map((userId) => ({ userId, worksiteId: WS_ID })))
})

let seq = 0
async function report(extra: Record<string, unknown> = {}) {
  const { reportPreventionIncident } = await import("@/lib/services/prevention-incidents")
  const { incident } = await reportPreventionIncident({
    access,
    input: {
      worksiteId: WS_ID, companyName: "Empresa Test", eventType: "work_accident",
      occurredAt: OCCURRED_AT, knownAt: KNOWN_AT, location: "Planta",
      initialNarrative: "Caída desde una plataforma de trabajo.",
      actualSeverity: "medical_treatment", potentialSeverity: "high", people: [],
      clientSubmissionId: `sub-handoff-${++seq}`, ...extra,
    },
  })
  return incident
}

const lastCall = () => mocks.createNotifications.mock.calls.at(-1) as unknown as [string[], { title: string; entityHref: string; dedupeKey: string; push?: string }]

describe("PV-1: el evento nuevo avisa a Prevención", () => {
  it("un evento común va al triage de la faena y la notificación, sin el actor", async () => {
    const incident = await report()
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    const rules = mocks.resolveWorksiteOwners.mock.calls.map((call) => call[0])
    expect(rules).toEqual(["incidents_triage", "incidents_notify"])
    expect(mocks.resolveWorksiteOwners.mock.calls[0]?.[2]).toMatchObject({ exclude: [ACTOR], mode: "local_first" })
    expect(lastCall()[0]).toEqual(["u-dueno", "u-actor"]) // el filtro del actor lo hace `resolveWorksiteOwners` (probado en notification-owners)
    expect(lastCall()[1].dedupeKey).toBe(`incident-reported:${incident.id}`)
    // AV-4 (D4): un evento común NO suena en el teléfono; sólo el grave o fatal.
    expect(lastCall()[1]).not.toHaveProperty("push")
  })

  it("un evento grave o fatal suma a los globales (D5)", async () => {
    await report({ actualSeverity: "serious", potentialSeverity: "critical", isFatalOrSerious: true, operationsSuspended: true, immediateMeasures: "Operación detenida y área aislada." })
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    expect(mocks.resolveWorksiteOwners.mock.calls[0]?.[2]).toMatchObject({ mode: "all" })
    expect(lastCall()[1].title).toMatch(/^Evento nuevo/)
    expect(lastCall()[1].push).toBe("incident_serious")
  })

  it("el triage avisa al responsable de la DIAT, con el enlace a esa etapa", async () => {
    const { triagePreventionIncident } = await import("@/lib/services/prevention-incidents")
    const incident = await report()
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    await triagePreventionIncident({
      access,
      input: {
        incidentId: incident.id, expectedVersion: incident.version,
        actualSeverity: "lost_time", potentialSeverity: "high", isFatalOrSerious: false,
        operationsSuspended: false, evacuated: false,
        immediateMeasures: "Atención en mutualidad y área señalizada.",
        reason: "Clasificación inicial.", notificationResponsibleUserId: RESP,
      },
    })
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(2))
    const [recipients, payload] = lastCall()
    expect(recipients).toEqual([RESP])
    expect(payload.title).toMatch(/Eres responsable de la DIAT/)
    expect(payload.entityHref).toBe(`/prevencion/incidentes/${incident.id}?etapa=diat`)
  })

  // F73: el selector ya no ofrece a quien no puede abrir datos reservados, y el servidor tampoco lo acepta.
  it("el triage rechaza como responsable de la DIAT a quien no puede abrir datos reservados, y no deja el evento a medias", async () => {
    const { triagePreventionIncident } = await import("@/lib/services/prevention-incidents")
    const incident = await report()
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    const input = (notificationResponsibleUserId: string | null) => ({
      incidentId: incident.id, expectedVersion: incident.version,
      actualSeverity: "lost_time", potentialSeverity: "high", isFatalOrSerious: false,
      operationsSuspended: false, evacuated: false,
      immediateMeasures: "Atención en mutualidad y área señalizada.",
      reason: "Clasificación inicial.", notificationResponsibleUserId,
    })
    await expect(triagePreventionIncident({ access, input: input(NO_SENSITIVE) }))
      .rejects.toThrow(/responsable de la DIAT\/DIEP no puede abrir datos reservados/)
    // Sin cambios: el evento sigue por clasificar y nadie recibió el aviso de responsable.
    const [row] = await inMemoryDb.select().from(schema.preventionIncidents)
    expect(row?.status).toBe("reported")
    expect(mocks.createNotifications).toHaveBeenCalledTimes(1)
    // Sin responsable (regularizar después) sí se puede, y quien sí puede abrirlos también.
    await expect(triagePreventionIncident({ access, input: input(null) })).resolves.toBeTruthy()
  })
})

describe("PV-2: cada entrega del RE-20 avisa a quien sigue", () => {
  it("completar el informe preliminar le avisa a quien toma las declaraciones, nominal si tiene responsable", async () => {
    const { savePreventionIncidentRe20Workspace } = await import("@/lib/services/prevention-incidents")
    const incident = await report()
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    mocks.resolveWorksiteOwners.mockClear()
    const completedAt = "2026-12-13T12:00:00.000Z"
    await savePreventionIncidentRe20Workspace({
      access,
      input: {
        incidentId: incident.id, expectedVersion: 0, mutationId: "handoff-save-0001",
        data: {
          methodology: "causal_tree",
          tasks: [
            { id: "preliminary_report", sheet: "INV.PRE.ACC", label: "Informe preliminar", status: "completed", completedAt },
            { id: "witness_statements", sheet: "DECLARACIÓN INDIVIDUAL", label: "Declaraciones iniciales", status: "pending", responsibleUserId: RESP },
          ],
        },
      },
    })
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(2))
    // Las declaraciones se hacen tras el velo de datos reservados (F90): el aviso exige `investigate` Y `view_sensitive`.
    expect(mocks.resolveWorksiteOwners).toHaveBeenCalledWith("incidents_investigate_sensitive", WS_ID, expect.objectContaining({ mode: "nominal", nominalUserIds: [RESP] }))
    const [, payload] = lastCall()
    expect(payload.entityHref).toBe(`/prevencion/incidentes/${incident.id}?etapa=declaraciones`)
    expect(payload.dedupeKey).toBe(`re20:${incident.id}:preliminary_report:${completedAt}`)

    // Guardar otra vez sin cambiar el estado de ninguna tarea no avisa de nuevo.
    await savePreventionIncidentRe20Workspace({
      access,
      input: {
        incidentId: incident.id, expectedVersion: 1, mutationId: "handoff-save-0002",
        data: {
          methodology: "causal_tree",
          tasks: [
            { id: "preliminary_report", sheet: "INV.PRE.ACC", label: "Informe preliminar", status: "completed", completedAt },
            { id: "witness_statements", sheet: "DECLARACIÓN INDIVIDUAL", label: "Declaraciones iniciales", status: "in_progress", responsibleUserId: RESP },
          ],
        },
      },
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(mocks.createNotifications).toHaveBeenCalledTimes(2)
  })
})

/*
 * F106: el rol `cphs` trae `incidents:investigate` de fábrica, pero su parte es la reunión post accidente y el seguimiento.
 * El aviso «Te toca» del preliminar y del informe definitivo no le llega (la cola de Mis pendientes tampoco le ofrece la fila):
 * se saca ANTES de elegir nivel, con la regla de `committeeOnlyUserSql` (la misma de la cola): rol cphs cuyo `investigate`
 * no le llega por otro rol ni por un permiso directo, y sin triage ni review_quality. `jefe_terreno` y `supervisor_terreno`
 * investigan con su propio rol: quien además es del comité sigue recibiéndolo.
 */
describe("F106: el preliminar y el informe definitivo no le avisan a quien es sólo del comité", () => {
  const COMITE = "u-comite"
  const COMITE_Y_TRIAGE = "u-comite-triage"
  const COMITE_Y_SUPERVISOR = "u-comite-supervisor"
  const COMITE_Y_JEFE = "u-comite-jefe"
  const EQUIPO = "u-equipo"

  async function seedCommittee() {
    await inMemoryDb.insert(schema.users).values([COMITE, COMITE_Y_TRIAGE, COMITE_Y_SUPERVISOR, COMITE_Y_JEFE, EQUIPO].map((id) => (
      { id, name: id, email: `${id}@example.test`, hashedPassword: "x" }
    )))
    await inMemoryDb.insert(schema.permissions).values([
      { id: "perm-investigate-f106", name: "prevention:incidents:investigate", module: "prevention" },
      { id: "perm-triage-f106", name: "prevention:incidents:triage", module: "prevention" },
    ])
    const roleNames = ["cphs", "supervisor_terreno", "jefe_terreno"]
    await inMemoryDb.insert(schema.roles).values(roleNames.map((name) => ({ id: `role-${name}-f106`, name, label: name }))).onConflictDoNothing()
    const roleId = new Map((await inMemoryDb.select({ id: schema.roles.id, name: schema.roles.name }).from(schema.roles)).map((row) => [row.name, row.id]))
    // Como en el manifiesto: el comité, la jefatura de terreno y la supervisión investigan con su rol.
    await inMemoryDb.insert(schema.rolePermissions).values(roleNames.map((name) => ({ roleId: roleId.get(name)!, permissionId: "perm-investigate-f106" })))
    await inMemoryDb.insert(schema.userRoles).values([
      { userId: COMITE, roleId: roleId.get("cphs")! },
      { userId: COMITE_Y_TRIAGE, roleId: roleId.get("cphs")! },
      { userId: COMITE_Y_SUPERVISOR, roleId: roleId.get("cphs")! },
      { userId: COMITE_Y_SUPERVISOR, roleId: roleId.get("supervisor_terreno")! },
      { userId: COMITE_Y_JEFE, roleId: roleId.get("cphs")! },
      { userId: COMITE_Y_JEFE, roleId: roleId.get("jefe_terreno")! },
      { userId: EQUIPO, roleId: roleId.get("supervisor_terreno")! },
    ])
    await inMemoryDb.insert(schema.userPermissions).values({ userId: COMITE_Y_TRIAGE, permissionId: "perm-triage-f106" })
  }

  /** Guarda el expediente con `notify` completada: la siguiente tarea es el informe preliminar. */
  async function handOffToPreliminary(extraTask: Record<string, unknown> = {}) {
    const { savePreventionIncidentRe20Workspace } = await import("@/lib/services/prevention-incidents")
    const incident = await report()
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    mocks.resolveWorksiteOwners.mockClear()
    await savePreventionIncidentRe20Workspace({
      access,
      input: {
        incidentId: incident.id, expectedVersion: 0, mutationId: `handoff-f106-${++seq}`,
        data: {
          methodology: "causal_tree",
          tasks: [
            { id: "notify", sheet: "INV.PRE.ACC", label: "Aviso", status: "completed", completedAt: "2026-12-13T12:00:00.000Z" },
            { id: "preliminary_report", sheet: "INV.PRE.ACC", label: "Informe preliminar", status: "pending", ...extraTask },
          ],
        },
      },
    })
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(2))
    return incident
  }

  it("saca al integrante sólo del comité antes de elegir nivel; quien además investiga por otro rol, clasifica o es del equipo no se toca", async () => {
    await seedCommittee()
    const incident = await handOffToPreliminary()
    expect(lastCall()[1].entityHref).toBe(`/prevencion/incidentes/${incident.id}?etapa=preliminar`)
    expect(mocks.resolveWorksiteOwners).toHaveBeenCalledWith("incidents_investigate", WS_ID, expect.objectContaining({ exclude: [ACTOR], excludeBeforeLevel: [COMITE] }))
  })

  it("sin nadie sólo del comité no agrega ninguna exclusión", async () => {
    await handOffToPreliminary()
    const options = mocks.resolveWorksiteOwners.mock.calls.find((call) => call[0] === "incidents_investigate")?.[2] as Record<string, unknown>
    expect(options).toBeDefined()
    expect(options.excludeBeforeLevel).toBeUndefined()
  })

  it("un responsable nombrado para el preliminar manda: no se le quita aunque sea del comité", async () => {
    await seedCommittee()
    await handOffToPreliminary({ responsibleUserId: COMITE })
    const options = mocks.resolveWorksiteOwners.mock.calls.find((call) => call[0] === "incidents_investigate")?.[2] as Record<string, unknown>
    expect(options).toMatchObject({ nominalUserIds: [COMITE], mode: "nominal" })
    expect(options.excludeBeforeLevel).toBeUndefined()
  })
})

describe("F90: la entrevista a la persona afectada también exige datos reservados", () => {
  it("terminar las declaraciones le avisa a quien entrevista con la regla de los dos permisos", async () => {
    const { savePreventionIncidentRe20Workspace } = await import("@/lib/services/prevention-incidents")
    const incident = await report()
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    mocks.resolveWorksiteOwners.mockClear()
    const completedAt = "2026-12-13T13:00:00.000Z"
    await savePreventionIncidentRe20Workspace({
      access,
      input: {
        incidentId: incident.id, expectedVersion: 0, mutationId: "handoff-interview-0001",
        data: {
          methodology: "causal_tree",
          tasks: [
            { id: "preliminary_report", sheet: "INV.PRE.ACC", label: "Informe preliminar", status: "completed", completedAt: "2026-12-13T12:00:00.000Z" },
            { id: "witness_statements", sheet: "DECLARACIÓN INDIVIDUAL", label: "Declaraciones iniciales", status: "completed", completedAt },
          ],
        },
      },
    })
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(2))
    expect(mocks.resolveWorksiteOwners).toHaveBeenCalledWith("incidents_investigate_sensitive", WS_ID, expect.objectContaining({ exclude: [ACTOR] }))
    expect(lastCall()[1].entityHref).toBe(`/prevencion/incidentes/${incident.id}?etapa=declaraciones`)
    expect(lastCall()[1].title).toMatch(/Entrevista a persona afectada/)
  })
})

describe("PV-1: el recordatorio de la DIAT suma un tramo a 12 h", () => {
  it("con 10 h de plazo avisa con su propia llave, y a 5 h con la de 6 h", async () => {
    const { runPreventionIncidentReminders } = await import("@/lib/services/prevention-incident-reminders")
    const incident = await report({ occurredAt: new Date(Date.now() - 15 * 3_600_000).toISOString(), knownAt: new Date(Date.now() - 14 * 3_600_000).toISOString() })
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    mocks.createNotifications.mockClear()
    const keys = async (now: Date) => {
      await runPreventionIncidentReminders(now)
      return mocks.createNotifications.mock.calls.map((call) => (call as unknown as [string[], { dedupeKey: string }])[1].dedupeKey)
    }
    expect(await keys(new Date())).toHaveLength(1)
    expect(mocks.createNotifications.mock.calls[0]).toBeDefined()
    expect((await keys(new Date())).every((key) => key.endsWith(":twelve-hours"))).toBe(true)
    mocks.createNotifications.mockClear()
    expect((await keys(new Date(Date.now() + 5 * 3_600_000))).every((key) => key.endsWith(":six-hours"))).toBe(true)
    expect(incident.id).toBeDefined()
  })
})

describe("PV-9a: la reunión extraordinaria por accidente grave avisa al comité", () => {
  const seriousInput = { actualSeverity: "serious", potentialSeverity: "critical", isFatalOrSerious: true, operationsSuspended: true, immediateMeasures: "Operación detenida y área aislada." }
  const withCommittee = () => inMemoryDb.insert(schema.preventionCommittees).values({
    id: "c-handoff", worksiteId: WS_ID, name: "CPHS Faena traspaso", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: ACTOR,
  })
  const meetingCalls = () => mocks.createNotifications.mock.calls
    .map((call) => call as unknown as [string[], { title: string; entityHref: string; dedupeKey: string }])
    .filter(([, payload]) => payload.dedupeKey.startsWith("committee-meeting-suggestion:"))

  it("un evento grave con comité activo avisa a quien convoca (cphs_manage) y no repite al reenviarse", async () => {
    await withCommittee()
    const incident = await report({ ...seriousInput, clientSubmissionId: "sub-meeting-1" })
    await vi.waitFor(() => expect(meetingCalls()).toHaveLength(1))
    expect(mocks.resolveWorksiteOwners).toHaveBeenCalledWith("cphs_manage", WS_ID, { exclude: [ACTOR] })
    const [recipients, payload] = meetingCalls()[0]!
    expect(recipients).toEqual(["u-dueno", "u-actor"])
    expect(payload.entityHref).toBe("/prevencion/cphs/c-handoff")
    expect(payload.title).toMatch(/^Reunión extraordinaria por decidir/)
    const [suggestion] = await inMemoryDb.select().from(schema.preventionCommitteeMeetingSuggestions)
    expect(suggestion?.sourceRef).toBe(`incident:${incident.id}`)
    expect(payload.dedupeKey).toBe(`committee-meeting-suggestion:${suggestion!.id}`)

    // Reenviar el mismo reporte (cola offline) no crea otra sugerencia ni otro aviso.
    await report({ ...seriousInput, clientSubmissionId: "sub-meeting-1" })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(meetingCalls()).toHaveLength(1)
  })

  it("el triage que clasifica el evento como grave también lo avisa", async () => {
    const { triagePreventionIncident } = await import("@/lib/services/prevention-incidents")
    await withCommittee()
    const incident = await report({ clientSubmissionId: "sub-meeting-2" })
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    expect(meetingCalls()).toHaveLength(0)
    await triagePreventionIncident({
      access,
      input: {
        incidentId: incident.id, expectedVersion: incident.version, actualSeverity: "serious", potentialSeverity: "critical",
        isFatalOrSerious: true, operationsSuspended: true, evacuated: false,
        immediateMeasures: "Operación detenida y área aislada.", reason: "Clasificación inicial.",
      },
    })
    await vi.waitFor(() => expect(meetingCalls()).toHaveLength(1))
    expect(meetingCalls()[0]![1].entityHref).toBe("/prevencion/cphs/c-handoff")
  })

  it("sin comité activo en la faena no hay a quién avisar", async () => {
    await report({ ...seriousInput, clientSubmissionId: "sub-meeting-3" })
    await vi.waitFor(() => expect(mocks.createNotifications).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(meetingCalls()).toHaveLength(0)
  })
})
