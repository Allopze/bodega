/**
 * Plan de emergencia, Tanda 3 (RIE-12, RIE-13, RIE-14) contra la migración 0419 real.
 *
 * - Aprobar con escenarios mínimos de Chome faltantes es un bloqueo blando: se
 *   aprueba sólo con la justificación escrita, que queda en la bitácora.
 * - La difusión del plan deja fecha, medio y respaldo subido a la plataforma.
 * - Un contacto admite rol tipificado y último intercambio del plan.
 * - Completar un simulacro registra participantes (dotación por id, externos
 *   por nombre), cantidad y si simuló una emergencia real.
 */
import { todayInChile } from "@/lib/utils"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { MINIMUM_EMERGENCY_SCENARIOS } from "@/lib/prevention/emergency"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const service = await import("@/lib/services/prevention-emergency")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const ALL: WorksiteScope = { mode: "all", ids: [] }
const MANAGER = {
  userId: "u-mgr",
  scope: ALL,
  permissions: ["prevention:emergency:manage", "prevention:emergency:view", "prevention:emergency:drill_execute"] as readonly string[],
}
const APPROVER = {
  userId: "u-apr",
  scope: ALL,
  permissions: ["prevention:emergency:approve", "prevention:emergency:view"] as readonly string[],
}

const PROCEDURE = "Activar la alarma, evacuar por la ruta señalizada y contar a las personas en el punto de reunión."

async function draftPlan() {
  const plan = await service.createEmergencyPlan({ worksiteId: WS, title: "Plan de la faena" }, MANAGER)
  await service.addEmergencyRole({ planId: plan.id, roleName: "Jefe de emergencia", assigneeWorkerId: WK_A }, MANAGER)
  return plan
}

async function addScenarios(planId: string, types: string[]) {
  for (const type of types) {
    await service.addEmergencyScenario({ planId, type, title: `Escenario ${type}`, responseProcedure: PROCEDURE }, MANAGER)
  }
}

// Aprobar un plan acredita el PDTP y deja eventos que referencian la faena: en vez
// de borrar faenas entre pruebas, cada prueba crea las suyas.
let seq = 0
let WS = ""
let WS_OTHER = ""
let WK_A = ""
let WK_B = ""
let WK_OTHER = ""

beforeEach(async () => {
  seq += 1
  WS = `ws-t3-${seq}`
  WS_OTHER = `ws-t3-otra-${seq}`
  WK_A = `wk-t3-a-${seq}`
  WK_B = `wk-t3-b-${seq}`
  WK_OTHER = `wk-t3-o-${seq}`
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.users).values([
    { id: "u-mgr", name: "Prevencionista de faena", email: "mgr@example.test", hashedPassword: "x" },
    { id: "u-apr", name: "Jefa de prevención", email: "apr@example.test", hashedPassword: "x" },
  ]).onConflictDoNothing()
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS, name: `Faena ${seq}`, code: `F${seq}`, isActive: true, createdAt: now, updatedAt: now },
    { id: WS_OTHER, name: `Otra ${seq}`, code: `O${seq}`, isActive: true, createdAt: now, updatedAt: now },
  ])
  await inMemoryDb.insert(schema.workers).values([
    { id: WK_A, firstName: "Ana", lastName: "Operaria", position: "Operadora", worksiteId: WS, isActive: true, createdAt: now },
    { id: WK_B, firstName: "Luis", lastName: "Jefe", position: "Jefe de terreno", worksiteId: WS, isActive: true, createdAt: now },
    { id: WK_OTHER, firstName: "Otra", lastName: "Faena", position: "Operadora", worksiteId: WS_OTHER, isActive: true, createdAt: now },
  ])
})

describe("aprobación con escenarios mínimos de Chome (RIE-12)", () => {
  it("sin los siete escenarios, aprobar exige la justificación escrita", async () => {
    const plan = await draftPlan()
    await addScenarios(plan.id, ["sismo", "incendio_estructural"])

    await expect(service.approveEmergencyPlan({ planId: plan.id, expectedVersion: plan.version }, APPROVER))
      .rejects.toThrow(/Faltan escenarios mínimos de Chome/)
    await expect(service.approveEmergencyPlan({
      planId: plan.id, expectedVersion: plan.version, missingScenariosJustification: "no aplica",
    }, APPROVER)).rejects.toThrow(/Faltan escenarios mínimos/)

    const approved = await service.approveEmergencyPlan({
      planId: plan.id,
      expectedVersion: plan.version,
      missingScenariosJustification: "La faena no tiene bosque cercano ni opera en ruta ni en faena de mandante.",
    }, APPROVER)
    expect(approved.status).toBe("approved")

    const detail = await service.getEmergencyPlanDetail(plan.id, APPROVER)
    expect(detail?.approverName).toBe("Jefa de prevención")
    expect(detail?.missingScenariosJustification).toBe("La faena no tiene bosque cercano ni opera en ruta ni en faena de mandante.")
    expect(detail?.minimumCoverage.filter((item) => item.covered).map((item) => item.code).sort()).toEqual(["incendio_estructural", "sismo"])
  })

  it("con los siete escenarios mínimos aprueba sin justificación", async () => {
    const plan = await draftPlan()
    await addScenarios(plan.id, MINIMUM_EMERGENCY_SCENARIOS.map((item) => item.code))
    const approved = await service.approveEmergencyPlan({ planId: plan.id, expectedVersion: plan.version }, APPROVER)
    expect(approved.status).toBe("approved")
    const detail = await service.getEmergencyPlanDetail(plan.id, APPROVER)
    expect(detail?.missingScenariosJustification).toBeNull()
    expect(detail?.minimumCoverage.every((item) => item.covered)).toBe(true)
  })

  it("el escenario guarda el VEP que escribe la persona cuando no hay riesgo de la MIPER vinculado", async () => {
    const plan = await draftPlan()
    const scenario = await service.addEmergencyScenario({
      planId: plan.id, type: "calor_extremo", title: "Calor extremo", responseProcedure: PROCEDURE, vep: 8,
    }, MANAGER)
    expect(scenario.vep).toBe(8)
    expect(scenario.riskEntryId).toBeNull()
    await expect(service.addEmergencyScenario({
      planId: plan.id, type: "sismo", title: "Sismo", responseProcedure: PROCEDURE, vep: 3,
    }, MANAGER)).rejects.toThrow()
  })

  it("un riesgo de la MIPER que no existe en la faena se rechaza", async () => {
    const plan = await draftPlan()
    await expect(service.addEmergencyScenario({
      planId: plan.id, type: "sismo", title: "Sismo", responseProcedure: PROCEDURE, riskEntryId: "no-existe",
    }, MANAGER)).rejects.toThrow(/no pertenece a la faena del plan/)
  })
})

describe("contactos con rol tipificado (RIE-13)", () => {
  it("guarda el rol, rotula el cargo y rechaza un intercambio futuro", async () => {
    const plan = await draftPlan()
    const contact = await service.addEmergencyContact({
      planId: plan.id, name: "Carla Mandante", org: "Mandante S.A.", roleCode: "mandante_coordinador", lastPlanExchangeOn: "2026-11-30", phone: "+56911112222",
    }, MANAGER)
    expect(contact.roleCode).toBe("mandante_coordinador")
    expect(contact.role).toBe("Mandante — coordinador de emergencias")
    expect(contact.lastPlanExchangeOn).toBe("2026-11-30")

    await expect(service.addEmergencyContact({
      planId: plan.id, name: "Otro", org: "Mandante S.A.", roleCode: "mandante_coordinador", lastPlanExchangeOn: "2999-01-01", phone: "123",
    }, MANAGER)).rejects.toThrow()
    await expect(service.addEmergencyContact({
      planId: plan.id, name: "Otro", org: "X", roleCode: "inventado", phone: "123",
    }, MANAGER)).rejects.toThrow()
  })
})

describe("difusión del plan (RIE-13)", () => {
  async function approvedPlan() {
    const plan = await draftPlan()
    await addScenarios(plan.id, MINIMUM_EMERGENCY_SCENARIOS.map((item) => item.code))
    return service.approveEmergencyPlan({ planId: plan.id, expectedVersion: plan.version }, APPROVER)
  }
  async function upload(pathValue: string, userId = "u-mgr") {
    await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
      path: pathValue, domain: "emergency", uploadedByUserId: userId, worksiteId: null,
      sha256: "b".repeat(64), sizeBytes: 100, mimeType: "application/pdf", createdAt: new Date().toISOString(),
    })
  }
  const TODAY = todayInChile()

  it("registra fecha, medio y respaldo, y liga el archivo a la faena", async () => {
    const plan = await approvedPlan()
    await upload("storage/emergency-evidence/asistencia.pdf")
    const updated = await service.recordEmergencyPlanDiffusion({
      planId: plan.id, diffusedOn: TODAY, medium: "charla", evidencePath: "storage/emergency-evidence/asistencia.pdf",
    }, MANAGER)
    expect(updated).toMatchObject({ diffusedOn: TODAY, diffusionMedium: "charla", diffusionEvidencePath: "storage/emergency-evidence/asistencia.pdf" })
    const [row] = await inMemoryDb.select().from(schema.preventionEvidenceUploads)
      .where(eq(schema.preventionEvidenceUploads.path, "storage/emergency-evidence/asistencia.pdf"))
    expect(row?.worksiteId).toBe(WS)
    // El archivo sólo se descarga como respaldo de un plan dentro del alcance.
    expect((await service.getPlanDiffusionEvidenceForDownload("storage/emergency-evidence/asistencia.pdf", MANAGER))?.id).toBe(plan.id)
    expect(await service.getPlanDiffusionEvidenceForDownload("storage/emergency-evidence/asistencia.pdf", { ...MANAGER, scope: { mode: "some", ids: [WS_OTHER] } })).toBeNull()
  })

  it("rechaza un plan en borrador, una fecha futura y un archivo que no se subió a la plataforma", async () => {
    const draft = await draftPlan()
    await upload("storage/emergency-evidence/a.pdf")
    await expect(service.recordEmergencyPlanDiffusion({
      planId: draft.id, diffusedOn: TODAY, medium: "correo", evidencePath: "storage/emergency-evidence/a.pdf",
    }, MANAGER)).rejects.toThrow(/Sólo un plan aprobado/)

    // La faena ya tiene su plan en borrador: se archiva para emitir otro y aprobarlo.
    await service.archiveEmergencyPlan({ planId: draft.id, expectedVersion: draft.version, reason: "Se emite el plan siguiente de la faena" }, APPROVER)
    const plan = await approvedPlan()
    await expect(service.recordEmergencyPlanDiffusion({
      planId: plan.id, diffusedOn: "2999-01-01", medium: "correo", evidencePath: "storage/emergency-evidence/a.pdf",
    }, MANAGER)).rejects.toThrow(/futuro/)
    await expect(service.recordEmergencyPlanDiffusion({
      planId: plan.id, diffusedOn: TODAY, medium: "correo", evidencePath: "storage/emergency-evidence/inventado.pdf",
    }, MANAGER)).rejects.toThrow(/subido a la plataforma/)
  })
})

describe("simulacro con participantes (RIE-14)", () => {
  async function scheduledDrill() {
    const plan = await draftPlan()
    await addScenarios(plan.id, MINIMUM_EMERGENCY_SCENARIOS.map((item) => item.code))
    await service.approveEmergencyPlan({ planId: plan.id, expectedVersion: plan.version }, APPROVER)
    const drill = await service.scheduleEmergencyDrill({
      planId: plan.id, scenarioType: "sismo", scheduledFor: new Date(Date.now() - 3_600_000).toISOString(),
    }, MANAGER)
    await inMemoryDb.insert(schema.preventionEmergencyDrillEvidence).values({
      id: `ev-${drill.id}`, drillId: drill.id, fileName: "acta.pdf", storagePath: `storage/prevention-drill-evidence/${drill.id}.pdf`,
      mimeType: "application/pdf", fileSizeBytes: 100, sha256: "c".repeat(64), state: "active", uploadedByUserId: "u-mgr",
    })
    return drill
  }
  const complete = (drill: { id: string; version: number }, extra: Record<string, unknown> = {}) => service.completeEmergencyDrill({
    drillId: drill.id, expectedVersion: drill.version, executedAt: new Date().toISOString(), outcome: "satisfactory", ...extra,
  }, MANAGER)

  it("guarda la nómina (dotación por id y externos por nombre), la cantidad y si simuló una emergencia real", async () => {
    const drill = await scheduledDrill()
    const done = await complete(drill, {
      participants: [{ workerId: WK_A }, { workerId: WK_B }, { workerId: null, name: "Bombero Pérez" }],
      participantsCount: 12,
      simulatesRealEmergency: true,
    })
    expect(done.participants).toEqual([
      { workerId: WK_A, name: "Operaria, Ana" },
      { workerId: WK_B, name: "Jefe, Luis" },
      { workerId: null, name: "Bombero Pérez" },
    ])
    expect(done.participantsCount).toBe(12)
    expect(done.simulatesRealEmergency).toBe(true)
  })

  it("la cantidad no baja de las personas nombradas", async () => {
    const drill = await scheduledDrill()
    const done = await complete(drill, { participants: [{ workerId: WK_A }, { workerId: WK_B }], participantsCount: 1 })
    expect(done.participantsCount).toBe(2)
    expect(done.simulatesRealEmergency).toBe(false)
  })

  it("sin nómina queda la cantidad declarada", async () => {
    const drill = await scheduledDrill()
    const done = await complete(drill, { participantsCount: 30 })
    expect(done.participants).toBeNull()
    expect(done.participantsCount).toBe(30)
  })

  it("rechaza una persona de otra faena y un externo sin nombre", async () => {
    const drill = await scheduledDrill()
    await expect(complete(drill, { participants: [{ workerId: WK_OTHER }] })).rejects.toThrow(/faena del simulacro/)
    await expect(complete(drill, { participants: [{ workerId: null, name: " " }] })).rejects.toThrow(/nombre/)
  })
})
