/**
 * Cobertura de la MIPER respecto de su faena y mapeo de puestos a cargos (RIE-01, RIE-02, RIE-09).
 *
 * - Faena A: MIPER 2026 en borrador con un «Soldador» (coincide por nombre con el cargo de la nómina),
 *   un «Conductor» ergonómico (sin cargo equivalente) y 4 personas activas con cargo.
 * - Faena B: otra MIPER, otro alcance.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
vi.mock("@/db", () => ({ get db() { return g.__db } }))

const { createMiper } = await import("@/lib/services/miper/matrices")
const { saveMiperEntry } = await import("@/lib/services/miper/entries")
const { getMiperCoverageData } = await import("@/lib/services/miper/coverage")
const { getMiperPositions, mapRiskPosition } = await import("@/lib/services/miper/positions")

const all = { mode: "all" as const, ids: [] as [] }
const prevencion = { userId: "u-prev", scope: all, permissions: ["prevention:risk:view", "prevention:risk:edit", "prevention:incidents:view"] }
const soloLectura = { userId: "u-prev", scope: all, permissions: ["prevention:risk:view"] }
const soloFaenaB = { userId: "u-prev", scope: { mode: "some" as const, ids: ["ws-b"] }, permissions: ["prevention:risk:view", "prevention:risk:edit"] }

let matrixA = ""
let matrixB = ""
const positionId = async (worksiteId: string, name: string) =>
  (await testDb.select({ id: schema.preventionRiskPositions.id }).from(schema.preventionRiskPositions)
    .where(and(eq(schema.preventionRiskPositions.worksiteId, worksiteId), eq(schema.preventionRiskPositions.name, name))).limit(1))[0]!.id

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.worksites).values([
    { id: "ws-a", name: "Faena A", code: "A" },
    { id: "ws-b", name: "Faena B", code: "B" },
  ])
  await testDb.insert(schema.users).values({ id: "u-prev", name: "Prevencionista", email: "prev@p.cl", hashedPassword: "x", isActive: true })
  await testDb.insert(schema.workerPositions).values([
    { id: "wp-grua", code: "OP-GRUA", name: "Operador de grúa", normalizedKey: "operador de grua" },
    { id: "wp-sold", code: "SOLD", name: "Soldador", normalizedKey: "soldador" },
    { id: "wp-adm", code: "ADM", name: "Administrativo", normalizedKey: "administrativo" },
    { id: "wp-off", code: "OFF", name: "Cargo desactivado", normalizedKey: "cargo desactivado", isActive: false },
  ])
  await testDb.insert(schema.workers).values([
    { id: "w1", firstName: "Uno", lastName: "A", worksiteId: "ws-a", positionId: "wp-grua" },
    { id: "w2", firstName: "Dos", lastName: "A", worksiteId: "ws-a", positionId: "wp-grua" },
    { id: "w3", firstName: "Tres", lastName: "A", worksiteId: "ws-a", positionId: "wp-sold" },
    { id: "w4", firstName: "Cuatro", lastName: "A", worksiteId: "ws-a", positionId: "wp-adm" },
    { id: "w5", firstName: "Cinco", lastName: "A", worksiteId: "ws-a", positionId: "wp-adm", isActive: false },
    { id: "w6", firstName: "Seis", lastName: "B", worksiteId: "ws-b", positionId: "wp-grua" },
  ])
  matrixA = (await createMiper({ worksiteId: "ws-a", period: 2026, revisionReason: "Cobertura de la faena A." }, prevencion)).id
  matrixB = (await createMiper({ worksiteId: "ws-b", period: 2026, revisionReason: "Cobertura de la faena B." }, prevencion)).id
  await saveMiperEntry({ matrixId: matrixA, values: { activity: "Taller", task: "Soldadura y corte", position: "Soldador", hazard: "Quemaduras", riskFactorId: "riskfactor-fisico" } }, prevencion)
  await saveMiperEntry({ matrixId: matrixA, values: { activity: "Conducción", task: "Ruta", position: "Conductor", hazard: "Posturas", riskFactorId: "riskfactor-ergonomico" } }, prevencion)
  await saveMiperEntry({ matrixId: matrixB, values: { activity: "Taller", task: "Soldadura", position: "Soldador", hazard: "Quemaduras" } }, prevencion)

  const inv = (incidentId: string) => ({ id: `inv-${incidentId}`, incidentId, methodology: "arbol", startedByUserId: "u-prev", startedAt: "2026-03-03T12:00:00.000Z", updatedAt: "2026-03-03T12:00:00.000Z" })
  const incident = (id: string, worksiteId: string, occurredAt: string) => ({
    id, code: `EV-${id}`, clientSubmissionId: `sub-${id}`, worksiteId, companyName: "Chome", eventType: "work_accident", occurredAt, knownAt: occurredAt,
    location: "Taller", initialNarrative: "Evento de prueba", reportedByUserId: "u-prev", createdAt: occurredAt, updatedAt: occurredAt,
  })
  await testDb.insert(schema.preventionIncidents).values([
    incident("a-2026", "ws-a", "2026-03-02T12:00:00.000Z"), incident("a-2025", "ws-a", "2025-06-02T12:00:00.000Z"),
    incident("a-hecho", "ws-a", "2026-04-02T12:00:00.000Z"), incident("a-sin-pedir", "ws-a", "2026-05-02T12:00:00.000Z"), incident("b-2026", "ws-b", "2026-03-02T12:00:00.000Z"),
  ])
  await testDb.insert(schema.preventionIncidentInvestigations).values([
    { ...inv("a-2026"), miperUpdateRequired: true }, { ...inv("a-2025"), miperUpdateRequired: true },
    { ...inv("a-hecho"), miperUpdateRequired: true, miperUpdatedAt: "2026-04-20T12:00:00.000Z" }, { ...inv("a-sin-pedir"), miperUpdateRequired: false },
    { ...inv("b-2026"), miperUpdateRequired: true },
  ])
}, 60_000)

describe("cobertura de la MIPER (getMiperCoverageData)", () => {
  it("(a) el cargo con personas activas sin puesto aparece; el que coincide por nombre cuenta como cubierto", async () => {
    const { coverage, positions } = await getMiperCoverageData(matrixA, prevencion)
    const row = coverage.rows.find((item) => item.key === "positions")!
    // Operador de grúa (2) y Administrativo (1 activa; la inactiva no cuenta). El Soldador coincide por nombre.
    expect(row.items.map((item) => item.label)).toEqual(["Administrativo", "Operador de grúa"].sort((a, b) => a.localeCompare(b, "es")))
    expect(row.items.find((item) => item.label === "Operador de grúa")).toMatchObject({ detail: "2 personas activas", action: { kind: "new-task", templateCode: "CHB-GRUA" } })
    expect(positions.positions.find((item) => item.name === "Soldador")).toMatchObject({ workerPositionId: "wp-sold", mappedBy: "nombre", headcount: 1, riskCount: 1 })
    expect(positions.positions.find((item) => item.name === "Conductor")).toMatchObject({ workerPositionId: null, mappedBy: null })
  })

  it("(b) ergonómico tiene fila; psicosocial, violencia, calor y UV no (el «Físico» genérico no cuenta)", async () => {
    const { coverage } = await getMiperCoverageData(matrixA, prevencion)
    expect(coverage.rows.find((item) => item.key === "factors")!.items.map((item) => item.label)).toEqual(["Psicosocial", "Violencia y acoso", "Calor", "Radiación UV"])
  })

  it("(c) con taller y conducción, faltan izaje, horquilla, alzahombre, sustancias, lodos y planta", async () => {
    const { coverage } = await getMiperCoverageData(matrixA, prevencion)
    const codes = coverage.rows.find((item) => item.key === "baseline")!.items.map((item) => item.id)
    expect(codes).toEqual(expect.arrayContaining(["CHB-GRUA", "CHB-HORQUILLA", "CHB-ALZAHOMBRE", "CHB-LODOS", "CHB-SUSPEL", "CHB-PLANTA"]))
    expect(codes).not.toContain("CHB-TALLER")
  })

  it("(d) sólo el incidente del período y de la faena, con «actualizar la MIPER» pendiente", async () => {
    const { coverage, incidentDetailHidden } = await getMiperCoverageData(matrixA, prevencion)
    const row = coverage.rows.find((item) => item.key === "incidents")!
    expect(row.items).toEqual([{ id: "a-2026", label: "EV-a-2026", detail: "Accidente del trabajo", action: { kind: "incident", incidentId: "a-2026" } }])
    expect(incidentDetailHidden).toBe(false)
  })

  it("sin permiso sobre incidentes la cifra se conserva pero no el código ni el tipo", async () => {
    const { coverage, incidentDetailHidden } = await getMiperCoverageData(matrixA, soloLectura)
    const row = coverage.rows.find((item) => item.key === "incidents")!
    expect(row.missing).toBe(1)
    expect(row.items).toEqual([])
    expect(incidentDetailHidden).toBe(true)
  })

  it("el alcance es por faena: quien sólo ve la B no lee la cobertura de la A", async () => {
    await expect(getMiperCoverageData(matrixA, soloFaenaB)).rejects.toThrow(/fuera de alcance/)
    await expect(getMiperPositions(matrixA, soloFaenaB)).rejects.toThrow(/fuera de alcance/)
    const b = await getMiperCoverageData(matrixB, soloFaenaB)
    // Su único incidente pendiente es el suyo (b-2026); sin permiso de incidentes, la cifra sí viaja y el detalle no.
    expect(b.coverage.rows.find((item) => item.key === "incidents")).toMatchObject({ missing: 1, items: [] })
  })

  it("relojes: vigencia, obligación del programa y disparadores abiertos", async () => {
    const before = await getMiperCoverageData(matrixA, prevencion)
    expect(before.clocks).toEqual({ reviewDueAt: null, programDueAt: null, triggers: [] })
    await testDb.update(schema.preventionRiskMatrices).set({ status: "published", reviewDueAt: "2027-12-09", effectiveFrom: "2026-12-09", reviewedByUserId: "u-prev", approvedByUserId: "u-prev", publishedAt: new Date().toISOString() }).where(eq(schema.preventionRiskMatrices.id, matrixA))
    await testDb.insert(schema.preventionPdtpUpdateObligations).values([
      { id: "ob-lejana", idempotencyKey: "k1", worksiteId: "ws-a", sourceType: "risk_matrix", sourceId: matrixA, sourceVersionSnapshot: "v1", dueAt: "2027-01-08" },
      { id: "ob-cerca", idempotencyKey: "k2", worksiteId: "ws-a", sourceType: "risk_matrix", sourceId: matrixA, sourceVersionSnapshot: "v1", dueAt: "2026-12-20" },
      { id: "ob-hecha", idempotencyKey: "k3", worksiteId: "ws-a", sourceType: "risk_matrix", sourceId: matrixA, sourceVersionSnapshot: "v1", dueAt: "2026-12-01", status: "addressed" },
    ])
    await testDb.insert(schema.preventionRiskReviewTriggers).values([
      { id: "trg-1", idempotencyKey: "t1", worksiteId: "ws-a", matrixId: matrixA, triggerType: "work_accident", sourceType: "incident", sourceId: "a-2026", description: "Accidente en el taller", dueAt: "2026-12-30" },
      { id: "trg-hecho", idempotencyKey: "t2", worksiteId: "ws-a", matrixId: matrixA, triggerType: "annual", sourceType: "risk_matrix", sourceId: matrixA, description: "Anual cerrado", dueAt: "2026-12-30", status: "completed" },
      { id: "trg-b", idempotencyKey: "t3", worksiteId: "ws-b", matrixId: matrixB, triggerType: "work_accident", sourceType: "incident", sourceId: "b-2026", description: "De la faena B", dueAt: "2026-12-30" },
    ])
    const { clocks } = await getMiperCoverageData(matrixA, prevencion)
    expect(clocks.reviewDueAt).toBe("2027-12-09")
    expect(clocks.programDueAt).toBe("2026-12-20")
    expect(clocks.triggers.map((trigger) => trigger.id)).toEqual(["trg-1"])
  })
})

describe("mapeo de puestos a cargos (mapRiskPosition)", () => {
  it("asociar el puesto «Conductor» al cargo «Operador de grúa» lo cubre y lo registra en la historia", async () => {
    const conductor = await positionId("ws-a", "Conductor")
    await mapRiskPosition({ matrixId: matrixA, riskPositionId: conductor, workerPositionId: "wp-grua" }, prevencion)
    const { coverage, positions } = await getMiperCoverageData(matrixA, prevencion)
    expect(coverage.rows.find((item) => item.key === "positions")!.items.map((item) => item.label)).toEqual(["Administrativo"])
    expect(positions.positions.find((item) => item.name === "Conductor")).toMatchObject({ workerPositionId: "wp-grua", mappedBy: "manual", headcount: 2 })
    const [stored] = await testDb.select({ key: schema.preventionRiskPositions.workerPositionKey }).from(schema.preventionRiskPositions).where(eq(schema.preventionRiskPositions.id, conductor))
    expect(stored!.key).toBe("operador de grua")
    const history = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, matrixA))
    // `recordModuleHistory` guarda el tipo de cambio dentro de la fila de auditoría.
    expect(history.some((row) => JSON.stringify(row).includes("position_mapped"))).toBe(true)
  })

  it("quitar la asociación la deja sin cargo", async () => {
    const conductor = await positionId("ws-a", "Conductor")
    await mapRiskPosition({ matrixId: matrixA, riskPositionId: conductor, workerPositionId: null }, prevencion)
    const { positions } = await getMiperPositions(matrixA, prevencion)
    expect(positions.find((item) => item.name === "Conductor")).toMatchObject({ workerPositionId: null, mappedBy: null })
  })

  it("el mapeo explícito manda sobre la coincidencia por nombre", async () => {
    const soldador = await positionId("ws-a", "Soldador")
    await mapRiskPosition({ matrixId: matrixA, riskPositionId: soldador, workerPositionId: "wp-adm" }, prevencion)
    const { positions } = await getMiperPositions(matrixA, prevencion)
    expect(positions.find((item) => item.name === "Soldador")).toMatchObject({ workerPositionId: "wp-adm", mappedBy: "manual" })
    await mapRiskPosition({ matrixId: matrixA, riskPositionId: soldador, workerPositionId: null }, prevencion)
  })

  it("alguien de otra faena no mapea; sin permiso de edición tampoco", async () => {
    const conductor = await positionId("ws-a", "Conductor")
    await expect(mapRiskPosition({ matrixId: matrixA, riskPositionId: conductor, workerPositionId: "wp-grua" }, soloFaenaB)).rejects.toThrow(/fuera de alcance/)
    await expect(mapRiskPosition({ matrixId: matrixA, riskPositionId: conductor, workerPositionId: "wp-grua" }, soloLectura)).rejects.toThrow(/fuera de alcance/)
  })

  it("un puesto de otra faena, un cargo desactivado o uno inexistente se rechazan", async () => {
    const deB = await positionId("ws-b", "Soldador")
    await expect(mapRiskPosition({ matrixId: matrixA, riskPositionId: deB, workerPositionId: "wp-sold" }, prevencion)).rejects.toThrow(/no existe en la faena/)
    const conductor = await positionId("ws-a", "Conductor")
    await expect(mapRiskPosition({ matrixId: matrixA, riskPositionId: conductor, workerPositionId: "wp-off" }, prevencion)).rejects.toThrow(/desactivado/)
    await expect(mapRiskPosition({ matrixId: matrixA, riskPositionId: conductor, workerPositionId: "wp-nope" }, prevencion)).rejects.toThrow(/no existe/)
  })
})
