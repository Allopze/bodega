import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

/**
 * IR-7 (D18): el script que corrige quién «completó la investigación» en los casos abiertos. Lo que importa es que NO
 * adivine: corrige solo con certeza (la tarea lo dice, o una sola persona guardó el expediente) y lista el resto. El
 * script importa `@/db` estáticamente: se importa dinámicamente, ya asignado `testGlobal.__db`.
 */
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

const WRITER = "u-fx-writer"
const OTHER = "u-fx-other"
const REVIEWER = "u-fx-reviewer"
const RUNNER = "u-fx-runner"
const WS = "ws-fx-1"
const AT = "2026-12-10T12:00:00.000Z"

async function load() { return import("../fix-incident-investigation-completer-2026-12") }

let counter = 0
async function seedCase(id: string, opts: {
  status?: string
  completedBy: string
  reviewedBy?: string
  taskCompletedBy?: string
  savers?: string[]
}) {
  await inMemoryDb.insert(schema.preventionIncidents).values({
    id, code: `EV-${id}`, clientSubmissionId: `sub-${id}`, worksiteId: WS, companyName: "Empresa", eventType: "work_accident",
    occurredAt: AT, knownAt: AT, location: "Planta", initialNarrative: "Evento de prueba", reportedByUserId: WRITER,
    actualSeverity: "lost_time", potentialSeverity: "high", status: opts.status ?? "pending_verification", createdAt: AT, updatedAt: AT,
  })
  await inMemoryDb.insert(schema.preventionIncidentInvestigations).values({
    id: `inv-${id}`, incidentId: id, status: "completed", methodology: "Árbol de causas", team: [{ userId: WRITER, role: "Investigador" }],
    startedByUserId: WRITER, startedAt: AT, completedByUserId: opts.completedBy, completedAt: AT, updatedAt: AT,
  })
  if (opts.reviewedBy) {
    await inMemoryDb.insert(schema.preventionIncidentRe20QualityReviews).values({
      id: `rev-${id}`, incidentId: id, workspaceVersion: 1, criteria: [], decision: "approved", reviewerRole: "jefa_chome", reviewerUserId: opts.reviewedBy, reviewedAt: AT,
    })
  }
  await inMemoryDb.insert(schema.preventionIncidentRe20Workspaces).values({
    id: `ws-${id}`, incidentId: id, version: 1,
    data: { tasks: [{ id: "definitive_report", status: "completed", completedAt: AT, ...(opts.taskCompletedBy ? { completedByUserId: opts.taskCompletedBy } : {}) }] },
    policyVersion: 1, policySnapshot: {}, createdByUserId: WRITER, updatedByUserId: WRITER, createdAt: AT, updatedAt: AT,
  })
  for (const [index, actor] of (opts.savers ?? []).entries()) {
    await inMemoryDb.insert(schema.preventionIncidentHistory).values({
      id: `hist-${id}-${++counter}`, incidentId: id, changeType: "investigation", actorUserId: actor, reason: "Expediente RE-20 actualizado",
      changeSet: { re20WorkspaceVersion: index + 1, policyVersion: 1 }, createdAt: AT,
    })
  }
  // La entrada de la revisión no es un guardado del expediente: no debe contarse como autor.
  if (opts.reviewedBy) {
    await inMemoryDb.insert(schema.preventionIncidentHistory).values({
      id: `hist-${id}-review`, incidentId: id, changeType: "investigation", actorUserId: opts.reviewedBy, reason: "Revisión de calidad RE-20 aprobada",
      changeSet: { qualityReviewId: `rev-${id}`, workspaceVersion: 1, decision: "approved" }, createdAt: AT,
    })
  }
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await inMemoryDb.insert(schema.users).values([
    { id: WRITER, name: "Investigadora", email: "fx-writer@chome.test", hashedPassword: "x" },
    { id: OTHER, name: "Apoyo", email: "fx-other@chome.test", hashedPassword: "x" },
    { id: REVIEWER, name: "Revisora", email: "fx-reviewer@chome.test", hashedPassword: "x" },
    { id: RUNNER, name: "Quien corre el script", email: "fx-runner@chome.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.worksites).values({ id: WS, name: "Faena", code: "FFX", isActive: true })

  // A: la tarea del expediente dice quién cerró el informe.
  await seedCase("a-task", { completedBy: REVIEWER, reviewedBy: REVIEWER, taskCompletedBy: WRITER, savers: [WRITER, OTHER] })
  // B: sin la marca, pero una sola persona guardó el expediente.
  await seedCase("b-single", { completedBy: REVIEWER, reviewedBy: REVIEWER, savers: [WRITER, WRITER, WRITER] })
  // C: dos personas guardaron el expediente y nada dice quién cerró el informe: se lista.
  await seedCase("c-ambiguous", { completedBy: REVIEWER, reviewedBy: REVIEWER, savers: [WRITER, OTHER] })
  // D: el historial no dice quién guardó: se lista.
  await seedCase("d-no-history", { completedBy: REVIEWER, reviewedBy: REVIEWER })
  // E: la investigación se completó por el formulario anterior (no es la firma de quien revisó): no se toca.
  await seedCase("e-legacy", { completedBy: WRITER, reviewedBy: REVIEWER, savers: [OTHER] })
  // F: un caso ya cerrado no se toca: su cierre se firmó con lo que había.
  await seedCase("f-closed", { status: "closed", completedBy: REVIEWER, reviewedBy: REVIEWER, taskCompletedBy: WRITER })
})

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

describe("fix-incident-investigation-completer (IR-7, D18)", () => {
  it("corrige solo con certeza y lista el resto, sin escribir nada al planear", async () => {
    const { planInvestigationCompleterFixes } = await load()
    const plan = await planInvestigationCompleterFixes()

    expect(plan.scanned).toBe(5) // los cinco abiertos con la investigación completada
    expect(plan.fixes.map((fix) => [fix.code, fix.from, fix.to, fix.source])).toEqual([
      ["EV-a-task", REVIEWER, WRITER, "tarea"],
      ["EV-b-single", REVIEWER, WRITER, "historial"],
    ])
    expect(plan.toReview.map((item) => [item.code, item.candidates.sort()])).toEqual([
      ["EV-c-ambiguous", [OTHER, WRITER].sort()],
      ["EV-d-no-history", []],
    ])
    expect(plan.toReview[0]!.reason).toMatch(/Más de una persona/)
    expect(plan.toReview[1]!.reason).toMatch(/no dice quién guardó/)

    // Planear no escribe: todo sigue a nombre de quien revisó.
    const investigations = await inMemoryDb.select().from(schema.preventionIncidentInvestigations)
    expect(investigations.find((row) => row.incidentId === "a-task")?.completedByUserId).toBe(REVIEWER)
  })

  it("aplica solo las correcciones ciertas, deja rastro en cada caso y no toca lo demás", async () => {
    const { planInvestigationCompleterFixes, applyInvestigationCompleterFixes } = await load()
    const plan = await planInvestigationCompleterFixes()
    expect(await applyInvestigationCompleterFixes(plan, RUNNER)).toEqual({ written: 2 })

    const byIncident = async (id: string) => (await inMemoryDb.select().from(schema.preventionIncidentInvestigations)
      .where(eq(schema.preventionIncidentInvestigations.incidentId, id)))[0]!
    expect((await byIncident("a-task")).completedByUserId).toBe(WRITER)
    expect((await byIncident("a-task")).version).toBe(2)
    expect((await byIncident("b-single")).completedByUserId).toBe(WRITER)
    // Lo que no es seguro, lo ya cerrado y lo completado por otro camino se quedan como estaban.
    expect((await byIncident("c-ambiguous")).completedByUserId).toBe(REVIEWER)
    expect((await byIncident("d-no-history")).completedByUserId).toBe(REVIEWER)
    expect((await byIncident("e-legacy")).completedByUserId).toBe(WRITER)
    expect((await byIncident("f-closed")).completedByUserId).toBe(REVIEWER)

    const corrections = await inMemoryDb.select().from(schema.preventionIncidentHistory)
      .where(eq(schema.preventionIncidentHistory.changeType, "correction"))
    expect(corrections.map((row) => [row.incidentId, row.actorUserId, row.changeSet])).toEqual(expect.arrayContaining([
      ["a-task", RUNNER, { field: "investigation.completedByUserId", from: REVIEWER, to: WRITER, source: "tarea" }],
      ["b-single", RUNNER, { field: "investigation.completedByUserId", from: REVIEWER, to: WRITER, source: "historial" }],
    ]))
    expect(corrections).toHaveLength(2)

    // Volver a correrlo no encuentra nada más que corregir.
    const again = await planInvestigationCompleterFixes()
    expect(again.fixes).toEqual([])
    expect(again.toReview.map((item) => item.code)).toEqual(["EV-c-ambiguous", "EV-d-no-history"])
  })

  it("aplicar exige a una persona activa en la bitácora: sin `--actor-email` no escribe", async () => {
    const { main } = await load()
    await expect(main(["node", "script", "--apply"])).rejects.toThrow(/--actor-email/)
    await expect(main(["node", "script", "--apply", "--actor-email", "nadie@chome.test"])).rejects.toThrow(/No hay una persona activa/)
  })
})
