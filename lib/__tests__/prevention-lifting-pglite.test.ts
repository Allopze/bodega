/**
 * Izaje (Tanda 3, CTL-01): plan de izaje por permiso, accesorios con certificado
 * y la compuerta de habilitación (`assertLiftingPlanReady`).
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))

const service = await import("@/lib/services/prevention-lifting")

const WS = "ws-liftt"
const WS_OTRA = "ws-liftt-otra"
const ALL: WorksiteScope = { mode: "all", ids: [] }
const SOLO_WS: WorksiteScope = { mode: "some", ids: [WS] }
const MANAGE = ["prevention:lifting:manage"]
const ADMIN = { userId: "u-liftt", scope: ALL, permissions: MANAGE }
const SIN_PERMISO = { userId: "u-liftt", scope: ALL, permissions: ["prevention:permits:view"] }
const FUERA_DE_ALCANCE = { userId: "u-liftt", scope: { mode: "some", ids: [WS_OTRA] } as WorksiteScope, permissions: MANAGE }

const FUTURO = "2099-12-31"
const PASADO = "2020-01-31"

let evidenceSeq = 0
async function subirCertificado(worksiteUserId = ADMIN.userId) {
  evidenceSeq += 1
  const certPath = `storage/lifting-evidence/cert-${evidenceSeq}.pdf`
  await testDb.insert(schema.preventionEvidenceUploads).values({
    path: certPath, domain: "lifting", uploadedByUserId: worksiteUserId, worksiteId: null,
    sha256: "a".repeat(64), sizeBytes: 100, mimeType: "application/pdf", createdAt: new Date().toISOString(),
  })
  return certPath
}

async function nuevoAccesorio(identifier: string, over: { worksiteId?: string; expiresOn?: string } = {}) {
  const certificatePath = await subirCertificado()
  return service.createLiftingAccessory({
    worksiteId: over.worksiteId ?? WS, kind: "eslinga", identifier, description: null,
    workingLoadLimitKg: 3000, certificatePath, certificateExpiresOn: over.expiresOn ?? FUTURO,
  }, ADMIN)
}

let permitSeq = 0
async function nuevoPermiso(over: { categoria?: string; estado?: string; worksiteId?: string } = {}) {
  permitSeq += 1
  const id = `pt-liftt-${permitSeq}`
  await testDb.insert(schema.preventionWorkPermits).values({
    id, code: `PT-LIFTT-${permitSeq}`,
    permitTypeId: over.categoria === "otro" ? "ty-liftt-otro" : "ty-liftt-izaje",
    worksiteId: over.worksiteId ?? WS,
    taskDescription: "Izaje de estructura metálica", location: "Patio",
    supervisorUserId: ADMIN.userId, requestedByUserId: ADMIN.userId,
    plannedStartAt: new Date(Date.now() + 3600_000).toISOString(), plannedEndAt: new Date(Date.now() + 9 * 3600_000).toISOString(),
    status: over.estado ?? "draft",
  })
  return id
}

const planInput = (permitId: string, over: Record<string, unknown> = {}) => ({
  permitId, craneDescription: "Grúa móvil 25 t", craneIdentifier: null,
  loadWeightKg: 4000, riggingWeightKg: 200, radiusM: 8, configuration: "Pluma 20 m, contrapeso completo, estabilizadores extendidos",
  chartCapacityKg: 6000, maxWindKmh: 30, hasAnemometer: true, powerLinesNearby: false, powerLineClearanceM: null,
  operatorWorkerId: "wk-liftt-op", riggerWorkerId: "wk-liftt-rig", signalerWorkerId: null, accessoryIds: [] as string[], notes: null,
  ...over,
}) as Parameters<typeof service.saveLiftingPlan>[0]

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.worksites).values([
    { id: WS, name: "Faena Izaje", code: "LIFTT", isActive: true },
    { id: WS_OTRA, name: "Faena Otra", code: "LIFTT2", isActive: true },
  ])
  await testDb.insert(schema.users).values({ id: ADMIN.userId, name: "Prevención", email: "izaje@liftt.cl", hashedPassword: "x", isActive: true })
  await testDb.insert(schema.workers).values([
    { id: "wk-liftt-op", rut: "11111111-1", firstName: "Omar", lastName: "Operador", position: "Operador de grúa", worksiteId: WS },
    { id: "wk-liftt-rig", rut: "22222222-2", firstName: "Rita", lastName: "Rigger", position: "Rigger", worksiteId: WS },
    { id: "wk-liftt-otra", rut: "33333333-3", firstName: "Otto", lastName: "Otra", position: "Operador", worksiteId: WS_OTRA },
  ])
  await testDb.insert(schema.preventionPermitTypes).values([
    { id: "ty-liftt-izaje", code: "IZAJE-LIFTT", name: "Izaje", legalBasis: "Art. 184 CT y art. 10 DS 44.", category: "izaje", createdByUserId: ADMIN.userId },
    { id: "ty-liftt-otro", code: "OTRO-LIFTT", name: "Otro trabajo", legalBasis: "Art. 184 CT y art. 10 DS 44.", category: "otro", createdByUserId: ADMIN.userId },
  ])
})

describe("compuerta de habilitación", () => {
  it("sin plan no habilita y dice que falta el plan", async () => {
    const permitId = await nuevoPermiso()
    expect(await service.getLiftingPlanGaps(permitId)).toEqual(["falta el plan de izaje"])
    await expect(service.assertLiftingPlanReady(permitId)).rejects.toBeInstanceOf(service.LiftingPlanIncompleteError)
    await expect(service.assertLiftingPlanReady(permitId)).rejects.toMatchObject({ gaps: ["falta el plan de izaje"] })
  })

  it("con plan completo, operador, rigger y accesorio vigente habilita", async () => {
    const permitId = await nuevoPermiso()
    const { id: accessoryId } = await nuevoAccesorio("ES-OK-1")
    const result = await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [accessoryId] }), ADMIN)
    expect(result.created).toBe(true)
    expect(await service.getLiftingPlanGaps(permitId)).toEqual([])
    await expect(service.assertLiftingPlanReady(permitId)).resolves.toBeUndefined()
  })

  it("sobre el 100 % de la tabla es bloqueo", async () => {
    const permitId = await nuevoPermiso()
    await service.saveLiftingPlan(planInput(permitId, { loadWeightKg: 5900, riggingWeightKg: 300 }), ADMIN)
    expect(await service.getLiftingPlanGaps(permitId)).toEqual(["la carga supera la capacidad de la tabla (103.3 %)", "falta al menos un accesorio de izaje vigente"])
  })

  it("sin operador o sin rigger no habilita", async () => {
    const permitId = await nuevoPermiso()
    await service.saveLiftingPlan(planInput(permitId, { operatorWorkerId: null, riggerWorkerId: null }), ADMIN)
    expect(await service.getLiftingPlanGaps(permitId)).toEqual(["falta el operador de la grúa", "falta el rigger", "falta al menos un accesorio de izaje vigente"])
  })

  it("un accesorio del plan que se vence después bloquea el permiso", async () => {
    const permitId = await nuevoPermiso()
    const { id: accessoryId } = await nuevoAccesorio("ES-VENCE-1")
    await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [accessoryId] }), ADMIN)
    expect(await service.getLiftingPlanGaps(permitId)).toEqual([])
    await testDb.update(schema.preventionLiftingAccessories).set({ certificateExpiresOn: PASADO }).where(eq(schema.preventionLiftingAccessories.id, accessoryId))
    expect(await service.getLiftingPlanGaps(permitId)).toEqual(["el accesorio ES-VENCE-1 tiene el certificado vencido"])
  })
})

describe("compuerta dentro de la transacción (T3-4)", () => {
  it("un accesorio retirado hace fallar la compuerta con lock y la transacción se revierte", async () => {
    const permitId = await nuevoPermiso()
    const { id: accessoryId } = await nuevoAccesorio("ES-TX-1")
    await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [accessoryId] }), ADMIN)
    await expect(testDb.transaction((tx) => service.assertLiftingPlanReady(permitId, tx, { lock: true }))).resolves.toBeUndefined()

    await service.retireLiftingAccessory({ accessoryId, reason: "Fin de vida útil" }, ADMIN)
    await expect(testDb.transaction(async (tx) => {
      await service.assertLiftingPlanReady(permitId, tx, { lock: true })
    })).rejects.toBeInstanceOf(service.LiftingPlanIncompleteError)
    expect(await service.getLiftingPlanGaps(permitId)).toEqual(
      expect.arrayContaining([expect.stringContaining("ES-TX-1")]),
    )
  })
})

describe("plan de izaje", () => {
  it("actualiza el plan existente, sube la versión y reemplaza los accesorios", async () => {
    const permitId = await nuevoPermiso()
    const a = await nuevoAccesorio("ES-UPD-A")
    const b = await nuevoAccesorio("ES-UPD-B")
    const first = await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [a.id] }), ADMIN)
    const second = await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [b.id], radiusM: 10 }), ADMIN)
    expect(second.created).toBe(false)
    expect(second.planId).toBe(first.planId)
    const plan = await service.getLiftingPlanForPermit(permitId)
    expect(plan?.version).toBe(2)
    expect(plan?.radiusM).toBe(10)
    const linked = await service.getLiftingPlanAccessories(first.planId)
    expect(linked.map((row) => row.identifier)).toEqual(["ES-UPD-B"])
  })

  it("no deja elegir un accesorio vencido, fuera de servicio o de otra faena", async () => {
    const permitId = await nuevoPermiso()
    const vencido = await nuevoAccesorio("ES-ELIG-V", { expiresOn: PASADO })
    await expect(service.saveLiftingPlan(planInput(permitId, { accessoryIds: [vencido.id] }), ADMIN)).rejects.toThrow(/certificado vencido: no se puede elegir/)

    const fuera = await nuevoAccesorio("ES-ELIG-F")
    await service.recordLiftingInspection({ accessoryId: fuera.id, inspectedOn: "2026-01-10", result: "rechazado", notes: "Cable cortado" }, ADMIN)
    await expect(service.saveLiftingPlan(planInput(permitId, { accessoryIds: [fuera.id] }), ADMIN)).rejects.toThrow(/fuera de servicio: no se puede elegir/)

    const otraFaena = await nuevoAccesorio("ES-ELIG-O", { worksiteId: WS_OTRA })
    await expect(service.saveLiftingPlan(planInput(permitId, { accessoryIds: [otraFaena.id] }), ADMIN)).rejects.toThrow(/es de otra faena/)
    expect(await service.getLiftingPlanForPermit(permitId)).toBeNull()
  })

  it("operador, rigger y señalero deben ser de la dotación de la faena del permiso", async () => {
    const permitId = await nuevoPermiso()
    await expect(service.saveLiftingPlan(planInput(permitId, { operatorWorkerId: "wk-liftt-otra" }), ADMIN)).rejects.toThrow(/dotación de la faena del permiso/)
  })

  it("sólo un permiso de izaje, no habilitado, y con permiso de administrar", async () => {
    const otro = await nuevoPermiso({ categoria: "otro" })
    await expect(service.saveLiftingPlan(planInput(otro), ADMIN)).rejects.toThrow(/no es de izaje/)

    const activo = await nuevoPermiso({ estado: "active" })
    await expect(service.saveLiftingPlan(planInput(activo), ADMIN)).rejects.toThrow(/solo lectura/)

    const normal = await nuevoPermiso()
    await expect(service.saveLiftingPlan(planInput(normal), SIN_PERMISO)).rejects.toThrow(/No tienes permiso/)
    await expect(service.saveLiftingPlan(planInput(normal), FUERA_DE_ALCANCE)).rejects.toThrow(/no encontrado o fuera de alcance/)
  })

  it("con líneas eléctricas cerca la distancia es obligatoria", async () => {
    const permitId = await nuevoPermiso()
    await expect(service.saveLiftingPlan(planInput(permitId, { powerLinesNearby: true }), ADMIN)).rejects.toThrow()
    await service.saveLiftingPlan(planInput(permitId, { powerLinesNearby: true, powerLineClearanceM: 5 }), ADMIN)
    expect((await service.getLiftingPlanForPermit(permitId))?.powerLineClearanceM).toBe(5)
  })
})

describe("accesorios", () => {
  it("exige que el certificado sea un archivo subido y no repite la identificación", async () => {
    await expect(service.createLiftingAccessory({
      worksiteId: WS, kind: "grillete", identifier: "GR-INV", description: null, workingLoadLimitKg: 2000,
      certificatePath: "storage/lifting-evidence/inventado.pdf", certificateExpiresOn: FUTURO,
    }, ADMIN)).rejects.toThrow(/archivo subido a la plataforma/)

    await nuevoAccesorio("DUP-01")
    await expect(nuevoAccesorio("dup-01")).rejects.toThrow()
  })

  it("una inspección rechazada lo deja fuera de servicio; una conforme lo repone", async () => {
    const { id } = await nuevoAccesorio("ES-INSP-1")
    const rechazo = await service.recordLiftingInspection({ accessoryId: id, inspectedOn: "2026-02-01", result: "rechazado", notes: "Costura abierta" }, ADMIN)
    expect(rechazo.status).toBe("fuera_de_servicio")
    const [row] = await testDb.select().from(schema.preventionLiftingAccessories).where(eq(schema.preventionLiftingAccessories.id, id))
    expect(row?.status).toBe("fuera_de_servicio")
    const repuesto = await service.recordLiftingInspection({ accessoryId: id, inspectedOn: "2026-02-10", result: "conforme", notes: null }, ADMIN)
    expect(repuesto.status).toBe("operativo")
    const [inspections] = [await testDb.select().from(schema.preventionLiftingAccessoryInspections).where(eq(schema.preventionLiftingAccessoryInspections.accessoryId, id))]
    expect(inspections).toHaveLength(2)
  })

  it("una inspección con fecha futura o sin observaciones (si no es conforme) se rechaza", async () => {
    const { id } = await nuevoAccesorio("ES-INSP-2")
    await expect(service.recordLiftingInspection({ accessoryId: id, inspectedOn: "2099-01-01", result: "conforme", notes: null }, ADMIN)).rejects.toThrow(/futura/)
    await expect(service.recordLiftingInspection({ accessoryId: id, inspectedOn: "2026-02-01", result: "observado", notes: "" }, ADMIN)).rejects.toThrow()
  })

  it("dar de baja es definitivo y renovar el certificado actualiza archivo y fecha", async () => {
    const { id } = await nuevoAccesorio("ES-BAJA-1", { expiresOn: PASADO })
    const nuevoPath = await subirCertificado()
    await service.renewLiftingCertificate({ accessoryId: id, certificatePath: nuevoPath, certificateExpiresOn: FUTURO }, ADMIN)
    const [renovado] = await testDb.select().from(schema.preventionLiftingAccessories).where(eq(schema.preventionLiftingAccessories.id, id))
    expect(renovado?.certificatePath).toBe(nuevoPath)
    expect(renovado?.certificateExpiresOn).toBe(FUTURO)

    await service.retireLiftingAccessory({ accessoryId: id, reason: "Fin de vida útil" }, ADMIN)
    await expect(service.recordLiftingInspection({ accessoryId: id, inspectedOn: "2026-02-01", result: "conforme", notes: null }, ADMIN)).rejects.toThrow(/dado de baja/)
  })

  it("el catálogo respeta el alcance de faena y resume vencidos y por vencer", async () => {
    await nuevoAccesorio("ES-ALC-OTRA", { worksiteId: WS_OTRA })
    const propios = await service.listLiftingAccessories(SOLO_WS)
    expect(propios.length).toBeGreaterThan(0)
    expect(propios.every((row) => row.worksiteId === WS)).toBe(true)
    const todos = await service.listLiftingAccessories(ALL)
    expect(todos.some((row) => row.identifier === "ES-ALC-OTRA")).toBe(true)
    expect(await service.listLiftingAccessories({ mode: "none", ids: [] })).toEqual([])

    expect(service.summarizeAccessoryCertificates([
      { status: "operativo", certificateExpiresOn: "2026-12-01" },
      { status: "operativo", certificateExpiresOn: "2026-12-20" },
      { status: "operativo", certificateExpiresOn: "2027-12-20" },
      { status: "dado_de_baja", certificateExpiresOn: "2026-01-01" },
    ], "2026-12-09")).toEqual({ expired: 1, expiring: 1 })
  })

  it("encuentra el accesorio por la ruta exacta de su certificado", async () => {
    const { id } = await nuevoAccesorio("ES-RUTA-1")
    const [row] = await testDb.select().from(schema.preventionLiftingAccessories).where(eq(schema.preventionLiftingAccessories.id, id))
    expect((await service.findAccessoryByCertificatePath(row!.certificatePath!))?.id).toBe(id)
    expect(await service.findAccessoryByCertificatePath("storage/lifting-evidence/no-existe.pdf")).toBeNull()
  })
})

describe("certificación de la grúa en la flota", () => {
  it("la encuentra por patente o N° interno y lee el documento vigente", async () => {
    await testDb.insert(schema.fuelEquipmentTypes).values({ id: "et-liftt", slug: "liftt-grua", name: "Grúa", category: "heavy" })
    await testDb.insert(schema.fuelVehicles).values({ id: "veh-liftt", plate: "ABCD12", code: "GR-25", type: "liftt-grua", equipmentTypeId: "et-liftt", worksiteId: WS })
    expect(await service.getCraneCertification("zzzz99")).toBeNull()
    expect(await service.getCraneCertification(null)).toBeNull()
    expect(await service.getCraneCertification("gr-25")).toMatchObject({ vehicleLabel: "GR-25 (ABCD12)", hasDocument: false, expiresOn: null })
    await testDb.insert(schema.fleetVehicleDocuments).values({
      id: "doc-liftt", vehicleId: "veh-liftt", documentType: service.CRANE_CERTIFICATION_DOCUMENT_TYPE,
      fileName: "cert.pdf", filePath: "storage/fleet/cert.pdf", expiresAt: "2027-03-31", status: "current", uploadedBy: ADMIN.userId,
    })
    expect(await service.getCraneCertification("abcd12")).toMatchObject({ hasDocument: true, expiresOn: "2027-03-31" })
    // Un documento anulado no cuenta como certificación.
    await testDb.update(schema.fleetVehicleDocuments)
      .set({ status: "voided", voidedAt: new Date().toISOString(), voidedBy: ADMIN.userId, voidReason: "Cargado por error al equipo" })
      .where(eq(schema.fleetVehicleDocuments.id, "doc-liftt"))
    expect(await service.getCraneCertification("abcd12")).toMatchObject({ hasDocument: false })
  })
})

describe("plan en permisos suspendidos y aprobados; certificación de la grúa", () => {
  it("un permiso suspendido permite corregir el plan (la reactivación vuelve a pasar la compuerta)", async () => {
    const permitId = await nuevoPermiso()
    const { id: bad } = await nuevoAccesorio("ES-SUSP-1")
    const { id: good } = await nuevoAccesorio("ES-SUSP-2")
    await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [bad] }), ADMIN)
    await testDb.update(schema.preventionWorkPermits).set({ status: "suspended" }).where(eq(schema.preventionWorkPermits.id, permitId))
    await testDb.update(schema.preventionLiftingAccessories).set({ certificateExpiresOn: PASADO }).where(eq(schema.preventionLiftingAccessories.id, bad))
    expect(await service.getLiftingPlanGaps(permitId)).toEqual(["el accesorio ES-SUSP-1 tiene el certificado vencido"])
    await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [good] }), ADMIN)
    expect(await service.getLiftingPlanGaps(permitId)).toEqual([])
  })

  it("editar el plan de un permiso aprobado lo devuelve a pendiente de aprobación", async () => {
    const permitId = await nuevoPermiso()
    const { id: accessoryId } = await nuevoAccesorio("ES-APR-1")
    await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [accessoryId] }), ADMIN)
    await testDb.update(schema.preventionWorkPermits).set({ status: "approved", approvedByUserId: ADMIN.userId, approvedAt: new Date().toISOString() }).where(eq(schema.preventionWorkPermits.id, permitId))
    const [before] = await testDb.select().from(schema.preventionWorkPermits).where(eq(schema.preventionWorkPermits.id, permitId))
    const result = await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [accessoryId], loadWeightKg: 4100 }), ADMIN)
    expect(result.revertedToPending).toBe(true)
    const [after] = await testDb.select().from(schema.preventionWorkPermits).where(eq(schema.preventionWorkPermits.id, permitId))
    expect(after).toMatchObject({ status: "pending_approval", approvedByUserId: null, approvedAt: null })
    expect(after!.version).toBe(before!.version + 1)
  })

  it("la certificación vencida de la grúa de la flota bloquea; sin dato no", async () => {
    await testDb.insert(schema.fuelEquipmentTypes).values({ id: "et-liftt-2", slug: "liftt-grua-2", name: "Grúa 2", category: "heavy" })
    await testDb.insert(schema.fuelVehicles).values({ id: "veh-liftt-2", plate: "WXYZ98", code: "GR-30", type: "liftt-grua-2", equipmentTypeId: "et-liftt-2", worksiteId: WS })
    const permitId = await nuevoPermiso()
    const { id: accessoryId } = await nuevoAccesorio("ES-CRN-1")
    await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [accessoryId], craneIdentifier: "WXYZ98" }), ADMIN)
    // Equipo de la flota sin documento: «Verificar» a mano, no bloquea.
    expect(await service.getLiftingPlanGaps(permitId)).toEqual([])
    await testDb.insert(schema.fleetVehicleDocuments).values({
      id: "doc-liftt-2", vehicleId: "veh-liftt-2", documentType: service.CRANE_CERTIFICATION_DOCUMENT_TYPE,
      fileName: "cert.pdf", filePath: "storage/fleet/cert2.pdf", expiresAt: PASADO, status: "current", uploadedBy: ADMIN.userId,
    })
    expect(await service.getLiftingPlanGaps(permitId)).toEqual(["la certificación de la grúa está vencida"])
  })
})

/*
 * Integración con la habilitación del permiso: `evaluatePermitReadiness` y
 * `transitionWorkPermit` consultan el plan real (sin el mock de la suite de
 * permisos de la Tanda 3), dentro de la misma transacción que cambia el estado.
 */
describe("integración con la habilitación del permiso", () => {
  const HAB = { userId: ADMIN.userId, scope: ALL, permissions: ["prevention:permits:view", "prevention:permits:activate", ...MANAGE] }
  const ACTIVAR = { toStatus: "active", reason: "Controles verificados en terreno antes de iniciar." }

  beforeAll(async () => {
    // Sin AST ni acuses obligatorios: así el único bloqueo posible es el del izaje.
    await testDb.insert(schema.preventionPermitTypes).values({
      id: "ty-liftt-izaje-hab", code: "IZAJE-LIFTT-HAB", name: "Izaje habilitable", legalBasis: "Art. 184 CT y art. 10 DS 44.",
      category: "izaje", requiresJsa: false, requiresCrewAcknowledgement: false, createdByUserId: ADMIN.userId,
    })
    await testDb.insert(schema.workerDriverLicenses).values({ workerId: "wk-liftt-op", classes: ["D"], expiresAt: FUTURO })
  })

  async function permisoAprobado() {
    permitSeq += 1
    const id = `pt-liftt-hab-${permitSeq}`
    await testDb.insert(schema.preventionWorkPermits).values({
      id, code: `PT-LIFTT-HAB-${permitSeq}`, permitTypeId: "ty-liftt-izaje-hab", worksiteId: WS,
      taskDescription: "Montaje de viga con grúa móvil", location: "Patio",
      supervisorUserId: ADMIN.userId, requestedByUserId: ADMIN.userId,
      plannedStartAt: new Date(Date.now() - 600_000).toISOString(), plannedEndAt: new Date(Date.now() + 6 * 3600_000).toISOString(),
      status: "approved",
    })
    await testDb.insert(schema.preventionPermitCrew).values({ id: `crew-${id}`, permitId: id, workerId: "wk-liftt-op", role: "executor" })
    return id
  }
  const versionOf = async (permitId: string) =>
    (await testDb.select({ version: schema.preventionWorkPermits.version }).from(schema.preventionWorkPermits).where(eq(schema.preventionWorkPermits.id, permitId)))[0]!.version

  it("sin plan no habilita; con el plan completo sí", async () => {
    const permits = await import("@/lib/services/prevention-permits")
    const permitId = await permisoAprobado()

    const sinPlan = await permits.evaluatePermitReadiness(permitId, HAB)
    expect(sinPlan.blockers.map((item) => item.kind)).toContain("lifting_plan_incomplete")
    await expect(permits.transitionWorkPermit({ permitId, expectedVersion: await versionOf(permitId), ...ACTIVAR }, HAB)).rejects.toThrow(/plan de izaje/i)

    const { id: accessoryId } = await nuevoAccesorio("ES-HAB-1")
    await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [accessoryId] }), ADMIN)
    const conPlan = await permits.evaluatePermitReadiness(permitId, HAB)
    expect(conPlan.blockers).toEqual([])
    await expect(permits.transitionWorkPermit({ permitId, expectedVersion: await versionOf(permitId), ...ACTIVAR }, HAB))
      .resolves.toMatchObject({ status: "active" })
  })

  it("un plan que queda sobre el 100 % de la tabla vuelve a bloquear la habilitación", async () => {
    const permits = await import("@/lib/services/prevention-permits")
    const permitId = await permisoAprobado()
    const { id: accessoryId } = await nuevoAccesorio("ES-HAB-2")
    await service.saveLiftingPlan(planInput(permitId, { accessoryIds: [accessoryId], loadWeightKg: 7000 }), ADMIN)
    await expect(permits.transitionWorkPermit({ permitId, expectedVersion: await versionOf(permitId), ...ACTIVAR }, HAB)).rejects.toThrow(/plan de izaje/i)
  })
})
