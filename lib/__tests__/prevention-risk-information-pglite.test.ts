/**
 * Información de riesgos laborales (art. 15 DS 44) contra la migración real:
 * registro con contenido congelado y firmas, firma pendiente, antes y después
 * del inicio de labores, idempotencia de los disparadores y acreditación única
 * de la N°15 del PDTP.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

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

const reportSubjectObligation = vi.fn(async () => "reported" as const)
vi.mock("@/lib/services/pdtp-adapters/obligation-kit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/pdtp-adapters/obligation-kit")>()),
  reportSubjectObligation: (...args: unknown[]) => (reportSubjectObligation as (...a: unknown[]) => unknown)(...args),
}))

vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const service = await import("@/lib/services/prevention-risk-information")
const triggers = await import("@/lib/services/prevention-risk-information-triggers")
const { closeEvaluation, completeEvaluationWorkerSignature } = await import("@/lib/services/sst-module/evaluations")
const { getDefinition } = await import("@/lib/sst/definitions")
const { getEvaluationApplicableItems } = await import("@/lib/services/sst-module/helpers")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const NOW = "2026-12-09T15:00:00.000Z"
const PNG = (n: number) => `storage/signature-evidence/firma${n}.png`
const sha = (c: string) => c.repeat(64)

const ACCESS: import("@/lib/services/prevention-risk-information").RiskInformationAccess = {
  userId: "u-prev",
  scope: { mode: "some", ids: ["ws-1"] },
  permissions: ["prevention:risk_information:view", "prevention:risk_information:record"],
}

const UNABLE = (name: string) => ({ method: "no_pudo_firmar" as const, signerName: name, unableReason: "No estaba presente al informar" })

async function uploadSignature(n: number) {
  await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
    path: PNG(n), domain: "signature", uploadedByUserId: "u-prev", sha256: sha(String(n)), sizeBytes: 1200, mimeType: "image/png", createdAt: NOW,
  })
  return { method: "pantalla" as const, signerName: n % 2 ? "Juana Pérez" : "Prevencionista Uno", imagePath: PNG(n), imageSha256: sha(String(n)) }
}

const CHECKS = { lugar: true, riesgos: true, pts: true, sustancias: true }
function baseInput(over: Partial<import("@/lib/services/prevention-risk-information").RecordRiskInformationInput> = {}) {
  return {
    workerId: "w-1", reason: "ingreso" as const, medium: "presencial" as const, informerName: "Prevencionista Uno", informerRole: "Prevencionista de faena",
    checks: CHECKS, substancesNotes: "HDS de diésel y desengrasante",
    signatures: { trabajador: UNABLE("Juana Pérez"), informante: UNABLE("Prevencionista Uno") },
    ...over,
  }
}

beforeAll(async () => {
  await inMemoryDb.insert(schema.users).values([
    { id: "u-prev", name: "Prevencionista Uno", email: "prev@example.test", hashedPassword: "x" },
    { id: "u-rev", name: "Revisor", email: "rev@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-1", name: "Faena A", code: "FA", address: "Camino a la planta km 4", isActive: true },
    { id: "ws-2", name: "Faena B", code: "FB", isActive: true },
  ])
  await inMemoryDb.insert(schema.workerPositions).values([
    { id: "wp-op", code: "OP-GRUA", name: "Operador de grúa", normalizedKey: "operador de grua" },
    { id: "wp-sin", code: "ADM", name: "Administrativo", normalizedKey: "administrativo" },
  ])
  await inMemoryDb.insert(schema.workers).values([
    { id: "w-1", rut: "11111111-1", firstName: "Juana", lastName: "Pérez", positionId: "wp-op", worksiteId: "ws-1", isActive: true },
    { id: "w-2", rut: "22222222-2", firstName: "Pedro", lastName: "Soto", positionId: "wp-sin", worksiteId: "ws-1", isActive: true },
    { id: "w-3", rut: "33333333-3", firstName: "Ana", lastName: "Rojas", positionId: "wp-op", worksiteId: "ws-2", isActive: true },
    { id: "w-4", rut: "44444444-4", firstName: "Luis", lastName: "Vera", positionId: "wp-op", worksiteId: "ws-1", isActive: false },
  ])
  await inMemoryDb.insert(schema.preventionRiskMethodologies).values({
    id: "met-1", code: "RE04", name: "RE-04", versionLabel: "1", kind: "primary", authoritySource: "test", createdByUserId: "u-prev",
  })
  await inMemoryDb.insert(schema.preventionRiskMatrices).values({
    id: "mx-1", worksiteId: "ws-1", matrixVersion: 3, title: "MIPER 2026", status: "published", methodologyId: "met-1", methodologySnapshot: {},
    revisionReason: "Revisión anual", participationSummary: "CPHS", consultationEvidenceReference: "acta", createdByUserId: "u-prev",
    reviewedByUserId: "u-rev", approvedByUserId: "u-rev", publishedHashSha256: "e".repeat(64),
  })
  await inMemoryDb.insert(schema.preventionRiskPositions).values({ id: "rp-grua", code: "P1", name: "Operador de grúa", workerPositionKey: "operador de grua", worksiteId: "ws-1" })
  await inMemoryDb.insert(schema.preventionRiskEntries).values({
    id: "re-1", matrixId: "mx-1", rowNumber: 1, positionId: "rp-grua", hazardCode: "H-01", hazard: "Carga suspendida", risk: "Caída de carga", probableDamage: "Aplastamiento", probability: 2, consequence: 4,
  })
  await inMemoryDb.insert(schema.preventionRiskControls).values({ id: "rc-1", riskEntryId: "re-1", description: "Señalero y zona de exclusión", hierarchy: "administrative" })
  await inMemoryDb.insert(schema.preventionEmergencyPlans).values({
    id: "pe-1", worksiteId: "ws-1", code: "PE-2026-0001", title: "Plan de emergencia Faena A", status: "approved", approvedByUserId: "u-rev", approvedAt: NOW, createdByUserId: "u-prev",
  })
  await inMemoryDb.insert(schema.sstDocumentCategories).values({ slug: "gestion_preventiva", name: "Gestión preventiva", createdAt: NOW, updatedAt: NOW }).onConflictDoNothing()
  await inMemoryDb.insert(schema.sstDocumentTypes).values({ id: "sstdt-gestion_preventiva-pts", categorySlug: "gestion_preventiva", code: "PTS", name: "Procedimiento de trabajo seguro", createdAt: NOW, updatedAt: NOW }).onConflictDoNothing()
  await inMemoryDb.insert(schema.sstDocuments).values({
    id: "doc-pts", categorySlug: "gestion_preventiva", typeId: "sstdt-gestion_preventiva-pts", title: "PTS izaje con grúa", internalCode: "PTS-01", worksiteId: "ws-1", status: "vigente", uploadedBy: "u-prev", createdAt: NOW, updatedAt: NOW,
  })
})

beforeEach(async () => {
  reportSubjectObligation.mockClear()
  await inMemoryDb.delete(schema.preventionSignatures)
  await inMemoryDb.delete(schema.preventionRiskInformationRecords)
  await inMemoryDb.delete(schema.preventionEvidenceUploads)
  await inMemoryDb.delete(schema.talanaWorkerLinks)
  await inMemoryDb.delete(schema.talanaContracts)
  await inMemoryDb.delete(schema.sstResponses)
  await inMemoryDb.delete(schema.sstEvaluations)
})

describe("buildRiskInformationContent", () => {
  it("toma lugar, riesgos del puesto, plan de emergencia y PTS vigentes", async () => {
    const preview = await service.buildRiskInformationContent(inMemoryDb as never, "w-1")
    expect(preview.linked).toBe(true)
    expect(preview.content.lugar).toMatchObject({ worksiteName: "Faena A", positionName: "Operador de grúa" })
    expect(preview.content.riesgos).toMatchObject({ matrixVersion: 3, riskPositionName: "Operador de grúa", emergencyPlan: { code: "PE-2026-0001" } })
    expect(preview.content.riesgos.items).toEqual([expect.objectContaining({ hazard: "Carga suspendida", controls: ["Señalero y zona de exclusión"] })])
    expect(preview.content.pts).toEqual([expect.objectContaining({ title: "PTS izaje con grúa" })])
  })

  it("un cargo sin puesto en la MIPER queda sin enlace y con el contenido general de la faena", async () => {
    const preview = await service.buildRiskInformationContent(inMemoryDb as never, "w-2")
    expect(preview.linked).toBe(false)
    expect(preview.content.riesgos.items).toEqual([])
    expect(preview.content.riesgos.emergencyPlan).not.toBeNull()
  })
})

describe("bloque N°4 (sustancias) desde el puesto", () => {
  it("arma las sustancias vigentes del puesto con su HDS y las congela en el registro firmado", async () => {
    await inMemoryDb.insert(schema.preventionHazardousSubstances).values([
      { id: "hs-1", name: "Diésel", hazardClasses: ["inflamable"], unNumber: "UN1202", sdsPath: "storage/substances-evidence/dsl.pdf", sdsVersion: "v2", createdByUserId: "u-prev" },
      { id: "hs-2", name: "Thinner retirado", status: "retirada", createdByUserId: "u-prev" },
    ])
    await inMemoryDb.insert(schema.preventionSubstancePositions).values([
      { substanceId: "hs-1", workerPositionId: "wp-op" },
      { substanceId: "hs-2", workerPositionId: "wp-op" },
    ])
    try {
      const preview = await service.buildRiskInformationContent(inMemoryDb as never, "w-1")
      const items = (preview.content.sustancias as { items?: { name: string }[] }).items ?? []
      expect(items.map((i) => i.name)).toEqual(["Diésel"])
      const none = await service.buildRiskInformationContent(inMemoryDb as never, "w-2")
      expect((none.content.sustancias as { items?: unknown[] }).items).toEqual([])

      const trabajador = await uploadSignature(1)
      const informante = await uploadSignature(2)
      const result = await service.recordRiskInformation(baseInput({ signatures: { trabajador, informante } }), ACCESS)
      const [row] = await inMemoryDb.select().from(schema.preventionRiskInformationRecords).where(eq(schema.preventionRiskInformationRecords.id, result.id))
      const snapshot = row?.contentSnapshot as { sustancias: { items: { name: string; sdsVersion: string | null; unNumber: string | null }[] } }
      expect(snapshot.sustancias.items).toEqual([expect.objectContaining({ name: "Diésel", sdsVersion: "v2", unNumber: "UN1202" })])
    } finally {
      await inMemoryDb.delete(schema.preventionSubstancePositions)
      await inMemoryDb.delete(schema.preventionHazardousSubstances)
    }
  })
})

describe("recordRiskInformation", () => {
  it("con las dos firmas efectivas queda firmado, congela la MIPER usada y acredita la N°15 una vez", async () => {
    const trabajador = await uploadSignature(1)
    const informante = await uploadSignature(2)
    const result = await service.recordRiskInformation(baseInput({ signatures: { trabajador, informante } }), ACCESS)
    expect(result).toMatchObject({ status: "firmado", accredited: true })
    const [row] = await inMemoryDb.select().from(schema.preventionRiskInformationRecords).where(eq(schema.preventionRiskInformationRecords.id, result.id))
    expect(row).toMatchObject({ status: "firmado", matrixId: "mx-1", matrixHashSha256: "e".repeat(64), riskPositionId: "rp-grua", workerPositionId: "wp-op", dueOn: null })
    expect((row?.contentSnapshot as { riesgos: { matrixVersion: number } }).riesgos.matrixVersion).toBe(3)
    expect(reportSubjectObligation).toHaveBeenCalledTimes(1)
    expect(reportSubjectObligation).toHaveBeenCalledWith(expect.objectContaining({ activityNumber: 15, subjectKey: "worker:w-1", worksiteId: "ws-1" }))
  })

  it("si una persona no pudo firmar queda con firma pendiente y plazo; no acredita", async () => {
    const informante = await uploadSignature(2)
    const result = await service.recordRiskInformation(baseInput({ signatures: { trabajador: UNABLE("Juana Pérez"), informante } }), ACCESS)
    expect(result).toMatchObject({ status: "firma_pendiente", accredited: false })
    const [row] = await inMemoryDb.select().from(schema.preventionRiskInformationRecords).where(eq(schema.preventionRiskInformationRecords.id, result.id))
    expect(row?.dueOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(reportSubjectObligation).not.toHaveBeenCalled()
  })

  it("completar la firma pendiente lo deja firmado y acredita una sola vez; repetir no vuelve a acreditar", async () => {
    const informante = await uploadSignature(2)
    const { id } = await service.recordRiskInformation(baseInput({ signatures: { trabajador: UNABLE("Juana Pérez"), informante } }), ACCESS)
    const trabajador = await uploadSignature(1)
    const done = await service.completeRiskInformationSignatures(id, { trabajador }, ACCESS)
    expect(done).toMatchObject({ status: "firmado", accredited: true })
    expect(reportSubjectObligation).toHaveBeenCalledTimes(1)
    await expect(service.completeRiskInformationSignatures(id, { trabajador: await uploadSignature(3) }, ACCESS)).rejects.toThrow(/no tiene firmas pendientes/)
    expect(reportSubjectObligation).toHaveBeenCalledTimes(1)
    // La firma «No pudo firmar» reemplazada queda anulada, no borrada.
    const all = await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, id))
    expect(all.filter((s) => s.voidedAt !== null)).toHaveLength(1)
  })

  it("exige los cuatro contenidos, las dos firmas y el detalle de sustancias", async () => {
    await expect(service.recordRiskInformation(baseInput({ checks: { ...CHECKS, pts: false } }), ACCESS)).rejects.toThrow(/cuatro contenidos/)
    await expect(service.recordRiskInformation(baseInput({ signatures: { trabajador: null, informante: UNABLE("Prevencionista Uno") } }), ACCESS)).rejects.toThrow(/Faltan las firmas/)
    await expect(service.recordRiskInformation(baseInput({ substancesNotes: " " }), ACCESS)).rejects.toThrow(/sustancias/)
  })

  it("respeta permiso y alcance de faena", async () => {
    await expect(service.recordRiskInformation(baseInput(), { ...ACCESS, permissions: ["prevention:risk_information:view"] })).rejects.toThrow(/permiso/)
    await expect(service.recordRiskInformation(baseInput({ workerId: "w-3" }), ACCESS)).rejects.toThrow(/alcance/)
    await expect(service.listRiskInformationForWorker("w-3", ACCESS)).resolves.toEqual([])
  })

  it("marca la entrega posterior al inicio de labores y no marca la anterior", async () => {
    await inMemoryDb.insert(schema.talanaContracts).values({ talanaContractId: 1, rut: "11111111-1", rutValid: true, finiquitado: false, listedActive: true, startsOn: "2026-01-05", hiredOn: "2026-01-02" })
    await inMemoryDb.insert(schema.talanaWorkerLinks).values({ rut: "11111111-1", workerId: "w-1" })
    const late = await service.recordRiskInformation(baseInput(), ACCESS)
    const [lateItem] = await service.listRiskInformationForWorker("w-1", ACCESS)
    expect(lateItem).toMatchObject({ id: late.id, workStartedOn: "2026-01-05", workStartedSource: "talana", timing: "despues_inicio" })

    await inMemoryDb.delete(schema.preventionSignatures)
    await inMemoryDb.delete(schema.preventionRiskInformationRecords)
    // Un inicio siempre futuro: la entrega de hoy queda antes, cualquiera sea la fecha del reloj.
    await inMemoryDb.update(schema.talanaContracts).set({ startsOn: "2099-12-31" })
    await service.recordRiskInformation(baseInput(), ACCESS)
    const [onTime] = await service.listRiskInformationForWorker("w-1", ACCESS)
    expect(onTime?.timing).toBe("a_tiempo")
  })

  it("anular deja el registro con quién y por qué, y exige motivo", async () => {
    const { id } = await service.recordRiskInformation(baseInput(), ACCESS)
    await expect(service.voidRiskInformation(id, "no", ACCESS)).rejects.toThrow(/Explica/)
    await service.voidRiskInformation(id, "Se cargó a la persona equivocada", ACCESS)
    const [row] = await inMemoryDb.select().from(schema.preventionRiskInformationRecords).where(eq(schema.preventionRiskInformationRecords.id, id))
    expect(row).toMatchObject({ status: "anulado", voidedByUserId: "u-prev", voidReason: "Se cargó a la persona equivocada" })
  })
})

describe("disparadores", () => {
  it("el alta abre un registro pendiente, vence el día del ingreso, y repetir el hecho no abre otro", async () => {
    const event = { workerId: "w-1", worksiteId: "ws-1", kind: "alta" as const, occurredAt: NOW }
    await triggers.openRiskInformationOnEntry(event, "u-prev", inMemoryDb as never)
    await triggers.openRiskInformationOnEntry(event, "u-prev", inMemoryDb as never)
    const rows = await inMemoryDb.select().from(schema.preventionRiskInformationRecords)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: "pendiente", reason: "ingreso", dueOn: "2026-12-09", workStartedOn: "2026-12-09", workStartedSource: "alta", triggerRef: "ingreso:alta" })
  })

  it("el ingreso usa el contrato de Talana como inicio de labores", async () => {
    await inMemoryDb.insert(schema.talanaContracts).values({ talanaContractId: 1, rut: "11111111-1", rutValid: true, finiquitado: false, listedActive: true, startsOn: null, hiredOn: "2026-12-01" })
    await inMemoryDb.insert(schema.talanaWorkerLinks).values({ rut: "11111111-1", workerId: "w-1" })
    await triggers.openRiskInformationOnEntry({ workerId: "w-1", worksiteId: "ws-1", kind: "alta", occurredAt: NOW }, null, inMemoryDb as never)
    const [row] = await inMemoryDb.select().from(schema.preventionRiskInformationRecords)
    expect(row).toMatchObject({ workStartedOn: "2026-12-01", workStartedSource: "talana", dueOn: "2026-12-01" })
  })

  it("una MIPER nueva abre pendientes sólo para la dotación activa de los puestos afectados, una vez por versión", async () => {
    const first = await triggers.informAffectedPositions("mx-1", "u-prev", inMemoryDb as never)
    expect(first).toMatchObject({ positions: 1, workers: 1, created: 1, alreadyOpen: 0 })
    const again = await triggers.informAffectedPositions("mx-1", "u-prev", inMemoryDb as never)
    expect(again).toMatchObject({ created: 0, alreadyOpen: 1 })
    const rows = await inMemoryDb.select().from(schema.preventionRiskInformationRecords)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ workerId: "w-1", reason: "cambio_proceso", triggerRef: "miper:mx-1", status: "pendiente" })
  })

  it("completar el pendiente de un disparador reutiliza el mismo registro", async () => {
    await triggers.openRiskInformationOnEntry({ workerId: "w-1", worksiteId: "ws-1", kind: "traslado", occurredAt: NOW }, null, inMemoryDb as never)
    const [pending] = await inMemoryDb.select().from(schema.preventionRiskInformationRecords)
    const result = await service.recordRiskInformation(baseInput({ pendingRecordId: pending!.id, reason: "traslado" }), ACCESS)
    expect(result.id).toBe(pending!.id)
    expect(await inMemoryDb.select().from(schema.preventionRiskInformationRecords)).toHaveLength(1)
  })
})

describe("listWorkersWithoutRiskInformation", () => {
  it("lista la dotación activa del alcance sin registro firmado, con su estado", async () => {
    const informante = await uploadSignature(2)
    const trabajador = await uploadSignature(1)
    await service.recordRiskInformation(baseInput({ signatures: { trabajador, informante } }), ACCESS)
    await triggers.openRiskInformationOnEntry({ workerId: "w-2", worksiteId: "ws-1", kind: "alta", occurredAt: NOW }, null, inMemoryDb as never)
    const rows = await service.listWorkersWithoutRiskInformation(ACCESS)
    // w-1 firmó; w-2 tiene pendiente; w-3 es de otra faena y w-4 está inactiva.
    expect(rows.map((r) => r.workerId)).toEqual(["w-2"])
    expect(rows[0]?.state).toMatchObject({ kind: "pendiente" })
    expect(rows[0]).toMatchObject({ worksiteName: "Faena A", positionName: "Administrativo" })
    expect(await service.countWorkersWithoutRiskInformation({ ...ACCESS, scope: { mode: "all", ids: [] } })).toBe(2)
  })

  it("una persona sin ningún registro figura «sin registro» y un cambio de proceso posterior reabre al firmado", async () => {
    const rows = await service.listWorkersWithoutRiskInformation(ACCESS)
    expect(rows.map((r) => [r.workerId, r.state.kind])).toEqual([["w-1", "sin_registro"], ["w-2", "sin_registro"]])
    const informante = await uploadSignature(2)
    const trabajador = await uploadSignature(1)
    await service.recordRiskInformation(baseInput({ signatures: { trabajador, informante } }), ACCESS)
    expect((await service.listWorkersWithoutRiskInformation(ACCESS)).map((r) => r.workerId)).toEqual(["w-2"])
    await new Promise((resolve) => setTimeout(resolve, 5))
    await triggers.informAffectedPositions("mx-1", "u-prev", inMemoryDb as never)
    expect((await service.listWorkersWithoutRiskInformation(ACCESS)).map((r) => r.workerId)).toEqual(["w-1", "w-2"])
  })
})

describe("compuerta de cierre del acta de trabajador nuevo", () => {
  const EVAL = "sstev-1a"
  const CONFORMING: Record<string, string> = { cumple_nocumple_na_obs: "cumple", entregado_obs: "entregado", apto_obs: "apto", si_no_obs: "si", bueno_regular_malo_obs: "cumple" }

  async function createActa(version: string) {
    await inMemoryDb.insert(schema.sstEvaluations).values({
      id: EVAL, worksiteId: "ws-1", workerId: "w-1", createdBy: "u-prev", definicionCode: "trabajador_nuevo", definicionVersion: version, tipo: "nuevo",
      fechaEvaluacion: "2026-12-09", estado: "borrador", createdAt: NOW, updatedAt: NOW,
    })
  }
  async function answerAll() {
    const items = getEvaluationApplicableItems(getDefinition("trabajador_nuevo", "02"), [], null)
    await inMemoryDb.insert(schema.sstResponses).values(items.map(({ seccionId, item }, index) => ({
      id: `resp-1a-${index}`, evaluationId: EVAL, seccionId, itemId: item.id, estado: CONFORMING[item.kind] ?? "cumple", observacion: null,
    })))
  }

  it("la versión 02 no cierra sin la firma de la persona trabajadora", async () => {
    await createActa("02")
    await answerAll()
    await expect(closeEvaluation(EVAL, { evaluationId: EVAL }, "all", "u-prev")).rejects.toThrow(/firma de la persona trabajadora/)
    const [row] = await inMemoryDb.select().from(schema.sstEvaluations).where(eq(schema.sstEvaluations.id, EVAL))
    expect(row?.estado).toBe("borrador")
  })

  it("con «No pudo firmar» cierra, deja la firma pendiente y se completa después", async () => {
    await createActa("02")
    await answerAll()
    const closed = await closeEvaluation(EVAL, { evaluationId: EVAL, firmaTrabajador: UNABLE("Juana Pérez") }, "all", "u-prev")
    expect(closed.estado).toBe("cerrado")
    const pending = await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, EVAL))
    expect(pending).toEqual([expect.objectContaining({ subjectType: "sst_evaluation", role: "trabajador", method: "no_pudo_firmar", signerWorkerId: "w-1" })])

    await completeEvaluationWorkerSignature(EVAL, await uploadSignature(1), "all", "u-prev")
    const all = await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, EVAL))
    expect(all.filter((sig) => sig.voidedAt === null)).toEqual([expect.objectContaining({ method: "pantalla" })])
    await expect(completeEvaluationWorkerSignature(EVAL, await uploadSignature(2), "all", "u-prev")).rejects.toThrow(/ya firmó/)
  })

  it("las actas de la versión 01 siguen cerrando sin esa firma", async () => {
    await createActa("01")
    await answerAll()
    const closed = await closeEvaluation(EVAL, { evaluationId: EVAL }, "all", "u-prev")
    expect(closed.estado).toBe("cerrado")
    expect(await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, EVAL))).toHaveLength(0)
  })

  it("nunca cierra un acta sin respuestas (no queda «0 de 27, apto»)", async () => {
    await createActa("01")
    await expect(closeEvaluation(EVAL, { evaluationId: EVAL }, "all", "u-prev")).rejects.toThrow(/sin responder|sin respuestas/)
    const [row] = await inMemoryDb.select().from(schema.sstEvaluations).where(eq(schema.sstEvaluations.id, EVAL))
    expect(row?.estado).toBe("borrador")
  })

  it("el acta del alcance ajeno no se puede completar", async () => {
    await createActa("02")
    await expect(completeEvaluationWorkerSignature(EVAL, UNABLE("Juana Pérez"), ["ws-2"], "u-prev")).rejects.toThrow(/sin acceso/)
  })
})

describe("acreditación de la N°15: resultado persistido y reintento (revisión T1 #2)", () => {
  async function recordSigned() {
    const trabajador = await uploadSignature(1)
    const informante = await uploadSignature(2)
    return service.recordRiskInformation(baseInput({ signatures: { trabajador, informante } }), ACCESS)
  }
  const rowOf = async (id: string) => (await inMemoryDb.select().from(schema.preventionRiskInformationRecords).where(eq(schema.preventionRiskInformationRecords.id, id)))[0]!

  it("guarda `sin_obligacion` en vez de perderlo y lo informa; el barrido lo reintenta y lo acredita", async () => {
    reportSubjectObligation.mockResolvedValueOnce("no_obligation" as never)
    const result = await recordSigned()
    expect(result).toMatchObject({ status: "firmado", accredited: false, accreditationStatus: "sin_obligacion" })
    expect(await rowOf(result.id)).toMatchObject({ pdtpAccreditationStatus: "sin_obligacion" })
    expect((await rowOf(result.id)).pdtpAccreditationCheckedAt).not.toBeNull()

    reportSubjectObligation.mockClear()
    const sweep = await service.retryRiskInformationPdtpAccreditations()
    expect(sweep).toMatchObject({ scanned: 1, acreditada: 1 })
    expect(await rowOf(result.id)).toMatchObject({ pdtpAccreditationStatus: "acreditada" })
    // Una vez acreditada ya no se reintenta.
    reportSubjectObligation.mockClear()
    expect(await service.retryRiskInformationPdtpAccreditations()).toMatchObject({ scanned: 0 })
    expect(reportSubjectObligation).not.toHaveBeenCalled()
  })

  it("un error del motor queda como `error` y se reintenta; un firmado sin estado (nulo) también", async () => {
    reportSubjectObligation.mockResolvedValueOnce("error" as never)
    const result = await recordSigned()
    expect(result.accreditationStatus).toBe("error")
    await inMemoryDb.update(schema.preventionRiskInformationRecords).set({ pdtpAccreditationStatus: null, pdtpAccreditationCheckedAt: null }).where(eq(schema.preventionRiskInformationRecords.id, result.id))
    expect(await service.retryRiskInformationPdtpAccreditations()).toMatchObject({ scanned: 1, acreditada: 1 })
  })

  it("los registros con firma pendiente no se reintentan", async () => {
    await service.recordRiskInformation(baseInput(), ACCESS)
    expect(await service.retryRiskInformationPdtpAccreditations()).toMatchObject({ scanned: 0 })
  })
})

describe("plazo de entrega sólo para ingreso, traslado y reactivación (revisión T1 #4)", () => {
  it("una reinducción o un cambio de proceso no sale «después del inicio» aunque el contrato sea antiguo", async () => {
    await inMemoryDb.insert(schema.talanaContracts).values({ talanaContractId: 7, rut: "11111111-1", rutValid: true, finiquitado: false, listedActive: true, startsOn: "2021-03-01", hiredOn: "2021-03-01" })
    await inMemoryDb.insert(schema.talanaWorkerLinks).values({ rut: "11111111-1", workerId: "w-1" })
    expect(service.recordDeliveryTiming({ reason: "ingreso", informedAt: NOW, workStartedOn: "2021-03-01" })).toBe("despues_inicio")
    for (const reason of ["reinduccion", "cambio_proceso", "cambio_puesto", "cambio_tecnologia", "cambio_materiales_sustancias"]) {
      expect(service.recordDeliveryTiming({ reason, informedAt: NOW, workStartedOn: "2021-03-01" })).toBe("sin_dato")
    }
    await service.recordRiskInformation(baseInput({ reason: "reinduccion" }), ACCESS)
    const [item] = await service.listRiskInformationForWorker("w-1", ACCESS)
    expect(item?.timing).toBe("sin_dato")
  })
})

describe("auditoría de los pendientes y del aviso a puestos (revisión T1 #5)", () => {
  it("abrir un pendiente automático y «Informar a los puestos afectados» dejan huella", async () => {
    await inMemoryDb.delete(schema.auditLog)
    await triggers.openRiskInformationOnEntry({ workerId: "w-1", worksiteId: "ws-1", kind: "alta", occurredAt: NOW }, "u-prev")
    const created = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "prevention_risk_information"))
    expect(created).toEqual([expect.objectContaining({ action: "create", userId: "u-prev", worksiteId: "ws-1" })])

    await inMemoryDb.delete(schema.auditLog)
    await inMemoryDb.delete(schema.preventionRiskInformationRecords)
    const result = await triggers.informAffectedPositions("mx-1", "u-prev", inMemoryDb as never)
    expect(result.created).toBeGreaterThan(0)
    const batch = await inMemoryDb.select().from(schema.auditLog)
    // Un solo resumen de la operación, no una fila por persona.
    expect(batch).toEqual([expect.objectContaining({ entityType: "prevention_risk_information_batch", entityId: "mx-1", userId: "u-prev" })])
    expect(JSON.parse(batch[0]!.newState as string)).toMatchObject({ created: result.created })
  })
})

describe("cierre del acta v02 liga el registro del art. 15 sin pedir otra firma (revisión T1 #3)", () => {
  const EVAL = "sstev-3a"
  const CONFORMING: Record<string, string> = { cumple_nocumple_na_obs: "cumple", entregado_obs: "entregado", apto_obs: "apto", si_no_obs: "si", bueno_regular_malo_obs: "cumple" }
  async function closeActa(firma: Parameters<typeof closeEvaluation>[1]["firmaTrabajador"]) {
    await inMemoryDb.insert(schema.sstEvaluations).values({
      id: EVAL, worksiteId: "ws-1", workerId: "w-1", createdBy: "u-prev", definicionCode: "trabajador_nuevo", definicionVersion: "02", tipo: "nuevo",
      fechaEvaluacion: "2026-12-09", estado: "borrador", createdAt: NOW, updatedAt: NOW,
    })
    const items = getEvaluationApplicableItems(getDefinition("trabajador_nuevo", "02"), [], null)
    await inMemoryDb.insert(schema.sstResponses).values(items.map(({ seccionId, item }, index) => ({
      id: `resp-3a-${index}`, evaluationId: EVAL, seccionId, itemId: item.id, estado: CONFORMING[item.kind] ?? "cumple", observacion: null,
    })))
    await closeEvaluation(EVAL, { evaluationId: EVAL, firmaTrabajador: firma }, "all", "u-prev")
  }

  it("crea el registro pendiente ligado al acta y, con la firma del acta, sólo falta quien informa", async () => {
    await closeActa(await uploadSignature(1))
    const [linked] = await inMemoryDb.select().from(schema.preventionRiskInformationRecords).where(eq(schema.preventionRiskInformationRecords.workerId, "w-1"))
    expect(linked).toMatchObject({ status: "pendiente", reason: "ingreso", sstEvaluationId: EVAL })

    const informante = await uploadSignature(2)
    // La persona NO firma otra vez: se completa con la firma del acta.
    const result = await service.recordRiskInformation(baseInput({ pendingRecordId: linked!.id, signatures: { trabajador: null, informante } }), ACCESS)
    expect(result).toMatchObject({ status: "firmado", accredited: true })
    // El cierre del acta no acredita la N°15 (inductionItemAccredits=false); sólo el registro firmado.
    const n15Calls = (reportSubjectObligation.mock.calls as unknown as Array<[{ activityNumber: number }]>).filter(([arg]) => arg.activityNumber === 15)
    expect(n15Calls).toHaveLength(1)
    const [detail] = await service.listRiskInformationForWorker("w-1", ACCESS)
    expect(detail?.signatures.map((sig) => sig.role).sort()).toEqual(["informante", "trabajador"])
  })

  it("con «No pudo firmar» en el acta, el registro pide la firma de la persona", async () => {
    await closeActa(UNABLE("Juana Pérez"))
    const [linked] = await inMemoryDb.select().from(schema.preventionRiskInformationRecords).where(eq(schema.preventionRiskInformationRecords.workerId, "w-1"))
    expect(linked?.sstEvaluationId).toBe(EVAL)
    const informante = await uploadSignature(2)
    await expect(service.recordRiskInformation(baseInput({ pendingRecordId: linked!.id, signatures: { trabajador: null, informante } }), ACCESS)).rejects.toThrow(/Falta la firma de la persona trabajadora/)
  })

  it("si ya hay un pendiente de ingreso lo completa en vez de abrir otro", async () => {
    await triggers.openRiskInformationOnEntry({ workerId: "w-1", worksiteId: "ws-1", kind: "alta", occurredAt: NOW }, "u-prev")
    await closeActa(await uploadSignature(1))
    const rows = await inMemoryDb.select().from(schema.preventionRiskInformationRecords).where(eq(schema.preventionRiskInformationRecords.workerId, "w-1"))
    expect(rows).toHaveLength(1)
    expect(rows[0]?.sstEvaluationId).toBe(EVAL)
  })
})
