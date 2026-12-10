/**
 * Tanda 3, línea 3-B — permisos de trabajo:
 *
 * - CTL-15: «Cargar tipos de Chome» es idempotente por código y no pisa ajustes.
 * - CTL-14: el permiso nace con los controles mínimos del tipo (obligatorios),
 *   sus peligros de la MIPER vigente, el PTS vigente y el AST precargado; las
 *   categorías distintas de `otro` exigen al menos un peligro.
 * - Izaje: la habilitación se bloquea mientras el plan tenga brechas y pasa
 *   cuando no las tiene; el operador sin licencia vigente bloquea (CTL-17).
 *
 * El plan de izaje es de la línea 3-A: aquí se simulan sus brechas con un mock
 * parcial para probar SÓLO que el permiso las respeta, sin depender de cuántas
 * exigencias agregue 3-A al plan.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  sendBatchEmails: vi.fn().mockResolvedValue(undefined),
  getAppBaseUrl: () => "http://localhost",
}))

const lifting = vi.hoisted(() => ({ gaps: [] as string[] }))
vi.mock("@/lib/services/prevention-lifting", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/services/prevention-lifting")>()
  return {
    ...original,
    getLiftingPlanGaps: vi.fn(async () => lifting.gaps),
    assertLiftingPlanReady: vi.fn(async () => {
      if (lifting.gaps.length > 0) throw new original.LiftingPlanIncompleteError(lifting.gaps)
    }),
  }
})

const service = await import("@/lib/services/prevention-permits")

const WS = "ws-t3p"
const WS_OTRA = "ws-t3p-otra"
const SCOPE = { mode: "some", ids: [WS, WS_OTRA] } as WorksiteScope
const TODOS = [
  "prevention:permits:view", "prevention:permits:manage", "prevention:permits:request",
  "prevention:permits:verify", "prevention:permits:approve", "prevention:permits:activate",
  "prevention:permits:suspend", "prevention:permits:close",
]
const SOLICITANTE = { userId: "t3p-solicitante", scope: SCOPE, permissions: TODOS.filter((p) => p !== "prevention:permits:approve") }
const APROBADOR = { userId: "t3p-aprobador", scope: SCOPE, permissions: TODOS }

function ventana() {
  const inicio = new Date(Date.now() + 60 * 60 * 1000)
  return {
    plannedStartAt: inicio.toISOString(),
    plannedEndAt: new Date(inicio.getTime() + 4 * 60 * 60 * 1000).toISOString(),
  }
}

function nuevoPermiso(typeId: string, over: Record<string, unknown> = {}) {
  return service.createWorkPermit({
    permitTypeId: typeId, worksiteId: WS,
    taskDescription: "Trabajo crítico de prueba en la nave de mantención.",
    location: "Nave de mantención",
    supervisorUserId: APROBADOR.userId,
    ...ventana(), crew: [{ workerId: "wk-t3p", role: "executor" }], controls: [],
    ...over,
  }, SOLICITANTE)
}

async function seedEntry(id: string, matrixId: string, hazard: string, controls: string[], retired: string[] = []) {
  await testDb.insert(schema.preventionRiskEntries).values({
    id, matrixId, processId: "proc-t3p", taskId: "task-t3p", positionId: "pos-t3p",
    hazardCode: id, hazard, risk: "Lesión grave", riskFactor: "Trabajo crítico",
    expectedEventOrDamage: "Fractura", exposedPeopleDescription: "Mantención", exposedPeopleCount: 2,
    genderConsiderations: "Sin diferencias declaradas.", sensitiveWorkerConsiderations: "Sin trabajadores sensibles.",
    inherentDimensions: {}, inherentLevel: "high", residualDimensions: {}, residualLevel: "high",
    responsibleUserId: APROBADOR.userId, responsibleSnapshot: "Aprobador",
  })
  const rows = [...controls.map((description) => ({ description, status: "implemented" })), ...retired.map((description) => ({ description, status: "retired" }))]
  if (rows.length > 0) {
    await testDb.insert(schema.preventionRiskControls).values(rows.map((row, index) => ({
      id: `${id}-ctl-${index}`, riskEntryId: id, description: row.description, hierarchy: "engineering", status: row.status,
    })))
  }
}

async function seedMatrix(id: string, worksiteId: string, status: "published" | "draft", version: number) {
  await testDb.insert(schema.preventionRiskMatrices).values({
    id, worksiteId, matrixVersion: version, title: `MIPER ${id}`, status,
    methodologyId: "meth-t3p", methodologySnapshot: {}, isLegacy: true,
    revisionReason: "Versión de la matriz para la prueba de permisos.",
    participationSummary: "Participación documentada del comité paritario.",
    consultationEvidenceReference: "acta-consulta-t3p",
    effectiveFrom: "2026-09-01", reviewDueAt: "2027-09-01",
    createdByUserId: APROBADOR.userId,
    ...(status === "published"
      ? {
          reviewedByUserId: SOLICITANTE.userId, approvedByUserId: APROBADOR.userId,
          publishedByUserId: APROBADOR.userId, publishedAt: "2026-09-01T12:00:00.000Z",
          publishedHashSha256: "c".repeat(64),
        }
      : {}),
  })
}

async function seedPts(id: string, status: string, worksiteId: string | null) {
  const now = new Date().toISOString()
  await testDb.insert(schema.sstDocuments).values({
    id, categorySlug: "gestion_preventiva", typeId: "dt-t3p-pts", internalCode: id.toUpperCase(),
    title: `PTS ${id}`, status, worksiteId, uploadedBy: APROBADOR.userId, createdAt: now, updatedAt: now,
  })
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.worksites).values([
    { id: WS, name: "Faena T3P", code: "T3P", isActive: true },
    { id: WS_OTRA, name: "Faena Otra T3P", code: "T3P2", isActive: true },
  ])
  await testDb.insert(schema.workers).values([
    { id: "wk-t3p", rut: "17777777-7", firstName: "Ana", lastName: "Pérez", position: "Mecánica", worksiteId: WS },
    { id: "wk-t3p-op", rut: "18888888-8", firstName: "Luis", lastName: "Soto", position: "Operador", worksiteId: WS },
  ])
  await testDb.insert(schema.users).values([
    { id: SOLICITANTE.userId, name: "Solicitante", email: "sol@t3p.cl", hashedPassword: "x", isActive: true },
    { id: APROBADOR.userId, name: "Aprobador", email: "apr@t3p.cl", hashedPassword: "x", isActive: true },
  ])
  await testDb.insert(schema.permissions).values(TODOS.map((name) => ({ id: `perm-${name}`, name, module: "prevention" })))
  await testDb.insert(schema.roles).values([
    { id: "role-t3p-sup", name: "t3p_supervisor", label: "Supervisor de permisos", isGlobal: false },
    { id: "role-t3p-sol", name: "t3p_solicitante", label: "Solicitante de permisos", isGlobal: false },
  ])
  await testDb.insert(schema.rolePermissions).values([
    ...TODOS.map((name) => ({ roleId: "role-t3p-sup", permissionId: `perm-${name}` })),
    { roleId: "role-t3p-sol", permissionId: "perm-prevention:permits:request" },
  ])
  await testDb.insert(schema.userRoles).values([
    { userId: APROBADOR.userId, roleId: "role-t3p-sup" },
    { userId: SOLICITANTE.userId, roleId: "role-t3p-sol" },
  ])
  await testDb.insert(schema.worksiteUsers).values([
    { userId: APROBADOR.userId, worksiteId: WS },
    { userId: SOLICITANTE.userId, worksiteId: WS },
  ])

  await testDb.insert(schema.preventionRiskMethodologies).values({
    id: "meth-t3p", code: "ISP-T3P", name: "Matriz ISP", versionLabel: "v1", kind: "primary",
    authoritySource: "ISP", createdByUserId: APROBADOR.userId,
  })
  await testDb.insert(schema.preventionRiskProcesses).values({ id: "proc-t3p", worksiteId: WS, code: "P1", name: "Mantención" })
  await testDb.insert(schema.preventionRiskTasks).values({ id: "task-t3p", processId: "proc-t3p", code: "T1", name: "Trabajos críticos" })
  await testDb.insert(schema.preventionRiskPositions).values({ id: "pos-t3p", taskId: "task-t3p", code: "C1", name: "Mecánico" })
  await seedMatrix("mx-t3p-vigente", WS, "published", 1)
  await seedMatrix("mx-t3p-borrador", WS, "draft", 2)
  await seedMatrix("mx-t3p-otra", WS_OTRA, "published", 1)
  await seedEntry("re-t3p-caida", "mx-t3p-vigente", "Caída de altura", ["Arnés certificado", "Línea de vida"], ["Control retirado"])
  await seedEntry("re-t3p-electrico", "mx-t3p-vigente", "Contacto eléctrico", [])
  await seedEntry("re-t3p-borrador", "mx-t3p-borrador", "Peligro en borrador", ["X control"])
  await seedEntry("re-t3p-otra", "mx-t3p-otra", "Peligro de otra faena", ["Y control"])

  const now = new Date().toISOString()
  await testDb.insert(schema.sstDocumentCategories).values({
    slug: "gestion_preventiva", name: "Gestión preventiva", sortOrder: 1, createdAt: now, updatedAt: now,
  } as never).onConflictDoNothing()
  await testDb.insert(schema.sstDocumentTypes).values({
    id: "dt-t3p-pts", categorySlug: "gestion_preventiva", code: "PTS", name: "Procedimiento de trabajo seguro",
    createdAt: now, updatedAt: now,
  } as never).onConflictDoNothing()
  await seedPts("pts-t3p-vigente", "vigente", null)
  await seedPts("pts-t3p-faena", "vigente", WS)
  await seedPts("pts-t3p-borrador", "borrador", null)
  await seedPts("pts-t3p-otra", "vigente", WS_OTRA)
})

beforeEach(() => { lifting.gaps = [] })

describe("CTL-15 · cargar tipos de Chome", () => {
  it("carga los cinco, es idempotente y no pisa los ajustes de Prevención", async () => {
    const first = await service.seedChomePermitTypes(APROBADOR)
    expect(first.created).toEqual(["ALT", "CAL", "ECF", "LOTO", "IZA"])
    expect(first.existing).toEqual([])

    // Prevención afina un tipo; una segunda carga no lo toca.
    await testDb.update(schema.preventionPermitTypes)
      .set({ maxDurationHours: 6, minimumControls: ["Control propio de Prevención"] })
      .where(eq(schema.preventionPermitTypes.code, "ALT"))
    const second = await service.seedChomePermitTypes(APROBADOR)
    expect(second.created).toEqual([])
    expect(second.existing).toEqual(["ALT", "CAL", "ECF", "LOTO", "IZA"])

    const rows = await testDb.select().from(schema.preventionPermitTypes)
    expect(rows.filter((row) => ["ALT", "CAL", "ECF", "LOTO", "IZA"].includes(row.code))).toHaveLength(5)
    const alt = rows.find((row) => row.code === "ALT")!
    expect(alt.maxDurationHours).toBe(6)
    expect(alt.minimumControls).toEqual(["Control propio de Prevención"])
    expect(rows.find((row) => row.code === "IZA")!.category).toBe("izaje")
    expect(rows.find((row) => row.code === "ECF")!.requiresMeasurement).toBe(true)
  })

  it("exige permiso de administrar el catálogo", async () => {
    await expect(service.seedChomePermitTypes({ ...SOLICITANTE, permissions: TODOS.filter((p) => p !== "prevention:permits:manage") })).rejects.toThrow()
  })

  it("no crea un duplicado si ya hay un tipo activo de esa categoría con otro código", async () => {
    await testDb.delete(schema.preventionPermitTypes).where(eq(schema.preventionPermitTypes.code, "IZA"))
    await service.createPermitType({ code: "IZAJE-MANUAL", name: "Izaje propio", legalBasis: "DS 44, arts. 9-10", category: "izaje" }, APROBADOR)
    const result = await service.seedChomePermitTypes(APROBADOR)
    expect(result.created).toEqual([])
    expect(result.existing).toContain("IZA")
    const rows = await testDb.select().from(schema.preventionPermitTypes).where(eq(schema.preventionPermitTypes.category, "izaje"))
    expect(rows.map((row) => row.code)).toEqual(["IZAJE-MANUAL"])
    // La siembra deja auditoría de lo que crea: se restaura IZA y se mira.
    await testDb.delete(schema.preventionPermitTypes).where(eq(schema.preventionPermitTypes.code, "IZAJE-MANUAL"))
    const restored = await service.seedChomePermitTypes(APROBADOR)
    expect(restored.created).toEqual(["IZA"])
    const audits = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "prevention_permit_type"))
    expect(audits.some((row) => row.entityCode === "IZA" && row.action === "create")).toBe(true)
  })

  it("corrige la categoría y los controles de un tipo existente, con permiso y auditoría", async () => {
    const legacy = await service.createPermitType({ code: "LEGADO-T3P", name: "Tipo previo a la T3", legalBasis: "DS 44, arts. 9-10" }, APROBADOR)
    expect(legacy.category).toBe("otro")
    await expect(service.updatePermitTypeCategory({ permitTypeId: legacy.id, category: "caliente" }, { ...SOLICITANTE, permissions: TODOS.filter((p) => p !== "prevention:permits:manage") })).rejects.toThrow()
    const updated = await service.updatePermitTypeCategory({ permitTypeId: legacy.id, category: "caliente", minimumControls: ["Extintor al alcance"] }, APROBADOR)
    expect(updated).toMatchObject({ category: "caliente", minimumControls: ["Extintor al alcance"] })
    const audits = await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, legacy.id), eq(schema.auditLog.action, "update")))
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0]!.oldState!)).toMatchObject({ category: "otro" })
    await expect(service.updatePermitTypeCategory({ permitTypeId: "no-existe", category: "caliente" }, APROBADOR)).rejects.toThrow(/no existe/)
  })

  it("el alta manual de un tipo guarda su categoría y sus controles mínimos", async () => {
    const created = await service.createPermitType({
      code: "MAN-T3P", name: "Tipo manual", legalBasis: "DS 44, arts. 9-10",
      category: "caliente", minimumControls: ["Extintor al alcance"],
    }, APROBADOR)
    expect(created.category).toBe("caliente")
    expect(created.minimumControls).toEqual(["Extintor al alcance"])
    // El alta del catálogo deja auditoría (como la carga de tipos de Chome).
    const audits = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, created.id))
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ action: "create", entityType: "prevention_permit_type", entityCode: "MAN-T3P", userId: APROBADOR.userId })
    const sinCategoria = await service.createPermitType({ code: "OTRO-T3P", name: "Otro tipo", legalBasis: "DS 44, arts. 9-10" }, APROBADOR)
    expect(sinCategoria.category).toBe("otro")
  })
})

describe("CTL-14 · permiso amarrado a la MIPER y al PTS", () => {
  async function tipoAltura() {
    const [type] = await testDb.select().from(schema.preventionPermitTypes).where(eq(schema.preventionPermitTypes.code, "ALT"))
    return type!
  }

  it("copia los controles mínimos como obligatorios, vincula peligros y PTS y precarga el AST", async () => {
    const type = await tipoAltura()
    const permit = await nuevoPermiso(type.id, {
      riskEntryIds: ["re-t3p-caida", "re-t3p-electrico"],
      ptsDocumentId: "pts-t3p-vigente",
      controls: [{ description: "Control propio de Prevención", isMandatory: false }, { description: "Revisar el cableado", isMandatory: false }],
    })
    expect(permit.riskEntryId).toBe("re-t3p-caida")
    expect(permit.ptsDocumentId).toBe("pts-t3p-vigente")

    const links = await testDb.select().from(schema.preventionPermitRiskLinks).where(eq(schema.preventionPermitRiskLinks.permitId, permit.id))
    expect(links.map((row) => row.riskEntryId).sort()).toEqual(["re-t3p-caida", "re-t3p-electrico"])

    const controls = await testDb.select().from(schema.preventionPermitControls).where(eq(schema.preventionPermitControls.permitId, permit.id))
    // El tipo ALT quedó con un único control propio (lo ajustó el test anterior) y no se repite.
    expect(controls.map((row) => row.description).sort()).toEqual(["Control propio de Prevención", "Revisar el cableado"])
    expect(controls.find((row) => row.description === "Control propio de Prevención")!.isMandatory).toBe(true)
    expect(controls.find((row) => row.description === "Revisar el cableado")!.isMandatory).toBe(false)

    // AST: un paso por peligro CON controles (el eléctrico no tiene) y sin el control retirado.
    const steps = await testDb.select().from(schema.preventionJsaSteps).where(eq(schema.preventionJsaSteps.permitId, permit.id))
    expect(steps).toHaveLength(1)
    expect(steps[0]!.controls).toEqual(["Arnés certificado", "Línea de vida"])
    expect(steps[0]!.residualRisk).toBe("high")
  })

  it("con los controles de fábrica del tipo, todos nacen obligatorios", async () => {
    const type = await tipoAltura()
    const factory = ["Anclaje definido", "Arnés certificado revisado", "Plan de rescate", "Línea de vida instalada"]
    await testDb.update(schema.preventionPermitTypes).set({ minimumControls: factory }).where(eq(schema.preventionPermitTypes.id, type.id))
    const permit = await nuevoPermiso(type.id, { riskEntryIds: ["re-t3p-caida"] })
    const controls = await testDb.select().from(schema.preventionPermitControls).where(eq(schema.preventionPermitControls.permitId, permit.id))
    expect(controls).toHaveLength(4)
    expect(controls.every((row) => row.isMandatory)).toBe(true)
  })

  it("una categoría crítica exige al menos un peligro; «otro» no", async () => {
    const type = await tipoAltura()
    await expect(nuevoPermiso(type.id)).rejects.toThrow(/al menos un peligro/)
    const [otro] = await testDb.select().from(schema.preventionPermitTypes).where(eq(schema.preventionPermitTypes.code, "OTRO-T3P"))
    await expect(nuevoPermiso(otro!.id)).resolves.toMatchObject({ riskEntryId: null })
  })

  it("rechaza peligros de otra faena o de una matriz en borrador, y un PTS no vigente o de otra faena", async () => {
    const type = await tipoAltura()
    await expect(nuevoPermiso(type.id, { riskEntryIds: ["re-t3p-otra"] })).rejects.toThrow(/MIPER vigente/)
    await expect(nuevoPermiso(type.id, { riskEntryIds: ["re-t3p-caida", "re-t3p-borrador"] })).rejects.toThrow(/MIPER vigente/)
    await expect(nuevoPermiso(type.id, { riskEntryIds: ["re-t3p-caida"], ptsDocumentId: "pts-t3p-borrador" })).rejects.toThrow(/vigente/)
    await expect(nuevoPermiso(type.id, { riskEntryIds: ["re-t3p-caida"], ptsDocumentId: "pts-t3p-otra" })).rejects.toThrow(/vigente/)
    await expect(nuevoPermiso(type.id, { riskEntryIds: ["re-t3p-caida"], ptsDocumentId: "pts-t3p-faena" })).resolves.toBeTruthy()
  })

  it("lista los peligros vigentes de la faena con sus controles y los PTS vigentes", async () => {
    const options = await service.listPermitRiskOptions(WS, APROBADOR)
    expect(options.map((item) => item.id).sort()).toEqual(["re-t3p-caida", "re-t3p-electrico"])
    expect(options.find((item) => item.id === "re-t3p-caida")!.controls).toEqual(["Arnés certificado", "Línea de vida"])
    await expect(service.listPermitRiskOptions(WS, { ...APROBADOR, scope: { mode: "some", ids: [WS_OTRA] } as WorksiteScope })).rejects.toThrow()
    const pts = await service.listPermitPtsOptions(APROBADOR)
    expect(pts.map((item) => item.id).sort()).toEqual(["pts-t3p-faena", "pts-t3p-otra", "pts-t3p-vigente"])
  })
})

describe("Izaje · la habilitación respeta el plan", () => {
  async function permisoIzaje() {
    const type = await service.createPermitType({
      code: `IZA-T3P-${Math.random().toString(36).slice(2, 7)}`, name: "Izaje de prueba",
      requiresJsa: false, requiresCrewAcknowledgement: false, legalBasis: "DS 44, arts. 9-10", category: "izaje",
    }, APROBADOR)
    return nuevoPermiso(type.id, { riskEntryIds: ["re-t3p-caida"] })
  }
  async function aprobado() {
    const created = await permisoIzaje()
    const sent = await service.transitionWorkPermit({ permitId: created.id, expectedVersion: created.version, toStatus: "pending_approval", reason: "Se envía a aprobación del permiso." }, SOLICITANTE)
    return service.transitionWorkPermit({ permitId: sent.id, expectedVersion: sent.version, toStatus: "approved", reason: "Revisión documental conforme al estándar." }, APROBADOR)
  }
  const activar = (permit: { id: string; version: number }) =>
    service.transitionWorkPermit({ permitId: permit.id, expectedVersion: permit.version, toStatus: "active", reason: "Controles verificados en terreno antes de iniciar." }, APROBADOR)

  it("sin plan (con brechas) no se habilita y el motivo nombra el plan", async () => {
    const permit = await aprobado()
    lifting.gaps = ["falta el plan de izaje"]
    const readiness = await service.evaluatePermitReadiness(permit.id, APROBADOR)
    expect(readiness.allowed).toBe(false)
    expect(readiness.blockers.map((item) => item.kind)).toContain("lifting_plan_incomplete")
    await expect(activar(permit)).rejects.toThrow(/Plan de izaje: falta el plan de izaje/)
  })

  it("con el plan sin brechas se habilita", async () => {
    const permit = await aprobado()
    lifting.gaps = []
    const readiness = await service.evaluatePermitReadiness(permit.id, APROBADOR)
    expect(readiness.blockers.map((item) => item.kind)).not.toContain("lifting_plan_incomplete")
    await expect(activar(permit)).resolves.toMatchObject({ status: "active" })
  })

  it("el operador del plan sin licencia vigente bloquea; con licencia vigente deja de bloquear", async () => {
    const permit = await permisoIzaje()
    await testDb.insert(schema.preventionLiftingPlans).values({
      id: `lp-${permit.id}`, permitId: permit.id, craneDescription: "Grúa móvil 25 t", loadWeightKg: 1000, riggingWeightKg: 50,
      radiusM: 8, configuration: "Pluma extendida", chartCapacityKg: 4000, operatorWorkerId: "wk-t3p-op", createdByUserId: APROBADOR.userId,
    })
    const sin = await service.evaluatePermitReadiness(permit.id, APROBADOR)
    expect(sin.blockers.some((item) => item.kind === "lifting_operator_license" && /Soto, Luis/.test(item.detail))).toBe(true)

    await testDb.insert(schema.workerDriverLicenses).values({ workerId: "wk-t3p-op", classes: ["D"], expiresAt: "2099-01-01" })
    const con = await service.evaluatePermitReadiness(permit.id, APROBADOR)
    expect(con.blockers.some((item) => item.kind === "lifting_operator_license")).toBe(false)

    await testDb.update(schema.workerDriverLicenses).set({ expiresAt: "2020-01-01" }).where(eq(schema.workerDriverLicenses.workerId, "wk-t3p-op"))
    const vencida = await service.evaluatePermitReadiness(permit.id, APROBADOR)
    expect(vencida.blockers.some((item) => item.kind === "lifting_operator_license")).toBe(true)
  })

  it("un permiso que no es de izaje no consulta el plan", async () => {
    const [otro] = await testDb.select().from(schema.preventionPermitTypes).where(eq(schema.preventionPermitTypes.code, "OTRO-T3P"))
    const permit = await nuevoPermiso(otro!.id)
    lifting.gaps = ["falta el plan de izaje"]
    const readiness = await service.evaluatePermitReadiness(permit.id, APROBADOR)
    expect(readiness.blockers.map((item) => item.kind)).not.toContain("lifting_plan_incomplete")
  })
})

describe("CTL-16/17 · datos del impreso y competencia", () => {
  it("el impreso trae peligros, PTS, cuadrilla con su competencia y la empresa", async () => {
    const [type] = await testDb.select().from(schema.preventionPermitTypes).where(eq(schema.preventionPermitTypes.code, "ALT"))
    const permit = await nuevoPermiso(type!.id, { riskEntryIds: ["re-t3p-caida"], ptsDocumentId: "pts-t3p-vigente" })
    const data = await service.getPermitPrintData(permit.id, APROBADOR)
    expect(data).not.toBeNull()
    expect(data!.links.risks.map((risk) => risk.hazard)).toEqual(["Caída de altura"])
    expect(data!.links.pts?.id).toBe("pts-t3p-vigente")
    expect(data!.crew).toHaveLength(1)
    // Sin `prevention:training:view` el curso no se afirma.
    expect(data!.competence.rows[0]!.art16.tone).toBe("unknown")
    expect(data!.company.name).toBeTruthy()
  })

  it("fuera del alcance de faena no hay impreso", async () => {
    const [type] = await testDb.select().from(schema.preventionPermitTypes).where(eq(schema.preventionPermitTypes.code, "OTRO-T3P"))
    const permit = await nuevoPermiso(type!.id)
    const outsider = { ...APROBADOR, scope: { mode: "some", ids: [WS_OTRA] } as WorksiteScope }
    await expect(service.getPermitPrintData(permit.id, outsider)).resolves.toBeNull()
  })
})
