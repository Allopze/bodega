/**
 * Tanda 3 · línea 3-D: calor (art. 98 bis DS 594), solicitudes al organismo
 * administrador, traslado de puesto (art. 69 DS 44) y DIEP del incidente.
 * Con Postgres real (PGlite).
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const heat = await import("@/lib/services/prevention-heat")
const oh = await import("@/lib/services/prevention-occupational-health")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const WS = "ws-heat-a"
const WS_OTHER = "ws-heat-b"
const ALL: WorksiteScope = { mode: "all", ids: [] }
const ONLY_A: WorksiteScope = { mode: "some", ids: [WS] }
const MANAGER = { userId: "u-heat", scope: ALL, permissions: ["prevention:heat:manage", "prevention:hygiene:view", "prevention:hygiene:assess"] }
const VIEWER = { userId: "u-heat", scope: ALL, permissions: ["prevention:hygiene:view"] }
const OUTSIDER = { userId: "u-heat", scope: { mode: "some", ids: [WS_OTHER] } as WorksiteScope, permissions: MANAGER.permissions }
const HEALTH = { userId: "u-heat", scope: ONLY_A, permissions: ["prevention:hygiene:view", "prevention:hygiene:assess", "prevention:incidents:investigate"] }

const OBLIGATIONS = {
  a: { done: true, evidencePath: null, note: "Se consulta cada mañana en la web de la DMC." },
  b: { done: false, evidencePath: null, note: null },
  c: { done: false, evidencePath: null, note: null },
  d: { done: false, evidencePath: null, note: null },
}

beforeAll(async () => {
  await testDb.insert(schema.users).values({ id: "u-heat", name: "Prevencionista", email: "heat@p.cl", hashedPassword: "x", isActive: true })
  await testDb.insert(schema.worksites).values([
    { id: WS, name: "Faena calor A", code: "HEATA", isActive: true },
    { id: WS_OTHER, name: "Faena calor B", code: "HEATB", isActive: true },
  ])
  await testDb.insert(schema.workerPositions).values([
    { id: "wp-heat-op", code: "HEAT-OP", name: "Operador de faena", normalizedKey: "operador de faena" },
    { id: "wp-heat-adm", code: "HEAT-ADM", name: "Administrativo de faena", normalizedKey: "administrativo de faena" },
  ])
  await testDb.insert(schema.workers).values([
    { id: "wk-heat-1", rut: "10000001-1", firstName: "Ana", lastName: "Sol", positionId: "wp-heat-op", worksiteId: WS },
    { id: "wk-heat-2", rut: "10000002-2", firstName: "Beto", lastName: "Luna", positionId: "wp-heat-op", worksiteId: WS_OTHER },
  ])
  const at = "2026-06-01T12:00:00.000Z"
  await testDb.insert(schema.preventionIncidents).values({
    id: "inc-heat-ep", code: "EV-HEAT-EP", clientSubmissionId: "sub-heat-ep", worksiteId: WS, companyName: "Chome",
    eventType: "suspected_occupational_disease", occurredAt: at, knownAt: at, location: "Taller",
    initialNarrative: "Sospecha de hipoacusia", reportedByUserId: "u-heat", createdAt: at, updatedAt: at,
  })
  await testDb.insert(schema.preventionIncidents).values({
    id: "inc-heat-acc", code: "EV-HEAT-ACC", clientSubmissionId: "sub-heat-acc", worksiteId: WS, companyName: "Chome",
    eventType: "work_accident", occurredAt: at, knownAt: at, location: "Taller",
    initialNarrative: "Caída", reportedByUserId: "u-heat", createdAt: at, updatedAt: at,
  })
  await testDb.insert(schema.preventionIncidentPeople).values({
    id: "ipp-heat-1", incidentId: "inc-heat-ep", workerId: "wk-heat-1", displayLabel: "Ana Sol", employerName: "Chome", relationshipType: "employee", createdAt: at, updatedAt: at,
  } as never)
}, 90_000)

describe("plan de calor (art. 98 bis DS 594)", () => {
  it("guarda el plan en borrador, lo actualiza sin duplicarlo y siembra el agente Calor (TGBH) una sola vez", async () => {
    const first = await heat.saveHeatPlan({ worksiteId: WS, season: 2026, obligations: OBLIGATIONS, measures: "Pausas cada 45 min", status: "borrador" }, MANAGER)
    expect(first.status).toBe("borrador")
    expect(first.approvedByUserId).toBeNull()

    const second = await heat.saveHeatPlan({ worksiteId: WS, season: 2026, obligations: OBLIGATIONS, measures: "Pausas y sombra", status: "borrador" }, MANAGER)
    expect(second.id).toBe(first.id)
    const plans = await testDb.select().from(schema.preventionHeatPlans).where(eq(schema.preventionHeatPlans.worksiteId, WS))
    expect(plans).toHaveLength(1)

    const agents = await testDb.select().from(schema.preventionExposureAgents).where(eq(schema.preventionExposureAgents.code, "CALOR-TGBH"))
    expect(agents).toHaveLength(1)
    expect(agents[0]).toMatchObject({ name: "Calor (TGBH)", permissibleLimit: null })
  })

  it("«vigente» deja aprobador y fecha, y exige respaldo en cada letra cumplida", async () => {
    await expect(heat.saveHeatPlan({
      worksiteId: WS, season: 2026, status: "vigente",
      obligations: { ...OBLIGATIONS, b: { done: true, evidencePath: null, note: null } },
    }, MANAGER)).rejects.toThrow(/respalda con evidencia o nota/)

    const published = await heat.saveHeatPlan({ worksiteId: WS, season: 2026, obligations: OBLIGATIONS, measures: "Plan", status: "vigente" }, MANAGER)
    expect(published.status).toBe("vigente")
    expect(published.approvedByUserId).toBe("u-heat")
    expect(published.approvedAt).not.toBeNull()
  })

  it("rechaza una ruta de evidencia ajena al dominio y a quien no gestiona o no tiene la faena", async () => {
    await expect(heat.saveHeatPlan({
      worksiteId: WS, season: 2027, status: "borrador",
      obligations: { ...OBLIGATIONS, a: { done: true, evidencePath: "storage/otra-cosa/x.pdf", note: null } },
    }, MANAGER)).rejects.toThrow(/evidencia/)
    await expect(heat.saveHeatPlan({ worksiteId: WS, season: 2027, obligations: OBLIGATIONS, status: "borrador" }, VIEWER)).rejects.toThrow(/fuera de alcance/)
    await expect(heat.saveHeatPlan({ worksiteId: WS, season: 2027, obligations: OBLIGATIONS, status: "borrador" }, OUTSIDER)).rejects.toThrow(/fuera de alcance/)
  })
})

describe("registro diario de la alerta", () => {
  it("guarda uno por faena y día, y exige medidas con alerta", async () => {
    const ok = await heat.recordHeatAlert({ worksiteId: WS, alertDate: "2026-12-01", source: "dmc", level: "sin_alerta" }, MANAGER)
    expect(ok.level).toBe("sin_alerta")
    await expect(heat.recordHeatAlert({ worksiteId: WS, alertDate: "2026-12-01", source: "senapred", level: "sin_alerta" }, MANAGER))
      .rejects.toThrow(/Ya hay un registro/)
    await expect(heat.recordHeatAlert({ worksiteId: WS, alertDate: "2026-12-02", source: "dmc", level: "alerta" }, MANAGER))
      .rejects.toThrow(/medidas/)
    const alerta = await heat.recordHeatAlert({ worksiteId: WS, alertDate: "2026-12-02", source: "dmc", level: "alerta", maxTemperatureC: 36, measures: "Pausas y agua cada 30 min" }, MANAGER)
    expect(alerta.measures).toBe("Pausas y agua cada 30 min")
  })

  it("el nivel debe corresponder a la fuente y la fecha no puede ser futura", async () => {
    await expect(heat.recordHeatAlert({ worksiteId: WS, alertDate: "2026-12-03", source: "dmc", level: "roja", measures: "Suspender tareas" }, MANAGER))
      .rejects.toThrow(/nivel no corresponde/)
    await expect(heat.recordHeatAlert({ worksiteId: WS, alertDate: "2099-01-01", source: "dmc", level: "sin_alerta" }, MANAGER))
      .rejects.toThrow(/todavía no llega/)
  })

  it("el resumen marca la falta de hoy sólo con plan abierto y en temporada", async () => {
    const inSeason = await heat.getHeatOverview(MANAGER, "2026-12-05")
    const row = inSeason.rows.find((item) => item.worksiteId === WS)!
    expect(inSeason.season).toBe(2026)
    expect(row.plan?.status).toBe("vigente")
    expect(row.alertMissingToday).toBe(true)
    expect(inSeason.rows.find((item) => item.worksiteId === WS_OTHER)!.alertMissingToday).toBe(false)

    const withToday = await heat.getHeatOverview(MANAGER, "2026-12-01")
    expect(withToday.rows.find((item) => item.worksiteId === WS)!.alertMissingToday).toBe(false)

    const offSeason = await heat.getHeatOverview(MANAGER, "2026-07-10")
    expect(offSeason.rows.find((item) => item.worksiteId === WS)!.alertMissingToday).toBe(false)
  })
})

describe("DIEP del incidente", () => {
  it("guarda una fila por incidente y la actualiza", async () => {
    const saved = await oh.saveIncidentDiep({
      incidentId: "inc-heat-ep", causalAgent: "Ruido continuo", workerPositionId: "wp-heat-op",
      symptomsStartedOn: "2026-05-10", exposureYears: 8.5,
    }, HEALTH)
    expect(saved).toMatchObject({ causalAgent: "Ruido continuo", positionSnapshot: "Operador de faena", exposureYears: 8.5 })

    await oh.saveIncidentDiep({ incidentId: "inc-heat-ep", causalAgent: "Ruido e impacto" }, HEALTH)
    const rows = await testDb.select().from(schema.preventionIncidentDiep).where(eq(schema.preventionIncidentDiep.incidentId, "inc-heat-ep"))
    expect(rows).toHaveLength(1)
    expect(rows[0]!.causalAgent).toBe("Ruido e impacto")
  })

  it("sólo aplica a una presunta enfermedad profesional y dentro del alcance", async () => {
    await expect(oh.saveIncidentDiep({ incidentId: "inc-heat-acc", causalAgent: "Caída" }, HEALTH)).rejects.toThrow(/presunta enfermedad profesional/)
    await expect(oh.saveIncidentDiep({ incidentId: "inc-heat-ep", causalAgent: "Ruido" }, { ...HEALTH, scope: { mode: "some", ids: [WS_OTHER] } })).rejects.toThrow(/fuera de alcance/)
    await expect(oh.saveIncidentDiep({ incidentId: "inc-heat-ep", causalAgent: "Ruido" }, VIEWER)).rejects.toThrow(/fuera de alcance/)
  })

  it("el paquete devuelve los trabajadores vinculados y las solicitudes del incidente", async () => {
    const bundle = await oh.getIncidentDiepBundle("inc-heat-ep", HEALTH)
    expect(bundle?.workerIds).toEqual(["wk-heat-1"])
    expect(bundle?.canEdit).toBe(true)
    expect(await oh.getIncidentDiepBundle("inc-heat-acc", HEALTH)).toBeNull()
  })
})

describe("solicitudes al organismo administrador", () => {
  it("se crea desde el incidente, avanza con la respuesta y no retrocede", async () => {
    const created = await oh.createAdminOrgRequest({
      kind: "calificacion_enfermedad", incidentId: "inc-heat-ep", workerId: "wk-heat-1", requestedOn: "2026-06-02", folio: "F-123",
    }, HEALTH)
    expect(created.status).toBe("enviada")

    await expect(oh.respondAdminOrgRequest({ requestId: created.id, status: "respondida" }, HEALTH)).rejects.toThrow(/fecha/)
    await expect(oh.respondAdminOrgRequest({ requestId: created.id, status: "respondida", respondedOn: "2026-06-10" }, HEALTH)).rejects.toThrow(/respondió/)

    const answered = await oh.respondAdminOrgRequest({
      requestId: created.id, status: "respondida", respondedOn: "2026-06-10", response: "Prescribe reubicación y control audiométrico.",
    }, HEALTH)
    expect(answered).toMatchObject({ status: "respondida", respondedOn: "2026-06-10" })

    await expect(oh.respondAdminOrgRequest({ requestId: created.id, status: "en_curso" }, HEALTH)).rejects.toThrow(/retrocede|cerrada/)
    const listed = await oh.listAdminOrgRequests(HEALTH, { incidentId: "inc-heat-ep" })
    expect(listed).toHaveLength(1)
    expect(listed[0]!.worksiteId).toBe(WS)
  })

  it("pide una persona o un grupo, la misma faena y alcance", async () => {
    await expect(oh.createAdminOrgRequest({ kind: "otro", requestedOn: "2026-06-02" }, HEALTH)).rejects.toThrow(/persona o el grupo/)
    await expect(oh.createAdminOrgRequest({ kind: "otro", workerId: "wk-heat-1", incidentId: "inc-heat-ep", exposureGroupId: null, requestedOn: "2026-06-02" }, VIEWER)).rejects.toThrow(/fuera de alcance/)
    await expect(oh.createAdminOrgRequest({ kind: "evaluacion_puesto", workerId: "wk-heat-2", requestedOn: "2026-06-02" }, HEALTH)).rejects.toThrow(/fuera de alcance/)
    await expect(oh.createAdminOrgRequest({ kind: "evaluacion_puesto", workerId: "wk-heat-1", incidentId: "inc-heat-ep", requestedOn: "2099-01-01" }, HEALTH)).rejects.toThrow(/futura/)
  })
})

describe("traslado de puesto (art. 69 DS 44)", () => {
  it("deja constancia con el puesto de origen y destino, sin cambiar la ficha, y un traslado por persona y día", async () => {
    const transfer = await oh.recordPositionTransfer({
      workerId: "wk-heat-1", toPositionId: "wp-heat-adm", transferredOn: "2026-06-15", reason: "Reubicación por prescripción del organismo administrador.",
      incidentId: "inc-heat-ep",
    }, HEALTH)
    expect(transfer).toMatchObject({ fromPositionLabel: "Operador de faena", toPositionLabel: "Administrativo de faena" })

    const [worker] = await testDb.select().from(schema.workers).where(eq(schema.workers.id, "wk-heat-1"))
    expect(worker!.positionId).toBe("wp-heat-op")

    await expect(oh.recordPositionTransfer({
      workerId: "wk-heat-1", toPositionId: "wp-heat-adm", transferredOn: "2026-06-15", reason: "Otro registro el mismo día de traslado.",
    }, HEALTH)).rejects.toThrow(/Ya hay un traslado/)
    await expect(oh.recordPositionTransfer({
      workerId: "wk-heat-1", toPositionId: "wp-heat-op", transferredOn: "2026-06-16", reason: "Vuelve al puesto original para la prueba.",
    }, HEALTH)).rejects.toThrow(/ya está en ese puesto/)
    await expect(oh.recordPositionTransfer({
      workerId: "wk-heat-1", toPositionId: "wp-heat-adm", transferredOn: "2026-06-16", reason: "corto",
    }, HEALTH)).rejects.toThrow()
    await expect(oh.recordPositionTransfer({
      workerId: "wk-heat-2", toPositionId: "wp-heat-adm", transferredOn: "2026-06-16", reason: "Persona de otra faena fuera del alcance.",
    }, HEALTH)).rejects.toThrow(/fuera de alcance/)

    const listed = await oh.listPositionTransfers(HEALTH, { workerIds: ["wk-heat-1"] })
    expect(listed).toHaveLength(1)
    expect(listed[0]!.workerName).toBe("Sol, Ana")
  })
})
