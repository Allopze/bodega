/**
 * Oleada 2 · carril INC-B (IR-5, IR-7, IR-6) — cerrar un incidente de punta a punta, sobre una base real.
 *
 * - IR-5: «qué falta» para avanzar y cerrar sale de la MISMA función y de los MISMOS hechos que valida el servidor
 *   (`incidentTransitionIssues`): lo que la ficha lista es lo que `transitionPreventionIncident` rechaza.
 * - IR-7 (D18): «completó la investigación» es quien terminó el informe definitivo más todo el equipo. El revisor de
 *   calidad, ajeno al equipo, sí puede cerrar (F75: solo Administración podía). `sign_own_work` se mantiene.
 * - IR-6 (D17): la difusión y el seguimiento (etapas 6 y 7) se registran también después del cierre, como
 *   adiciones auditadas; las etapas 1 a 5 siguen inmutables, y el cierre y la acreditación del ONE PAGE no se
 *   vuelven a disparar.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import { RE20_QUALITY_CRITERIA } from "@/lib/prevention/incidents"
import * as connector from "@/lib/services/pdtp-adapters/incident-accreditation-connector"
import type { IncidentAccess } from "@/lib/services/prevention-incidents"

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

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

// Quién tiene `incidents:close` sale de los roles sembrados; aquí no hay roles, así que se fija.
vi.mock("@/lib/services/permission-holders", () => ({
  listPermissionHolders: vi.fn(async () => ({
    permission: "prevention:incidents:close",
    permissionDescription: null,
    holders: [
      { id: "u-cl-writer", name: "Investigadora" },
      { id: "u-cl-member", name: "Apoyo del equipo" },
      { id: "u-cl-reviewer", name: "Revisora de calidad" },
    ],
    othersCount: 3,
  })),
}))

// Los conectores PDTP no se ejecutan: solo se cuenta cuántas veces los dispara el servicio. (Con `importOriginal` el
// servicio seguía llamando a los originales, por la carga circular del conector.)
vi.mock("@/lib/services/pdtp-adapters/incident-accreditation-connector", () => {
  const hook = () => vi.fn(async () => {})
  return {
    onIncidentReported: hook(),
    reconcileIncidentObligationsAfterTriage: hook(),
    onIncidentPreliminaryReported: hook(),
    onIncidentStatementRecorded: hook(),
    onIncidentDiatIssued: hook(),
    onIncidentInvestigationCompleted: hook(),
    onIncidentShiftDiffused: hook(),
    onIncidentMeasuresDiffused: hook(),
    onIncidentFollowupRecorded: hook(),
    onIncidentClosed: hook(),
    onIncidentOnePageDiffused: hook(),
    reconcileIncidentRe20Obligations: hook(),
  }
})

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const WRITER = "u-cl-writer"
const MEMBER = "u-cl-member"
const REVIEWER = "u-cl-reviewer"
const DIFFUSER = "u-cl-diffuser"
const WS_ID = "ws-cl-1"

const scope: IncidentAccess["scope"] = { mode: "all", ids: [] }
const writer: IncidentAccess = { ctx: { userId: WRITER }, scope, permissions: ["prevention:incidents:view", "prevention:incidents:investigate", "prevention:incidents:close"] }
const member: IncidentAccess = { ctx: { userId: MEMBER }, scope, permissions: ["prevention:incidents:view", "prevention:incidents:investigate", "prevention:incidents:close"] }
const reviewer: IncidentAccess = { ctx: { userId: REVIEWER }, scope, permissions: ["prevention:incidents:view", "prevention:incidents:investigate", "prevention:incidents:review_quality", "prevention:incidents:close"], roles: ["jefa_chome"] }
const diffuser: IncidentAccess = { ctx: { userId: DIFFUSER }, scope, permissions: ["prevention:incidents:view", "prevention:incidents:diffuse"] }

const CREATED = new Date(Date.now() - 2 * 60 * 60_000).toISOString()
const OCCURRED_AT = new Date(Date.now() - 60 * 60_000).toISOString()
const KNOWN_AT = new Date(Date.now() - 50 * 60_000).toISOString()

beforeEach(async () => {
  vi.mocked(connector.onIncidentClosed).mockClear()
  vi.mocked(connector.onIncidentOnePageDiffused).mockClear()
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.notifications)
  await inMemoryDb.delete(schema.preventionIncidentFollowups)
  await inMemoryDb.delete(schema.preventionIncidentDiffusion)
  await inMemoryDb.delete(schema.preventionIncidentShiftDiffusions)
  await inMemoryDb.delete(schema.preventionIncidentInvestigations)
  await inMemoryDb.delete(schema.preventionIncidentNotifications)
  await inMemoryDb.delete(schema.preventionIncidentRe20QualityReviews)
  await inMemoryDb.delete(schema.preventionIncidentRe20Mutations)
  await inMemoryDb.delete(schema.preventionIncidentRe20Workspaces)
  await inMemoryDb.delete(schema.preventionCapaActions)
  await inMemoryDb.delete(schema.preventionIncidentPeople)
  await inMemoryDb.delete(schema.preventionIncidents)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values([
    { id: WRITER, name: "Investigadora", email: "cl-writer@example.test", hashedPassword: "x" },
    { id: MEMBER, name: "Apoyo del equipo", email: "cl-member@example.test", hashedPassword: "x" },
    { id: REVIEWER, name: "Revisora de calidad", email: "cl-reviewer@example.test", hashedPassword: "x" },
    { id: DIFFUSER, name: "Supervisor de terreno", email: "cl-diffuser@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena Cierre", code: "FCL", isActive: true })
})

const tree = {
  events: [
    { id: "H1", description: "Lesión en la mano derecha", verified: true },
    { id: "H2", description: "La mano entró en la transmisión", verified: true },
    { id: "H3", description: "El resguardo fijo estaba retirado", verified: true },
  ],
  relations: [{ from: "H3", to: "H2", type: "chain", justification: "Sin resguardo la transmisión quedó expuesta" }, { from: "H2", to: "H1", type: "chain" }],
}
const reportData = (overrides: Record<string, unknown> = {}) => ({
  methodology: "causal_tree",
  team: [{ userId: WRITER, role: "Investigador responsable" }, { userId: MEMBER, role: "Apoyo" }],
  tasks: [{ id: "definitive_report", sheet: "INV.DEF.ACC", label: "Informe definitivo", status: "completed", completedAt: "2026-12-10T12:00:00.000Z" }],
  definitive: { conclusion: "El resguardo retirado permitió el contacto con la transmisión.", chronology: [], preventiveInstruments: [] },
  causalTree: tree,
  measures: [{ id: "m1", rootCauseId: "H3", description: "Instalar resguardo fijo con enclavamiento", controlType: "Ingeniería", priority: "Alta", responsibleUserId: WRITER, verifierUserId: MEMBER, dueAt: "2027-01-15T12:00:00.000Z" }],
  ...overrides,
})

async function insertIncident(id: string, overrides: Partial<typeof schema.preventionIncidents.$inferInsert> = {}) {
  await inMemoryDb.insert(schema.preventionIncidents).values({
    id, code: `INC-${id}`, clientSubmissionId: `sub-${id}`, worksiteId: WS_ID, companyName: "Empresa Test",
    eventType: "work_accident", occurredAt: OCCURRED_AT, knownAt: KNOWN_AT, location: "Planta",
    initialNarrative: "El operario sufrió un corte en la mano al limpiar la transmisión.",
    reportedByUserId: WRITER, actualSeverity: "medical_treatment", potentialSeverity: "medium",
    status: "pending_verification", createdAt: CREATED, updatedAt: CREATED, ...overrides,
  })
}

let mutation = 0
async function saveWorkspace(incidentId: string, expectedVersion: number, data: Record<string, unknown>, access: IncidentAccess = writer) {
  const { savePreventionIncidentRe20Workspace } = await import("@/lib/services/prevention-incidents")
  return savePreventionIncidentRe20Workspace({ input: { incidentId, expectedVersion, mutationId: `cl-mutation-${++mutation}-${incidentId}`, data }, access })
}

async function approveQuality(incidentId: string, expectedWorkspaceVersion: number) {
  const { reviewPreventionIncidentRe20Quality } = await import("@/lib/services/prevention-incidents")
  return reviewPreventionIncidentRe20Quality({
    input: { incidentId, expectedWorkspaceVersion, decision: "approved", criteria: RE20_QUALITY_CRITERIA.map(({ id }) => ({ id, result: "meets" as const })) },
    access: reviewer,
  })
}

/** Caso con el informe definitivo cerrado por WRITER (equipo: WRITER y MEMBER) y la revisión aprobada por REVIEWER. */
async function readyToClose(id: string) {
  await insertIncident(id)
  await saveWorkspace(id, 0, reportData())
  await approveQuality(id, 1)
}

async function incidentOf(id: string) {
  return (await inMemoryDb.select().from(schema.preventionIncidents).where(eq(schema.preventionIncidents.id, id)))[0]!
}

async function close(id: string, access: IncidentAccess, reason = "Expediente completo y firmado por quien corresponde") {
  const { transitionPreventionIncident } = await import("@/lib/services/prevention-incidents")
  return transitionPreventionIncident({ access, input: { incidentId: id, expectedVersion: (await incidentOf(id)).version, toStatus: "closed", reason } })
}

describe("IR-5 — qué falta sale de la misma regla que valida el servidor", () => {
  it("lo que lista la ficha es lo que el servidor rechaza, en el mismo orden", async () => {
    const { listIncidentTransitionIssues, transitionPreventionIncident } = await import("@/lib/services/prevention-incidents")
    // Sin investigación completada, con una CAPA abierta y un aviso pendiente.
    await insertIncident("inc-cl-missing")
    await inMemoryDb.insert(schema.preventionCapaActions).values({
      id: "capa-cl-1", code: "CAPA-CL-1", sourceType: "incident", sourceId: "inc-cl-missing", worksiteId: WS_ID,
      finding: "Resguardo suelto", actionDescription: "Instalar resguardo", responsibleUserId: WRITER, priority: "high",
      targetDate: "2027-01-01", status: "in_progress", createdByUserId: WRITER, createdAt: CREATED, updatedAt: CREATED,
    })
    await inMemoryDb.insert(schema.preventionIncidentNotifications).values({
      id: "lane-cl-diat", incidentId: "inc-cl-missing", notificationType: "diat", status: "pending", createdAt: CREATED, updatedAt: CREATED,
    })

    const listed = await listIncidentTransitionIssues({ incidentId: "inc-cl-missing", access: reviewer })
    expect(listed?.toStatus).toBe("closed")
    expect(listed?.issues.map((issue) => issue.code)).toEqual(["investigation", "capa_open", "notices_pending"])
    expect(listed?.issues.map((issue) => issue.target)).toEqual(["investigacion", "capa", "notices"])

    const incident = await incidentOf("inc-cl-missing")
    await expect(transitionPreventionIncident({
      access: reviewer,
      input: { incidentId: incident.id, expectedVersion: incident.version, toStatus: "closed", reason: "Intento de cierre con faltantes" },
    })).rejects.toThrow(listed!.issues[0]!.message)
  })

  it("si el informe definitivo ya está cerrado, lo que falta de la investigación es la revisión de calidad", async () => {
    const { listIncidentTransitionIssues } = await import("@/lib/services/prevention-incidents")
    await insertIncident("inc-cl-quality")
    await saveWorkspace("inc-cl-quality", 0, reportData())
    const listed = await listIncidentTransitionIssues({ incidentId: "inc-cl-quality", access: reviewer })
    expect(listed?.issues).toEqual([expect.objectContaining({ code: "investigation", target: "calidad" })])
  })

  it("no hay paso siguiente para un caso reportado ni para uno ya cerrado", async () => {
    const { listIncidentTransitionIssues } = await import("@/lib/services/prevention-incidents")
    await insertIncident("inc-cl-reported", { status: "reported" })
    await insertIncident("inc-cl-closed", { status: "closed", closedAt: CREATED, closedByUserId: REVIEWER })
    expect(await listIncidentTransitionIssues({ incidentId: "inc-cl-reported", access: reviewer })).toBeNull()
    expect(await listIncidentTransitionIssues({ incidentId: "inc-cl-closed", access: reviewer })).toBeNull()
  })

  it("sin CAPA lista el faltante aunque quien mira no pueda crearla, y con la CAPA verificada deja avanzar", async () => {
    const { listIncidentTransitionIssues } = await import("@/lib/services/prevention-incidents")
    await insertIncident("inc-cl-capa", { status: "pending_capa", actualSeverity: "lost_time", potentialSeverity: "high" })
    const viewer: IncidentAccess = { ctx: { userId: DIFFUSER }, scope, permissions: ["prevention:incidents:view", "prevention:incidents:investigate"] }
    const missing = await listIncidentTransitionIssues({ incidentId: "inc-cl-capa", access: viewer })
    expect(missing).toMatchObject({ toStatus: "pending_verification", issues: [expect.objectContaining({ code: "capa_missing", target: "capa" })] })
    await inMemoryDb.insert(schema.preventionCapaActions).values({
      id: "capa-cl-2", code: "CAPA-CL-2", sourceType: "incident", sourceId: "inc-cl-capa", worksiteId: WS_ID,
      finding: "Resguardo suelto", actionDescription: "Instalar resguardo", responsibleUserId: WRITER, priority: "high",
      targetDate: "2027-01-01", status: "verified", createdByUserId: WRITER, createdAt: CREATED, updatedAt: CREATED,
    })
    expect((await listIncidentTransitionIssues({ incidentId: "inc-cl-capa", access: viewer }))?.issues).toEqual([])
  })
})

describe("IR-7 (D18) — quién completó la investigación y quién puede cerrar", () => {
  it("el servidor pone quién cerró cada tarea: el cliente no lo declara y quien guarda después no se lo queda", async () => {
    await insertIncident("inc-cl-stamp", { status: "under_investigation" })
    const forged = reportData({ tasks: [{ id: "definitive_report", sheet: "INV.DEF.ACC", label: "Informe definitivo", status: "completed", completedAt: "2026-12-10T12:00:00.000Z", completedByUserId: REVIEWER }] })
    await saveWorkspace("inc-cl-stamp", 0, forged)
    const tasksOf = async () => ((await inMemoryDb.select().from(schema.preventionIncidentRe20Workspaces)
      .where(eq(schema.preventionIncidentRe20Workspaces.incidentId, "inc-cl-stamp")))[0]!.data as { tasks: Array<{ id: string; status: string; completedByUserId?: string }> }).tasks
    // Lo declarado por el cliente se descarta: la tarea es de quien la guardó completada.
    expect(await tasksOf()).toEqual([expect.objectContaining({ id: "definitive_report", completedByUserId: WRITER })])

    // Otra persona guarda después (y el cliente le devuelve la tarea sin la marca): el cierre sigue siendo de WRITER.
    const withoutStamp = reportData()
    await saveWorkspace("inc-cl-stamp", 1, { ...withoutStamp, definitive: { ...(withoutStamp.definitive as object), conclusion: "El resguardo retirado permitió el contacto; se agrega el croquis." } }, member)
    expect((await tasksOf())[0]!.completedByUserId).toBe(WRITER)

    // Reabrir el informe lo deja sin quien lo cerró; al cerrarlo de nuevo es de quien lo cierra.
    await saveWorkspace("inc-cl-stamp", 2, reportData({ tasks: [{ id: "definitive_report", sheet: "INV.DEF.ACC", label: "Informe definitivo", status: "in_progress", completedAt: null }] }), member)
    expect((await tasksOf())[0]).not.toHaveProperty("completedByUserId")
    await saveWorkspace("inc-cl-stamp", 3, reportData(), member)
    expect((await tasksOf())[0]!.completedByUserId).toBe(MEMBER)
  })

  it("la aprobación de la revisión no vuelve «completó la investigación» a quien revisa: es quien cerró el informe", async () => {
    await readyToClose("inc-cl-approval")
    const [investigation] = await inMemoryDb.select().from(schema.preventionIncidentInvestigations)
      .where(eq(schema.preventionIncidentInvestigations.incidentId, "inc-cl-approval"))
    expect(investigation).toMatchObject({
      status: "completed",
      completedByUserId: WRITER,
      team: [{ userId: WRITER, role: "Investigador responsable" }, { userId: MEMBER, role: "Apoyo" }],
    })
  })

  it("el revisor de calidad, ajeno al equipo y al informe, sí cierra el caso (F75)", async () => {
    await readyToClose("inc-cl-reviewer-closes")
    const closed = await close("inc-cl-reviewer-closes", reviewer)
    expect(closed).toMatchObject({ status: "closed", closedByUserId: REVIEWER })
  })

  it("quien cerró el informe definitivo no cierra el caso, y dice quién sí puede", async () => {
    const { listIncidentTransitionIssues } = await import("@/lib/services/prevention-incidents")
    await readyToClose("inc-cl-writer-blocked")
    await expect(close("inc-cl-writer-blocked", writer)).rejects.toThrow(/no puede cerrar el incidente/i)
    expect((await incidentOf("inc-cl-writer-blocked")).status).toBe("pending_verification")

    const listed = await listIncidentTransitionIssues({ incidentId: "inc-cl-writer-blocked", access: writer })
    expect(listed?.issues).toEqual([expect.objectContaining({ code: "own_work" })])
    // Nombra a quien sí puede (la revisora), no a quien cerró el informe ni al equipo.
    const [blocked] = listed!.issues
    expect(blocked!.label).toContain("Revisora de calidad")
    expect(blocked!.label).not.toContain("Investigadora")
    expect(blocked!.label).not.toContain("Apoyo del equipo")
    // Para la revisora el cierre no tiene faltantes.
    expect((await listIncidentTransitionIssues({ incidentId: "inc-cl-writer-blocked", access: reviewer }))?.issues).toEqual([])
  })

  it("un integrante del equipo no cierra aunque no haya cerrado el informe", async () => {
    await readyToClose("inc-cl-member-blocked")
    await expect(close("inc-cl-member-blocked", member)).rejects.toThrow(/no puede cerrar el incidente/i)
  })

  it("`sign_own_work` se mantiene: la jefatura técnica cierra lo que investigó, y el expediente lo dice", async () => {
    await readyToClose("inc-cl-own-work")
    const head: IncidentAccess = { ...writer, permissions: [...writer.permissions, "prevention:sign_own_work"] }
    await close("inc-cl-own-work", head)
    expect((await incidentOf("inc-cl-own-work")).status).toBe("closed")
    const history = await inMemoryDb.select().from(schema.preventionIncidentHistory)
      .where(eq(schema.preventionIncidentHistory.incidentId, "inc-cl-own-work"))
    expect(history.find((entry) => entry.changeType === "closure")?.reason).toContain("Firma propia")
  })
})

describe("IR-6 (D17) — difusión y seguimiento después del cierre", () => {
  const followup = (incidentId: string, access: IncidentAccess = writer) => ({
    incidentId, followupDate: "2026-12-20", note: "Se revisó la medida en terreno y sigue vigente.", measureId: "m1", rootCauseId: "H3", access,
  })

  async function closedCase(id: string) {
    await readyToClose(id)
    await close(id, reviewer)
    vi.mocked(connector.onIncidentClosed).mockClear()
    return id
  }

  it("cerrar dispara el cierre del PDTP una sola vez, y las adiciones posteriores no lo repiten", async () => {
    const { publishOnePageDiffusion, markIncidentDiffusion, recordBiweeklyFollowup } = await import("@/lib/services/prevention-incidents")
    await readyToClose("inc-cl-once")
    await close("inc-cl-once", reviewer)
    expect(connector.onIncidentClosed).toHaveBeenCalledTimes(1)
    // Un segundo cierre no existe: el caso ya está cerrado.
    await expect(close("inc-cl-once", reviewer)).rejects.toThrow(/cerrado/i)

    await publishOnePageDiffusion({ incidentId: "inc-cl-once", access: writer })
    await markIncidentDiffusion({ incidentId: "inc-cl-once", kind: "shift", summary: "Charla de turno con el resumen del caso.", access: writer })
    await recordBiweeklyFollowup(followup("inc-cl-once"))
    expect(connector.onIncidentClosed).toHaveBeenCalledTimes(1)
  })

  it("el ONE PAGE publicado antes del cierre no vuelve a acreditarse al publicar una versión nueva después", async () => {
    const { publishOnePageDiffusion } = await import("@/lib/services/prevention-incidents")
    await readyToClose("inc-cl-onepage")
    await publishOnePageDiffusion({ incidentId: "inc-cl-onepage", access: writer })
    expect(connector.onIncidentOnePageDiffused).toHaveBeenCalledTimes(1)
    await close("inc-cl-onepage", reviewer)

    await publishOnePageDiffusion({ incidentId: "inc-cl-onepage", learning: "Revisar los resguardos de todas las transmisiones de la faena.", access: writer })
    // La versión nueva queda registrada, pero no vuelve a disparar la acreditación ni el cierre.
    expect(await inMemoryDb.select().from(schema.preventionIncidentDiffusion)
      .where(eq(schema.preventionIncidentDiffusion.incidentId, "inc-cl-onepage"))).toHaveLength(2)
    expect(connector.onIncidentOnePageDiffused).toHaveBeenCalledTimes(1)
    expect(connector.onIncidentClosed).toHaveBeenCalledTimes(1)
  })

  it("el primer ONE PAGE se publica aunque el caso ya esté cerrado, y esa es su acreditación (una sola vez)", async () => {
    const { publishOnePageDiffusion } = await import("@/lib/services/prevention-incidents")
    await closedCase("inc-cl-late-onepage")
    await publishOnePageDiffusion({ incidentId: "inc-cl-late-onepage", access: writer })
    expect(connector.onIncidentOnePageDiffused).toHaveBeenCalledTimes(1)
    await publishOnePageDiffusion({ incidentId: "inc-cl-late-onepage", access: writer })
    expect(connector.onIncidentOnePageDiffused).toHaveBeenCalledTimes(1)
    expect(connector.onIncidentClosed).not.toHaveBeenCalled()
  })

  it("marcar y confirmar la difusión, y registrar el seguimiento, funcionan con el caso cerrado y quedan en la línea de tiempo", async () => {
    const { markIncidentDiffusion, confirmIncidentDiffusion, recordBiweeklyFollowup } = await import("@/lib/services/prevention-incidents")
    await closedCase("inc-cl-additions")
    const marked = await markIncidentDiffusion({ incidentId: "inc-cl-additions", kind: "corrective_measures", summary: "Se difundieron las medidas en la charla de seguridad.", access: writer })
    const confirmed = await confirmIncidentDiffusion({ diffusionId: marked.id, access: diffuser })
    expect(confirmed).toMatchObject({ status: "confirmed", confirmedByUserId: DIFFUSER })
    const recorded = await recordBiweeklyFollowup(followup("inc-cl-additions"))
    expect(recorded).toMatchObject({ idempotentReplay: false, measureId: "m1" })

    const history = await inMemoryDb.select().from(schema.preventionIncidentHistory)
      .where(eq(schema.preventionIncidentHistory.incidentId, "inc-cl-additions"))
    const additions = history.filter((entry) => (entry.changeSet as { postClosure?: boolean } | null)?.postClosure)
    expect(additions.map((entry) => [entry.actorUserId, (entry.changeSet as { stage: string }).stage])).toEqual([
      [WRITER, "difusion"], [DIFFUSER, "difusion"], [WRITER, "seguimiento"],
    ])
    expect(additions.every((entry) => entry.reason?.startsWith("Después del cierre:"))).toBe(true)
    // Cada escritura conserva su permiso: confirmar es de `diffuse`, marcar y registrar son de `investigate`.
    await expect(markIncidentDiffusion({ incidentId: "inc-cl-additions", kind: "shift", summary: "Intento sin permiso de investigar.", access: diffuser }))
      .rejects.toThrow(/no encontrado o fuera de alcance/i)
  })

  it("antes del cierre las mismas escrituras no dejan marca de «después del cierre»", async () => {
    const { markIncidentDiffusion } = await import("@/lib/services/prevention-incidents")
    await readyToClose("inc-cl-open")
    await markIncidentDiffusion({ incidentId: "inc-cl-open", kind: "shift", summary: "Charla de turno con el resumen del caso.", access: writer })
    const history = await inMemoryDb.select().from(schema.preventionIncidentHistory)
      .where(eq(schema.preventionIncidentHistory.incidentId, "inc-cl-open"))
    expect(history.some((entry) => (entry.changeSet as { postClosure?: boolean } | null)?.postClosure)).toBe(false)
  })

  it("las etapas 1 a 5 siguen inmutables: ni el expediente, ni la revisión, ni las declaraciones, ni la investigación", async () => {
    const incidents = await import("@/lib/services/prevention-incidents")
    await closedCase("inc-cl-immutable")
    await expect(saveWorkspace("inc-cl-immutable", 1, reportData())).rejects.toThrow(/cerrado/i)
    await expect(incidents.reviewPreventionIncidentRe20Quality({
      input: { incidentId: "inc-cl-immutable", expectedWorkspaceVersion: 2, decision: "approved", criteria: RE20_QUALITY_CRITERIA.map(({ id }) => ({ id, result: "meets" as const })) },
      access: reviewer,
    })).rejects.toThrow(/cerrado/i)
    await expect(incidents.createPreliminaryReport({ incidentId: "inc-cl-immutable", preliminaryReportText: "Texto del informe preliminar agregado tarde.", access: writer })).rejects.toThrow(/cerrado/i)
    await expect(incidents.addPreventionIncidentEvidence({
      access: writer,
      input: { incidentId: "inc-cl-immutable", expectedVersion: (await incidentOf("inc-cl-immutable")).version, kind: "note", reference: "Nota agregada después del cierre" },
    })).rejects.toThrow(/cerrado/i)
  })
})
