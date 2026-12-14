/**
 * Chequeo rápido preuso, «No operar» y firmas del acta (plan normativo, Tanda 3,
 * CTL-02 / CTL-03 / CTL-20) contra la migración real: una falla vital abre un
 * solo paro sin duplicar el aviso, la liberación deja la firma y el acta de
 * cierre guarda las firmas capturadas.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq, isNull, like } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { CHEQUEO_RAPIDO_PREUSO } from "@/lib/sst/definitions/chequeo-rapido-preuso"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite is compatible with the application's Drizzle client at runtime.
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

const createNotifications = vi.fn()
vi.mock("@/lib/services/notification-targeting", () => ({
  getUserIdsWithPermission: vi.fn(async () => []),
  getUserIdsWithPermissionForWorksite: vi.fn(async () => ["u-jefe"]),
  // AR-1: el responsable de la CAPA derivada puede cumplirla.
  getUserIdsWithPermissionsForWorksite: vi.fn(async () => ["u-exec"]),
}))
vi.mock("@/lib/services/notifications", () => ({
  createNotifications: (...args: unknown[]) => createNotifications(...args),
  notifyManyUser: (...args: unknown[]) => createNotifications(...args),
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { completeInspectionRun, createFindingCapa, createInspectionRun, getInspectionRunDetail, transitionInspectionRun } =
  await import("@/lib/services/prevention-inspections")
const { getOpenEquipmentHold, releaseEquipmentHoldWithSignature, listOpenEquipmentHolds, listOpenCorrectiveWorkOrders } =
  await import("@/lib/services/prevention-equipment-holds")

const WS = "ws-preuso"
const EXEC = "u-exec"
const BOSS = "u-boss"
const EXEC2 = "u-exec2"
const BOSS2 = "u-boss2"
const NOW = "2026-12-09T15:00:00.000Z"
const SCOPE = { mode: "some", ids: [WS] } as WorksiteScope
const execAccess = { userId: EXEC, scope: SCOPE, permissions: ["prevention:inspections:view", "prevention:inspections:execute"] }
const exec2Access = { userId: EXEC2, scope: SCOPE, permissions: ["prevention:inspections:view", "prevention:inspections:execute"] }
const reviewAccess = { userId: BOSS, scope: SCOPE, permissions: ["prevention:inspections:view", "prevention:inspections:review"] }
const SCAN = "storage/signature-evidence/liberacionABC123.pdf"
const SCAN_ACTA = "storage/signature-evidence/actaABC123.pdf"

const TEMPLATE = "tpl-preuso"
const TEMPLATE_ACTA = "tpl-preuso-acta"

const allOk = CHEQUEO_RAPIDO_PREUSO.sections[0]!.items.map((item) => ({
  sectionId: "chequeo_rapido", itemId: item.id, result: "conforming" as const,
}))
const answersWith = (failing: string[]) => allOk.map((row) => failing.includes(row.itemId)
  ? { ...row, result: "non_conforming" as const, comment: "Falla detectada en la puerta del equipo" }
  : row)

async function runFor(vehicleId: string, template = TEMPLATE) {
  const { run } = await createInspectionRun({ templateId: template, worksiteId: WS, subjectVehicleId: vehicleId }, execAccess)
  return run
}

async function complete(runId: string, answers: unknown[], closingAct?: unknown) {
  const detail = await getInspectionRunDetail(runId, execAccess)
  return completeInspectionRun({ runId, expectedVersion: detail!.run.version, answers, closingAct }, execAccess)
}

beforeAll(async () => {
  await testDb.insert(schema.users).values([
    { id: EXEC, name: "Supervisor", email: "exec@example.test", hashedPassword: "x", createdAt: NOW, updatedAt: NOW },
    { id: BOSS, name: "Prevencionista", email: "boss@example.test", hashedPassword: "x", createdAt: NOW, updatedAt: NOW },
    { id: EXEC2, name: "Otro supervisor", email: "exec2@example.test", hashedPassword: "x", createdAt: NOW, updatedAt: NOW },
    { id: BOSS2, name: "Otra prevencionista", email: "boss2@example.test", hashedPassword: "x", createdAt: NOW, updatedAt: NOW },
  ])
  await testDb.insert(schema.worksites).values({ id: WS, code: "PRE", name: "Faena preuso" })
  await testDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-preuso", slug: "camion_preuso", name: "Camión", category: "truck", defaultMeterType: "odometer" })
  await testDb.insert(schema.fuelVehicles).values([
    { id: "veh-a", plate: "PREA01", code: "PRE-A", type: "camion", equipmentTypeId: "fet-preuso", meterType: "odometer", worksiteId: WS },
    { id: "veh-b", plate: "PREB01", code: "PRE-B", type: "camion", equipmentTypeId: "fet-preuso", meterType: "odometer", worksiteId: WS },
    { id: "veh-c", plate: "PREC01", code: "PRE-C", type: "camion", equipmentTypeId: "fet-preuso", meterType: "odometer", worksiteId: WS },
    ...["d", "e", "f"].map((letter) => ({ id: `veh-${letter}`, plate: `PRE${letter.toUpperCase()}01`, code: `PRE-${letter.toUpperCase()}`, type: "camion", equipmentTypeId: "fet-preuso", meterType: "odometer", worksiteId: WS })),
  ])
  const template = (id: string, snapshot: unknown, code: string) => testDb.insert(schema.preventionInspectionTemplates).values({
    id, code, versionLabel: "01", name: "Chequeo rápido preuso", kind: "inspection",
    sourceDefinitionCode: code, definitionSnapshot: snapshot as never,
    contentHash: id.padEnd(64, "0").slice(0, 64), status: "approved",
    authorUserId: EXEC, approvedByUserId: EXEC, approvedAt: NOW, createdAt: NOW, updatedAt: NOW,
  })
  await template(TEMPLATE, CHEQUEO_RAPIDO_PREUSO, "chequeo_rapido_preuso")
  await template(TEMPLATE_ACTA, {
    ...CHEQUEO_RAPIDO_PREUSO,
    closingAct: { title: "Cierre", resultOptions: [{ value: "apto", label: "Apto" }, { value: "no_operar", label: "No operar" }], signatureRoles: ["supervisor_turno"] },
  }, "preuso_con_acta")
  await template("tpl-preuso-dos", {
    ...CHEQUEO_RAPIDO_PREUSO,
    closingAct: { title: "Cierre", resultOptions: [{ value: "apto", label: "Apto" }, { value: "no_operar", label: "No operar" }], signatureRoles: ["supervisor_turno", "prevencionista"] },
  }, "preuso_dos_firmas")
  await testDb.insert(schema.preventionEvidenceUploads).values([
    { path: SCAN, domain: "signature", uploadedByUserId: BOSS, sha256: "b".repeat(64), sizeBytes: 5000, mimeType: "application/pdf", createdAt: NOW },
    { path: SCAN_ACTA, domain: "signature", uploadedByUserId: EXEC, sha256: "c".repeat(64), sizeBytes: 5000, mimeType: "application/pdf", createdAt: NOW },
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ path: `storage/signature-evidence/extra${n}ABC123.pdf`, domain: "signature" as const, uploadedByUserId: n === 2 ? BOSS : n === 4 ? BOSS2 : EXEC, sha256: String(n).repeat(64), sizeBytes: 5000, mimeType: "application/pdf", createdAt: NOW })),
  ])
})

beforeEach(() => createNotifications.mockClear())
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

describe("CTL-03 · el chequeo rápido sólo se hace sobre un equipo", () => {
  it("rechaza crear la inspección sin equipo", async () => {
    await expect(createInspectionRun({ templateId: TEMPLATE, worksiteId: WS }, execAccess)).rejects.toThrow(/equipo/i)
  })
})

describe("CTL-02 · una falla vital deja el equipo en «No operar»", () => {
  it("un chequeo conforme no abre ningún paro", async () => {
    const run = await runFor("veh-c")
    await complete(run.id, allOk)
    expect(await getOpenEquipmentHold("veh-c")).toBeNull()
  })

  it("un ítem de criticidad grave en «No cumple» abre hallazgo pero no detiene el equipo", async () => {
    const run = await runFor("veh-c")
    await complete(run.id, answersWith(["extintor"]))
    expect(await getOpenEquipmentHold("veh-c")).toBeNull()
  })

  it("una falla vital abre un solo paro con el hallazgo de origen, y avisa una vez", async () => {
    const run = await runFor("veh-a")
    const done = await complete(run.id, answersWith(["frenos"]))
    expect(done.equipmentHold?.vehicleId).toBe("veh-a")

    const hold = await getOpenEquipmentHold("veh-a")
    expect(hold).toMatchObject({ source: "inspection_finding", worksiteId: WS, heldByUserId: EXEC })
    const [finding] = await testDb.select().from(schema.preventionInspectionFindings).where(eq(schema.preventionInspectionFindings.runId, run.id))
    expect(hold?.sourceRef).toBe(finding?.id)
    expect(hold?.reason).toMatch(/Frenos/)

    const noOperarCalls = createNotifications.mock.calls.filter(([, input]) => String((input as { title: string }).title).startsWith("NO OPERAR"))
    expect(noOperarCalls).toHaveLength(1)
    expect((noOperarCalls[0]![1] as { dedupeKey: string }).dedupeKey).toBe(`equipment-hold:${hold!.id}`)
    // Tiene falla crítica sin CAPA: no se cierra sola, queda esperando revisión.
    const detail = await getInspectionRunDetail(run.id, execAccess)
    expect(detail?.equipmentHold?.hold.id).toBe(hold!.id)
    expect(detail?.equipmentHold?.runCode).toBe(run.code)
  })

  it("T3-10: con holdPolicy finding_only el hallazgo queda pero no hay paro ni aviso de paro", async () => {
    const run = await runFor("veh-d")
    const detail = await getInspectionRunDetail(run.id, execAccess)
    createNotifications.mockClear()
    const done = await completeInspectionRun(
      { runId: run.id, expectedVersion: detail!.run.version, answers: answersWith(["frenos"]) },
      execAccess,
      { holdPolicy: "finding_only" },
    )
    expect(done.equipmentHold).toBeNull()
    expect(await getOpenEquipmentHold("veh-d")).toBeNull()
    expect(await testDb.select().from(schema.preventionEquipmentHolds).where(eq(schema.preventionEquipmentHolds.vehicleId, "veh-d"))).toHaveLength(0)
    const findings = await testDb.select().from(schema.preventionInspectionFindings).where(eq(schema.preventionInspectionFindings.runId, run.id))
    expect(findings.length).toBeGreaterThan(0)
    const titles = createNotifications.mock.calls.map(([, input]) => String((input as { title: string }).title))
    expect(titles.some((title) => title.startsWith("NO OPERAR"))).toBe(false)
  })

  it("una segunda falla vital del mismo equipo se suma al mismo paro y no vuelve a avisar", async () => {
    const before = await testDb.select().from(schema.preventionEquipmentHolds).where(eq(schema.preventionEquipmentHolds.vehicleId, "veh-a"))
    createNotifications.mockClear()
    const run = await runFor("veh-a")
    const done = await complete(run.id, answersWith(["direccion"]))
    expect(done.equipmentHold).toBeNull()
    const after = await testDb.select().from(schema.preventionEquipmentHolds).where(eq(schema.preventionEquipmentHolds.vehicleId, "veh-a"))
    expect(after).toHaveLength(before.length)
    expect(after.filter((row) => row.releasedAt === null)).toHaveLength(1)
    // Sólo el aviso común de «pendiente de revisión»: el del paro ya salió con la primera falla.
    const titles = createNotifications.mock.calls.map(([, input]) => String((input as { title: string }).title))
    expect(titles.some((title) => title.startsWith("NO OPERAR"))).toBe(false)
  })

  it("derivar la CAPA del hallazgo crítico no repite el aviso «falla crítica»: ya salió al detener el equipo", async () => {
    const run = await runFor("veh-b")
    await complete(run.id, answersWith(["neumaticos"]))
    expect(await getOpenEquipmentHold("veh-b")).not.toBeNull()
    createNotifications.mockClear()

    const [finding] = await testDb.select().from(schema.preventionInspectionFindings).where(eq(schema.preventionInspectionFindings.runId, run.id))
    const result = await createFindingCapa({
      findingId: finding!.id, actionDescription: "Cambiar el neumático y revisar los pernos.", responsibleUserId: EXEC,
    }, execAccess)
    expect(result.capaId).toBeTruthy()
    const titles = createNotifications.mock.calls.map(([, input]) => (input as { title: string }).title)
    expect(titles).not.toContain("Equipo con falla crítica")
  })

  it("la franja de la lista muestra los equipos detenidos del alcance, y no los de otra faena", async () => {
    const rows = await listOpenEquipmentHolds(SCOPE)
    expect(rows.map((row) => row.hold.vehicleId).sort()).toEqual(["veh-a", "veh-b"])
    expect(rows.find((row) => row.hold.vehicleId === "veh-a")?.vehicleLabel).toContain("PRE-A")
    expect(await listOpenEquipmentHolds({ mode: "some", ids: ["otra-faena"] } as WorksiteScope)).toEqual([])
    expect(await listOpenEquipmentHolds({ mode: "none", ids: [] } as WorksiteScope)).toEqual([])
  })
})

describe("CTL-02 · liberación con firma", () => {
  const sign = { method: "papel" as const, signerName: "Prevencionista", paperEvidencePath: SCAN }

  it("sin permiso de ejecutar ni de revisar no se libera", async () => {
    const hold = (await getOpenEquipmentHold("veh-a"))!
    await expect(releaseEquipmentHoldWithSignature({ holdId: hold.id, releaseNote: "Frenos cambiados y probados", signature: sign }, { userId: BOSS, scope: SCOPE, permissions: [] }))
      .rejects.toThrow(/permiso/)
  })

  it("exige la nota y no sale de la faena del alcance", async () => {
    const hold = (await getOpenEquipmentHold("veh-a"))!
    await expect(releaseEquipmentHoldWithSignature({ holdId: hold.id, releaseNote: "ok", signature: sign }, reviewAccess)).rejects.toThrow(/al menos 5/)
    await expect(releaseEquipmentHoldWithSignature({ holdId: hold.id, releaseNote: "Frenos cambiados y probados", signature: sign }, { ...reviewAccess, scope: { mode: "some", ids: ["otra"] } as WorksiteScope }))
      .rejects.toThrow(/alcance/)
    expect(await getOpenEquipmentHold("veh-a")).not.toBeNull()
  })

  it("libera con nota y firma en la misma transacción y deja la constancia", async () => {
    const hold = (await getOpenEquipmentHold("veh-a"))!
    const released = await releaseEquipmentHoldWithSignature({ holdId: hold.id, releaseNote: "Frenos cambiados y probados", signature: sign }, reviewAccess)
    expect(released.hold).toMatchObject({ releasedByUserId: BOSS, releaseNote: "Frenos cambiados y probados" })
    expect(released.hold.releasedAt).toBeTruthy()
    expect(await getOpenEquipmentHold("veh-a")).toBeNull()

    const signatures = await testDb.select().from(schema.preventionSignatures)
      .where(and(eq(schema.preventionSignatures.subjectType, "equipment_release"), eq(schema.preventionSignatures.subjectId, hold.id), isNull(schema.preventionSignatures.voidedAt)))
    expect(signatures).toHaveLength(1)
    expect(signatures[0]).toMatchObject({ method: "papel", paperEvidencePath: SCAN, worksiteId: WS, capturedByUserId: BOSS })

    await expect(releaseEquipmentHoldWithSignature({ holdId: hold.id, releaseNote: "Otra vez la libero", signature: sign }, reviewAccess)).rejects.toThrow(/ya fue liberado/)
  })

  it("si la firma falla, el paro NO queda liberado (una sola transacción)", async () => {
    const hold = (await getOpenEquipmentHold("veh-b"))!
    await expect(releaseEquipmentHoldWithSignature({
      holdId: hold.id, releaseNote: "Neumático cambiado y probado",
      signature: { method: "papel", signerName: "Prevencionista", paperEvidencePath: "storage/signature-evidence/noexiste.pdf" },
    }, reviewAccess)).rejects.toThrow()
    expect(await getOpenEquipmentHold("veh-b")).not.toBeNull()
  })
})

describe("CTL-20 · las firmas del acta de cierre", () => {
  const capture = { method: "papel" as const, signerName: "Supervisor de turno", paperEvidencePath: SCAN_ACTA }

  it("guarda la firma capturada en prevention_signatures y el nombre en el acta", async () => {
    const run = await runFor("veh-c", TEMPLATE_ACTA)
    await complete(run.id, allOk, { result: "apto", signatures: [{ role: "supervisor_turno", name: "Supervisor de turno", capture }] })

    const rows = await testDb.select().from(schema.preventionSignatures)
      .where(and(eq(schema.preventionSignatures.subjectType, "inspection_close"), like(schema.preventionSignatures.subjectId, `${run.id}:%`)))
    expect(rows).toHaveLength(1)
    // El rol de la base es el más cercano; el del acta queda en el `subject_id`.
    expect(rows[0]).toMatchObject({ subjectId: `${run.id}:supervisor_turno`, role: "supervisor", method: "papel", paperEvidencePath: SCAN_ACTA, worksiteId: WS })

    const detail = await getInspectionRunDetail(run.id, execAccess)
    expect(detail?.run.closingSignatures?.[0]).toMatchObject({ role: "supervisor_turno", name: "Supervisor de turno" })
    expect(detail?.closingSignatureRecords).toHaveLength(1)
    expect(detail?.closingSignatureRecords[0]?.role).toBe("supervisor_turno")
  })

  it("un acta con sólo el nombre sigue siendo válida: queda sin captura (acta anterior)", async () => {
    const run = await runFor("veh-c", TEMPLATE_ACTA)
    await complete(run.id, allOk, { result: "apto", signatures: [{ role: "supervisor_turno", name: "Nombre tipeado" }] })
    const detail = await getInspectionRunDetail(run.id, execAccess)
    expect(detail?.run.closingSignatures?.[0]?.name).toBe("Nombre tipeado")
    expect(detail?.closingSignatureRecords).toHaveLength(0)
  })

  it("una firma sin la subida previa se rechaza y no cierra la inspección", async () => {
    const run = await runFor("veh-c", TEMPLATE_ACTA)
    await expect(complete(run.id, allOk, {
      result: "apto",
      signatures: [{ role: "supervisor_turno", name: "Supervisor", capture: { method: "papel", signerName: "Supervisor", paperEvidencePath: "storage/signature-evidence/falsa.pdf" } }],
    })).rejects.toThrow()
    const detail = await getInspectionRunDetail(run.id, execAccess)
    expect(["planned", "in_progress"]).toContain(detail?.run.status)
  })
})



/** Una OT correctiva ligada al hallazgo de origen del paro, en el estado pedido. */
async function insertWorkOrder(vehicleId: string, findingId: string, status: "solicitada" | "cerrada") {
  const closed = status === "cerrada"
  await testDb.insert(schema.mantWorkOrders).values({
    id: `ot-${vehicleId}-${status}`, folio: `OT-${vehicleId}-${status}`, vehicleId, worksiteId: WS,
    equipmentSnapshot: {} as never, repair: true, repairDescription: "Reparar frenos del equipo", requestDate: "2026-12-09",
    requestedByUserId: EXEC, requesterName: "Supervisor", status, inspectionFindingId: findingId,
    ...(closed ? {
      assignedToUserId: EXEC, workshopKind: "interno", workshopEntryAt: NOW, estimatedDeliveryDate: "2026-12-10", startedAt: NOW,
      workshopExitAt: NOW, finishedAt: NOW, receivedAt: NOW, receivedByUserId: EXEC, receivedRecordedAt: NOW, receiverName: "Recibe",
      faenaReceivedAt: NOW, faenaReceivedByUserId: EXEC, faenaReceiverName: "Recibe", closedAt: NOW,
    } : {}),
  })
}

describe("Revisión T3 · liberar «No operar» exige una condición real", () => {
  const sign = (n: number) => ({ method: "papel" as const, signerName: "Quien libera", paperEvidencePath: `storage/signature-evidence/extra${n}ABC123.pdf` })

  async function holdOf(vehicleId: string, failing = ["frenos"]) {
    const run = await runFor(vehicleId)
    await complete(run.id, answersWith(failing))
    const hold = (await getOpenEquipmentHold(vehicleId))!
    return { run, hold }
  }

  it("quien abrió el paro no puede liberarlo al instante, aunque no haya OT", async () => {
    const { hold } = await holdOf("veh-d")
    await expect(releaseEquipmentHoldWithSignature({ holdId: hold.id, releaseNote: "Ya está arreglado, lo libero", signature: sign(1) }, execAccess))
      .rejects.toThrow(/abrió el paro/)
    expect(await getOpenEquipmentHold("veh-d")).not.toBeNull()
  })

  it("otra persona que sólo ejecuta tampoco, mientras no exista una OT correctiva cerrada", async () => {
    const hold = (await getOpenEquipmentHold("veh-d"))!
    await expect(releaseEquipmentHoldWithSignature({ holdId: hold.id, releaseNote: "Ya está arreglado, lo libero", signature: sign(1) }, exec2Access))
      .rejects.toThrow(/sólo quien revisa/)
    expect(await getOpenEquipmentHold("veh-d")).not.toBeNull()
  })

  it("con una OT abierta: ejecutar no alcanza; revisar exige el override y una nota de 10 caracteres", async () => {
    const hold = (await getOpenEquipmentHold("veh-d"))!
    await insertWorkOrder("veh-d", hold.sourceRef!, "solicitada")
    const base = { holdId: hold.id, signature: sign(2) }
    await expect(releaseEquipmentHoldWithSignature({ ...base, releaseNote: "Ya está arreglado, lo libero" }, exec2Access)).rejects.toThrow(/sigue abierta: sólo quien revisa/)
    await expect(releaseEquipmentHoldWithSignature({ ...base, releaseNote: "Ya está arreglado, lo libero" }, reviewAccess)).rejects.toThrow(/marca que lo haces/)
    await expect(releaseEquipmentHoldWithSignature({ ...base, releaseNote: "Corto ok", overrideOpenWorkOrder: true }, reviewAccess)).rejects.toThrow(/al menos 10/)
    expect(await getOpenEquipmentHold("veh-d")).not.toBeNull()

    const released = await releaseEquipmentHoldWithSignature({ ...base, releaseNote: "Reparación terminada en terreno", overrideOpenWorkOrder: true }, reviewAccess)
    expect(released.hold.releasedByUserId).toBe(BOSS)
    expect(await getOpenEquipmentHold("veh-d")).toBeNull()
  })

  it("la liberación deja auditoría con quién, la nota y si pasó por encima de la OT", async () => {
    const hold = (await testDb.select().from(schema.preventionEquipmentHolds).where(eq(schema.preventionEquipmentHolds.vehicleId, "veh-d")))[0]!
    const [row] = await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "equipment_hold"), eq(schema.auditLog.entityId, hold.id)))
    expect(row).toMatchObject({ userId: BOSS, action: "status_change", worksiteId: WS, reason: "Reparación terminada en terreno" })
    expect(JSON.parse(row!.newState!)).toMatchObject({ released: true, overrodeOpenWorkOrder: true, repairedByClosedWorkOrder: false })
  })

  it("con la OT correctiva cerrada, quien sólo ejecuta (aunque haya abierto el paro) puede liberar", async () => {
    const { hold } = await holdOf("veh-e")
    await insertWorkOrder("veh-e", hold.sourceRef!, "cerrada")
    const released = await releaseEquipmentHoldWithSignature({ holdId: hold.id, releaseNote: "Frenos cambiados, OT cerrada", signature: sign(3) }, execAccess)
    expect(released.hold.releasedByUserId).toBe(EXEC)
    const [row] = await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "equipment_hold"), eq(schema.auditLog.entityId, hold.id)))
    expect(JSON.parse(row!.newState!)).toMatchObject({ repairedByClosedWorkOrder: true })
  })

  it("un paro manual o por riesgo inminente sólo lo libera quien revisa, y una persona distinta de quien lo abrió", async () => {
    const [manual] = await testDb.insert(schema.preventionEquipmentHolds).values({
      id: "hold-manual", vehicleId: "veh-f", worksiteId: WS, source: "manual", sourceRef: null,
      reason: "Fuga de aceite detectada en terreno", heldAt: NOW, heldByUserId: BOSS,
    }).returning()
    const base = { holdId: manual!.id, releaseNote: "Fuga reparada y probada", signature: sign(4) }
    await expect(releaseEquipmentHoldWithSignature(base, exec2Access)).rejects.toThrow(/sólo quien revisa/)
    await expect(releaseEquipmentHoldWithSignature(base, reviewAccess)).rejects.toThrow(/abrió el paro/)
    const released = await releaseEquipmentHoldWithSignature(base, { ...reviewAccess, userId: BOSS2 })
    expect(released.hold.releasedByUserId).toBe(BOSS2)
  })
})

describe("Revisión T3 · el vínculo del paro con su hallazgo sobrevive a reabrir y volver a cerrar", () => {
  it("el paro sigue apuntando a un hallazgo vigente de la inspección y conserva la guarda de OT", async () => {
    const run = await runFor("veh-f")
    await complete(run.id, answersWith(["frenos"]))
    const before = (await getOpenEquipmentHold("veh-f"))!
    const reviewer = reviewAccess
    await transitionInspectionRun({ runId: run.id, expectedVersion: (await getInspectionRunDetail(run.id, execAccess))!.run.version, toStatus: "in_progress", reason: "Corregir una respuesta del chequeo." }, reviewer)
    await complete(run.id, answersWith(["frenos"]))

    const after = (await getOpenEquipmentHold("veh-f"))!
    expect(after.id).toBe(before.id)
    expect(after.sourceRef).not.toBe(before.sourceRef)
    const findings = await testDb.select().from(schema.preventionInspectionFindings).where(eq(schema.preventionInspectionFindings.runId, run.id))
    expect(findings.map((row) => row.id)).toContain(after.sourceRef)
    const detail = await getInspectionRunDetail(run.id, execAccess)
    expect(detail?.equipmentHold?.runCode).toBe(run.code)

    await insertWorkOrder("veh-f", after.sourceRef!, "solicitada")
    expect((await listOpenCorrectiveWorkOrders(after)).map((row) => row.folio)).toEqual(["OT-veh-f-solicitada"])
  })
})

describe("Revisión T3 · re-cerrar el acta no anula las firmas de los roles que no se firmaron de nuevo", () => {
  const cap = (n: number, name: string) => ({ method: "papel" as const, signerName: name, paperEvidencePath: `storage/signature-evidence/extra${n}ABC123.pdf` })
  const voided = async (runId: string) => (await testDb.select().from(schema.preventionSignatures)
    .where(and(eq(schema.preventionSignatures.subjectType, "inspection_close"), like(schema.preventionSignatures.subjectId, `${runId}:%`), isNull(schema.preventionSignatures.voidedAt))))
    .map((row) => row.subjectId.split(":")[1]).sort()

  it("sólo se reemplaza la firma del rol que trae captura nueva", async () => {
    const run = await runFor("veh-c", "tpl-preuso-dos")
    await complete(run.id, allOk, { result: "apto", signatures: [
      { role: "supervisor_turno", name: "Supervisor", capture: cap(7, "Supervisor") },
      { role: "prevencionista", name: "Prevencionista", capture: cap(8, "Prevencionista") },
    ] })
    expect(await voided(run.id)).toEqual(["prevencionista", "supervisor_turno"])

    const version = (await getInspectionRunDetail(run.id, execAccess))!.run.version
    await transitionInspectionRun({ runId: run.id, expectedVersion: version, toStatus: "in_progress", reason: "Corregir el acta." }, reviewAccess)
    await complete(run.id, allOk, { result: "apto", signatures: [
      { role: "supervisor_turno", name: "Supervisor", capture: cap(9, "Supervisor") },
      { role: "prevencionista", name: "Prevencionista" },
    ] })
    const active = await testDb.select().from(schema.preventionSignatures)
      .where(and(eq(schema.preventionSignatures.subjectType, "inspection_close"), like(schema.preventionSignatures.subjectId, `${run.id}:%`), isNull(schema.preventionSignatures.voidedAt)))
    expect(active.map((row) => row.subjectId.split(":")[1]).sort()).toEqual(["prevencionista", "supervisor_turno"])
    expect(active.find((row) => row.subjectId.endsWith(":prevencionista"))?.paperEvidencePath).toContain("extra8")
    expect(active.find((row) => row.subjectId.endsWith(":supervisor_turno"))?.paperEvidencePath).toContain("extra9")
  })
})
