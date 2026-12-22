/**
 * PRG-01 / PRG-02 / PRG-03 / PRG-07 (art. 8 DS 44): el programa se elabora a
 * partir de la MIPER vigente.
 *
 * - Cada riesgo Importante (no controlado) o Intolerable de la MIPER vigente de
 *   cada faena debe tener alguna medida vinculada a una actividad del programa
 *   para enviar a revisión y para activar.
 * - El reloj de 30 días sólo se cierra con todos los riesgos cubiertos.
 * - El paso legal se firma declarando actuar como representante legal.
 */

import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import {
  clearPublishedMipers,
  IMPORTANT_RISK,
  INTOLERABLE_RISK,
  LEGAL_DECLARATION,
  seedPublishedMiper,
} from "@/lib/testing/pdtp-miper-fixture"
import { chileDateParts } from "@/lib/utils"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite es compatible en runtime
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

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const {
  getPdtpMinimumContentReview,
  submitPdtpProgramForReview,
  approvePdtpProgramJdpr,
  signPdtpProgramLegal,
  activatePdtpProgram,
} = await import("@/lib/services/pdtp/lifecycle")
const { decidePdtpApprovalStep, listPdtpApprovalProgress } = await import("@/lib/services/pdtp/approval-flow")
const { getPdtpMiperCoverage, getPdtpMiperGateBlockers, linkPdtpMiperControlsBulk } = await import("@/lib/services/pdtp/miper-coverage")
const { linkPdtpActivitySource, resolvePdtpUpdateObligation } = await import("@/lib/services/prevention-risk-legal")

const PROGRAM_ID = "pdtp-miper-v1"
const ACTIVITY_ID = `${PROGRAM_ID}-a-099`
const WS_ID = "ws-miper-1"
const WS_2 = "ws-miper-2"
const ELABORADOR = "user-miper-elaborador"
const JDPR = "user-miper-jdpr"
const LEGAL = "user-miper-legal"
const ACCESS = { userId: ELABORADOR, scope: { mode: "all" as const, ids: [] as [] }, permissions: ["prevention:pdtp:program:manage"] }

async function seedProgram() {
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.pdtpPrograms).values({
    id: PROGRAM_ID, version: 1, year: chileDateParts().year, title: "PDTP cobertura MIPER",
    status: "draft", elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención",
    creationMode: "blank", complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
    appliesToAllWorksites: true, createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.pdtpActivities).values({
    id: ACTIVITY_ID, programId: PROGRAM_ID, n: 99,
    activity: "Controlar los riesgos críticos de la MIPER", program: "Prevención PDTP",
    responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista",
    scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed", mechanism: "enganche",
    sourceSheetRow: 1, createdAt: now, updatedAt: now,
  })
}

async function link(controlId: string, worksiteId = WS_ID) {
  return linkPdtpActivitySource({
    activityId: ACTIVITY_ID, worksiteId, sourceType: "risk_control", sourceId: controlId,
    justification: "Medida de la MIPER incorporada al programa.",
  }, ACCESS)
}

beforeEach(async () => {
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpProgramWorksites)
  await inMemoryDb.delete(schema.pdtpApprovalDecisions)
  await inMemoryDb.delete(schema.pdtpApprovalSteps)
  await inMemoryDb.delete(schema.pdtpChangeLog)
  await inMemoryDb.delete(schema.preventionPdtpUpdateObligations)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.preventionTrainingOccurrenceEvidence)
  await inMemoryDb.delete(schema.preventionTrainingOccurrences)
  await inMemoryDb.delete(schema.preventionHygieneMeasurementSlots)
  await inMemoryDb.delete(schema.preventionProtocolApplicabilities)
  await inMemoryDb.delete(schema.preventionAlcotestSlots)
  await inMemoryDb.delete(schema.preventionGrdMeetingSlots)
  await inMemoryDb.delete(schema.preventionEmergencyDrillSlots)
  await inMemoryDb.delete(schema.preventionTrainingCatalogItems)
  await inMemoryDb.delete(schema.pdtpResponsibleCatalog)
  await inMemoryDb.delete(schema.rolePermissions)
  await inMemoryDb.delete(schema.permissions)
  await inMemoryDb.delete(schema.roles)
  await clearPublishedMipers(inMemoryDb)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)

  await inMemoryDb.insert(schema.users).values([
    { id: ELABORADOR, name: "Prevencionista", email: "miper-prev@example.test", hashedPassword: "x" },
    { id: JDPR, name: "Jefatura DPR", email: "miper-jdpr@example.test", hashedPassword: "x" },
    { id: LEGAL, name: "Legal", email: "miper-legal@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena Uno", code: "F1", isActive: true })
  await inMemoryDb.insert(schema.pdtpResponsibleCatalog).values({
    slug: "prevencionista", displayName: "Prevencionista", roleName: "prevencionista_faena", kind: "rbac_role",
  })
  await inMemoryDb.insert(schema.roles).values({ id: "role-miper", name: "prevencionista_faena", label: "Prevencionista de faena" })
  await inMemoryDb.insert(schema.permissions).values([
    { id: "perm-miper-constancias", name: "prevention:constancias:execute", module: "prevention" },
    { id: "perm-miper-pdtp", name: "prevention:pdtp:execute", module: "prevention" },
  ])
  await inMemoryDb.insert(schema.rolePermissions).values([
    { roleId: "role-miper", permissionId: "perm-miper-constancias" },
    { roleId: "role-miper", permissionId: "perm-miper-pdtp" },
  ])
  await seedProgram()
})

describe("compuerta de la MIPER vigente al enviar a revisión (PRG-01)", () => {
  it("cobertura parcial: bloquea el envío y lista lo que falta", async () => {
    const { entries } = await seedPublishedMiper(inMemoryDb, WS_ID, {
      risks: [{ key: "A", ...INTOLERABLE_RISK }, { key: "B", ...IMPORTANT_RISK }],
    })
    await link(entries[0]!.controlIds[0]!)

    const [row] = await getPdtpMiperCoverage(PROGRAM_ID)
    expect(row).toMatchObject({ worksiteId: WS_ID, required: 2, covered: 1 })
    expect(row!.uncovered.map((risk) => risk.hazard)).toEqual(["Peligro B"])

    const [blocker] = await getPdtpMiperGateBlockers(PROGRAM_ID)
    expect(blocker).toMatch(/1 de 2 riesgos Importantes e Intolerables/)
    expect(blocker).toContain("«Peligro B» (Faena Uno)")
    await expect(submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)).rejects.toThrow(/1 de 2 riesgos Importantes e Intolerables/)
    const [program] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, PROGRAM_ID))
    expect(program?.status).toBe("draft")
  })

  it("fuera de alcance: no nombra la faena ni el riesgo ajeno, sólo cuenta lo que hay (PDTP-9)", async () => {
    await seedPublishedMiper(inMemoryDb, WS_ID, { risks: [{ key: "B", ...IMPORTANT_RISK }] })

    const [own] = await getPdtpMiperGateBlockers(PROGRAM_ID, undefined, [WS_ID])
    expect(own).toContain("«Peligro B» (Faena Uno)")

    const hidden = await getPdtpMiperGateBlockers(PROGRAM_ID, undefined, [WS_2])
    expect(hidden).toHaveLength(1)
    expect(hidden[0]).toMatch(/1 riesgo sin medida vinculada en faenas fuera de tu alcance/)
    expect(hidden.join(" ")).not.toContain("Peligro B")
    expect(hidden.join(" ")).not.toContain("Faena Uno")
  })

  it("T1-9: el mensaje de envío con alcance acotado no nombra faenas ajenas", async () => {
    await seedPublishedMiper(inMemoryDb, WS_ID, { risks: [{ key: "B", ...IMPORTANT_RISK }] })

    const hidden = await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR, { visibleWorksiteIds: [WS_2] }).catch((e: Error) => e)
    expect(hidden).toBeInstanceOf(Error)
    expect((hidden as Error).message).toMatch(/fuera de tu alcance/)
    expect((hidden as Error).message).not.toContain("Peligro B")
    expect((hidden as Error).message).not.toContain("Faena Uno")

    const own = await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR, { visibleWorksiteIds: [WS_ID] }).catch((e: Error) => e)
    expect((own as Error).message).toContain("«Peligro B» (Faena Uno)")
  })

  it("T1-9: la activación tampoco nombra faenas ajenas", async () => {
    const { entries } = await seedPublishedMiper(inMemoryDb, WS_ID, { risks: [{ key: "A", ...INTOLERABLE_RISK }] })
    await link(entries[0]!.controlIds[0]!)
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await approvePdtpProgramJdpr(PROGRAM_ID, JDPR)
    await signPdtpProgramLegal(PROGRAM_ID, LEGAL, LEGAL_DECLARATION)
    // Una MIPER nueva y sin cubrir aparece antes de activar.
    await inMemoryDb.insert(schema.worksites).values({ id: WS_2, name: "Faena Dos", code: "F2", isActive: true })
    await seedPublishedMiper(inMemoryDb, WS_2, { risks: [{ key: "Z", ...IMPORTANT_RISK }] })

    const err = await activatePdtpProgram(PROGRAM_ID, JDPR, { visibleWorksiteIds: [WS_ID] }).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toMatch(/fuera de tu alcance/)
    expect((err as Error).message).not.toContain("Peligro Z")
    expect((err as Error).message).not.toContain("Faena Dos")
  })

  it("cobertura total: deja enviar, firmar y activar", async () => {
    const { entries } = await seedPublishedMiper(inMemoryDb, WS_ID, {
      risks: [{ key: "A", ...INTOLERABLE_RISK }, { key: "B", ...IMPORTANT_RISK, controls: 2 }],
    })
    await link(entries[0]!.controlIds[0]!)
    await link(entries[1]!.controlIds[1]!)

    expect(await getPdtpMiperGateBlockers(PROGRAM_ID)).toEqual([])
    await expect(submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)).resolves.toMatchObject({ status: "in_review" })
    await approvePdtpProgramJdpr(PROGRAM_ID, JDPR)
    await signPdtpProgramLegal(PROGRAM_ID, LEGAL, LEGAL_DECLARATION)
    await expect(activatePdtpProgram(PROGRAM_ID, JDPR)).resolves.toMatchObject({ status: "active" })
  })

  it("un Importante controlado no se exige", async () => {
    await seedPublishedMiper(inMemoryDb, WS_ID, {
      risks: [{ key: "C", ...IMPORTANT_RISK, controlledStatus: "yes" }],
    })
    const [row] = await getPdtpMiperCoverage(PROGRAM_ID)
    expect(row).toMatchObject({ required: 0, covered: 0 })
    await expect(submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)).resolves.toMatchObject({ status: "in_review" })
  })

  it("un Importante no controlado sí se exige, y un Tolerable no", async () => {
    await seedPublishedMiper(inMemoryDb, WS_ID, {
      risks: [{ key: "D", ...IMPORTANT_RISK, controlledStatus: "no" }, { key: "T", probability: 1, consequence: 2 }],
    })
    const [row] = await getPdtpMiperCoverage(PROGRAM_ID)
    expect(row!.required).toBe(1)
  })

  it("una faena sin MIPER vigente bloquea el envío", async () => {
    await seedPublishedMiper(inMemoryDb, WS_ID)
    await inMemoryDb.insert(schema.worksites).values({ id: WS_2, name: "Faena Dos", code: "F2", isActive: true })

    const rows = await getPdtpMiperCoverage(PROGRAM_ID)
    expect(rows.find((row) => row.worksiteId === WS_2)).toMatchObject({ matrixId: null, matrixLabel: "Sin MIPER vigente" })
    await expect(submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)).rejects.toThrow(/1 faena sin MIPER vigente: Faena Dos/)
  })

  it("la activación repite la compuerta: un riesgo nuevo sin medida frena un programa ya firmado", async () => {
    const { matrixId } = await seedPublishedMiper(inMemoryDb, WS_ID)
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await approvePdtpProgramJdpr(PROGRAM_ID, JDPR)
    await signPdtpProgramLegal(PROGRAM_ID, LEGAL, LEGAL_DECLARATION)
    await inMemoryDb.insert(schema.preventionRiskEntries).values({
      id: "entry-nuevo", matrixId, hazardCode: "HZ-N", hazard: "Peligro nuevo", ...INTOLERABLE_RISK,
    })

    await expect(activatePdtpProgram(PROGRAM_ID, JDPR)).rejects.toThrow(/Peligro nuevo/)
    const [program] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, PROGRAM_ID))
    expect(program?.status).toBe("in_review")
  })
})

describe("vincular en masa (PRG-01)", () => {
  it("vincula varias medidas a una actividad en una sola transacción", async () => {
    const { entries } = await seedPublishedMiper(inMemoryDb, WS_ID, {
      risks: [{ key: "A", ...INTOLERABLE_RISK }, { key: "B", ...IMPORTANT_RISK }],
    })
    const result = await linkPdtpMiperControlsBulk({
      activityId: ACTIVITY_ID, worksiteId: WS_ID,
      controlIds: [entries[0]!.controlIds[0]!, entries[1]!.controlIds[0]!],
      justification: "Medidas de la MIPER incorporadas al programa.",
    }, ACCESS)
    expect(result).toEqual({ linked: 2, skipped: 0 })
    expect(await getPdtpMiperGateBlockers(PROGRAM_ID)).toEqual([])

    // Repetir no duplica: las ya vinculadas se omiten.
    await expect(linkPdtpMiperControlsBulk({
      activityId: ACTIVITY_ID, worksiteId: WS_ID, controlIds: [entries[0]!.controlIds[0]!],
      justification: "Medidas de la MIPER incorporadas al programa.",
    }, ACCESS)).resolves.toEqual({ linked: 0, skipped: 1 })
  })

  it("es todo o nada: si una medida no es válida, no se vincula ninguna", async () => {
    const { entries } = await seedPublishedMiper(inMemoryDb, WS_ID, { risks: [{ key: "A", ...INTOLERABLE_RISK }] })
    await expect(linkPdtpMiperControlsBulk({
      activityId: ACTIVITY_ID, worksiteId: WS_ID,
      controlIds: [entries[0]!.controlIds[0]!, "control-que-no-existe"],
      justification: "Medidas de la MIPER incorporadas al programa.",
    }, ACCESS)).rejects.toThrow(/Control MIPER no encontrado/)
    const links = await inMemoryDb.select().from(schema.preventionPdtpSourceLinks)
    expect(links).toHaveLength(0)
  })

  it("respeta el alcance de la persona: sin acceso a la faena, no vincula", async () => {
    const { entries } = await seedPublishedMiper(inMemoryDb, WS_ID, { risks: [{ key: "A", ...INTOLERABLE_RISK }] })
    await expect(linkPdtpMiperControlsBulk({
      activityId: ACTIVITY_ID, worksiteId: WS_ID, controlIds: [entries[0]!.controlIds[0]!],
      justification: "Medidas de la MIPER incorporadas al programa.",
    }, { ...ACCESS, scope: { mode: "some", ids: ["otra-faena"] } })).rejects.toThrow()
  })
})

describe("reloj de 30 días de la MIPER (PRG-07)", () => {
  async function seedClock(matrixId: string) {
    await inMemoryDb.insert(schema.preventionPdtpUpdateObligations).values({
      id: "obl-miper", idempotencyKey: "miper:test", worksiteId: WS_ID, sourceType: "risk_matrix", sourceId: matrixId,
      sourceVersionSnapshot: "MIPER v1", dueAt: "2099-01-31",
    })
  }
  const resolve = () => resolvePdtpUpdateObligation({
    obligationId: "obl-miper", programId: PROGRAM_ID, resolution: "Medidas de la MIPER incorporadas al programa.",
  }, ACCESS)

  it("no se cierra con un solo vínculo: dice cuántos riesgos faltan", async () => {
    const { matrixId, entries } = await seedPublishedMiper(inMemoryDb, WS_ID, {
      risks: [{ key: "A", ...INTOLERABLE_RISK }, { key: "B", ...IMPORTANT_RISK }],
    })
    await seedClock(matrixId)
    await link(entries[0]!.controlIds[0]!)

    await expect(resolve()).rejects.toThrow(/faltan 1 de 2 riesgos Importantes e Intolerables/)
    const [clock] = await inMemoryDb.select().from(schema.preventionPdtpUpdateObligations)
    expect(clock?.status).toBe("pending")
  })

  it("se cierra cuando todos los riesgos exigidos tienen su medida vinculada", async () => {
    const { matrixId, entries } = await seedPublishedMiper(inMemoryDb, WS_ID, {
      risks: [{ key: "A", ...INTOLERABLE_RISK }, { key: "B", ...IMPORTANT_RISK }],
    })
    await seedClock(matrixId)
    await link(entries[0]!.controlIds[0]!)
    await link(entries[1]!.controlIds[0]!)

    await expect(resolve()).resolves.toMatchObject({ status: "addressed", addressedByProgramId: PROGRAM_ID })
  })
})

describe("firma del representante legal (PRG-02)", () => {
  async function inReviewAfterJdpr() {
    await seedPublishedMiper(inMemoryDb, WS_ID)
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await approvePdtpProgramJdpr(PROGRAM_ID, JDPR)
  }

  it("rechaza la firma del paso legal sin la declaración", async () => {
    await inReviewAfterJdpr()
    await expect(signPdtpProgramLegal(PROGRAM_ID, LEGAL, null)).rejects.toThrow(/representante legal según poder vigente/)
    await expect(signPdtpProgramLegal(PROGRAM_ID, LEGAL, { actingAs: "otro", actingAsStatement: "x".repeat(30) }))
      .rejects.toThrow(/representante legal/)
    const progress = await listPdtpApprovalProgress(PROGRAM_ID)
    expect(progress.steps.find((step) => step.code === "legal")?.decision).toBeNull()
  })

  it("rechaza la decisión directa del paso legal sin declaración", async () => {
    await inReviewAfterJdpr()
    await expect(decidePdtpApprovalStep({
      programId: PROGRAM_ID, stepCode: "legal", actorUserId: LEGAL, decision: "approved",
    })).rejects.toThrow(/representante legal según poder vigente/)
  })

  it("guarda la declaración con la decisión", async () => {
    await inReviewAfterJdpr()
    await signPdtpProgramLegal(PROGRAM_ID, LEGAL, LEGAL_DECLARATION)
    const [decision] = await inMemoryDb.select().from(schema.pdtpApprovalDecisions)
      .where(and(eq(schema.pdtpApprovalDecisions.programId, PROGRAM_ID), eq(schema.pdtpApprovalDecisions.stepCode, "legal")))
    // El servidor recompone el texto con la razón social (no el del cliente).
    expect(decision).toMatchObject({ actingAs: "representante_legal" })
    expect(decision?.actingAsStatement).toMatch(/^Firmo como representante legal de .+ según poder vigente$/)
  })

  it("el paso técnico no pide declaración y no la guarda", async () => {
    await inReviewAfterJdpr()
    const [decision] = await inMemoryDb.select().from(schema.pdtpApprovalDecisions)
      .where(and(eq(schema.pdtpApprovalDecisions.programId, PROGRAM_ID), eq(schema.pdtpApprovalDecisions.stepCode, "jdpr")))
    expect(decision?.actingAs).toBeNull()
  })
})

describe("contenido mínimo del programa (PRG-03)", () => {
  it("es una advertencia: el envío no se bloquea y deja registrado el motivo de «No aplica»", async () => {
    await seedPublishedMiper(inMemoryDb, WS_ID)
    const { rows } = await getPdtpMinimumContentReview(PROGRAM_ID)
    expect(rows.filter((row) => row.key !== "curso_art16").every((row) => row.status === "missing")).toBe(true)
    expect(rows.find((row) => row.key === "curso_art16")?.status).toBe("verify")

    await expect(submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR, {
      minimumContentReasons: { epp_art13: "La faena no entrega EPP propios: lo hace el mandante." },
    })).resolves.toMatchObject({ status: "in_review" })

    const log = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, PROGRAM_ID))
    const notes = log.filter((entry) => entry.section === "lifecycle:minimum_content").map((entry) => entry.note ?? "")
    expect(notes).toHaveLength(5)
    expect(notes.some((note) => note.includes("no aplica. Motivo: La faena no entrega EPP propios"))).toBe(true)
    expect(notes.some((note) => note.includes("se envió sin declarar motivo"))).toBe(true)
  })

  it("F126: registra qué actividad del programa cubre un elemento, según quien lo envía", async () => {
    await seedPublishedMiper(inMemoryDb, WS_ID)
    const { activities } = await getPdtpMinimumContentReview(PROGRAM_ID)
    const own = activities.find((activity) => activity.id === ACTIVITY_ID)!
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR, {
      // Con las dos respuestas manda la actividad: el motivo quedó de antes.
      minimumContentReasons: { conduccion: "No se conducen vehículos en esta faena." },
      minimumContentCoverage: { conduccion: ACTIVITY_ID, curso_art16: ACTIVITY_ID },
    })

    const log = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, PROGRAM_ID))
    const notes = log.filter((entry) => entry.section === "lifecycle:minimum_content").map((entry) => entry.note ?? "")
    expect(notes).toHaveLength(5)
    const declared = notes.filter((note) => note.includes(`lo cubre la actividad N°${own.n} «${own.title}», según lo declaró`))
    expect(declared).toHaveLength(2)
    expect(notes.some((note) => note.includes("No se conducen vehículos"))).toBe(false)
  })

  it("F126: no acepta una actividad retirada ni de otro programa, y el programa sigue en borrador", async () => {
    await seedPublishedMiper(inMemoryDb, WS_ID)
    await expect(submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR, {
      minimumContentCoverage: { conduccion: "act-de-otro-programa" },
    })).rejects.toThrow("ya no está vigente en este programa. Elige otra.")
    const [program] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, PROGRAM_ID))
    expect(program?.status).toBe("draft")
  })

  it("una actividad del catálogo la marca como incluida", async () => {
    await inMemoryDb.update(schema.pdtpActivities).set({ n: 87 }).where(eq(schema.pdtpActivities.id, ACTIVITY_ID))
    const { rows } = await getPdtpMinimumContentReview(PROGRAM_ID)
    expect(rows.find((row) => row.key === "alcohol_drogas")).toMatchObject({ status: "included", foundNumbers: [87] })
  })
})
