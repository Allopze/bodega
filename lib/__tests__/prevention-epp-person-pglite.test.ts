/**
 * EPP y ficha preventiva de la persona (plan Prevención normativa, línea 2-G)
 * contra la migración real:
 *
 * - PER-08 / FR-12: el requisito por cargo usa el cargo del catálogo
 *   (`positionId`) y el requisito antiguo por texto sigue funcionando.
 * - FR-13: quien ve sólo su faena declara requisitos de su faena (por cargo
 *   también) y no de otra; el requisito de una faena no alcanza a las demás.
 * - PER-09: la entrega a una persona lleva su firma en la misma transacción.
 * - FR-14: la carga inicial no tiene tope de fecha ni exige firma.
 * - PER-10: aviso de capacitación de EPP al entregar una familia nueva.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"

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
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const epp = await import("@/lib/services/prevention-epp")
const { registerWorkerStockDelivery, registerWorkerStockDeliveryOnce } = await import("@/lib/services/deliveries")
const { DELIVERY_SIGNATURE_REQUIRED_MESSAGE } = await import("@/lib/services/deliveries-worker-stock")
const { getDeliveryAdvisories, deliveryAdvisoryMessages } = await import("@/lib/services/epp-delivery-advisories")
const { suggestPositionsForText } = await import("@/lib/prevention/epp")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const NOW = "2026-12-09T15:00:00.000Z"
const ALL: WorksiteScope = { mode: "all", ids: [] }
const PERMS = ["prevention:epp:view", "prevention:epp:manage"] as const
const GLOBAL_MANAGER = { userId: "u-1", scope: ALL, permissions: PERMS }
const MANAGER_A = { userId: "u-1", scope: { mode: "some", ids: ["ws-a"] } as WorksiteScope, permissions: PERMS }
const REASON = "Riesgo de proyección de partículas en el taller."
const UNABLE = { method: "no_pudo_firmar" as const, signerName: "Andrea Operadora", unableReason: "No pudo firmar en pantalla" }

beforeAll(async () => {
  await inMemoryDb.insert(schema.users).values({ id: "u-1", name: "Prevencionista", email: "prev@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-a", name: "Faena A", code: "FA", isActive: true },
    { id: "ws-b", name: "Faena B", code: "FB", isActive: true },
  ])
  await inMemoryDb.insert(schema.workerPositions).values([
    { id: "wp-mec", code: "MEC-TALLER", name: "Mecánico de taller", normalizedKey: "mecanico de taller" },
    { id: "wp-sold", code: "SOLD", name: "Soldador", normalizedKey: "soldador" },
  ])
  await inMemoryDb.insert(schema.workerPositionAliases).values({ id: "wpa-1", positionId: "wp-mec", alias: "Mecánico", normalizedKey: "mecanico" })
  await inMemoryDb.insert(schema.workers).values([
    // Cargo escrito distinto del nombre del catálogo: el texto exacto NO calza, el cargo del catálogo sí.
    { id: "w-a1", firstName: "Marco", lastName: "Silva", position: "Mecánico", positionId: "wp-mec", worksiteId: "ws-a", isActive: true },
    { id: "w-a2", firstName: "Bea", lastName: "Mora", position: "Mecánico de taller", positionId: "wp-mec", worksiteId: "ws-a", isActive: true },
    { id: "w-b1", firstName: "Raúl", lastName: "Peña", position: "Mecánico", positionId: "wp-mec", worksiteId: "ws-b", isActive: true },
    // Sin cargo del catálogo: sólo el requisito antiguo por texto lo alcanza.
    { id: "w-leg", firstName: "Sol", lastName: "Dado", position: "Soldador", positionId: null, worksiteId: "ws-a", isActive: true },
  ])
  await inMemoryDb.insert(schema.eppTypes).values([
    { id: "et-ojos", code: "OJOS", label: "Protección ocular", sortOrder: 90 },
    { id: "et-oido", code: "OIDO", label: "Protección auditiva", sortOrder: 91 },
    { id: "et-mano", code: "MANO", label: "Protección de manos", sortOrder: 92 },
    { id: "et-pie", code: "PIE", label: "Protección de pies", sortOrder: 93 },
    { id: "et-cab", code: "CAB", label: "Protección de cabeza", sortOrder: 94 },
  ]).onConflictDoNothing()
})

const gapsOf = async (requirementId: string) => (await epp.listEppCoverageGaps(GLOBAL_MANAGER)).filter((gap) => gap.requirementId === requirementId)

describe("requisito por cargo del catálogo (PER-08, FR-12)", () => {
  it("alcanza a todas las personas con ese cargo aunque lo tengan escrito distinto, en todas las faenas", async () => {
    const created = await epp.createEppRequirement({ eppTypeId: "et-ojos", scopeType: "position", positionId: "wp-mec", enforcement: "blocking", reason: REASON }, GLOBAL_MANAGER)
    expect(created).toMatchObject({ positionId: "wp-mec", scopeValue: "Mecánico de taller", worksiteId: null })
    const workers = (await gapsOf(created.id)).map((gap) => gap.workerId).sort()
    // «Mecánico» (w-a1, w-b1) y «Mecánico de taller» (w-a2): el texto exacto dejaba afuera a las dos primeras.
    expect(workers).toEqual(["w-a1", "w-a2", "w-b1"])
  })

  it("un requisito antiguo por texto sigue funcionando para quien no tiene cargo del catálogo", async () => {
    const [legacy] = await inMemoryDb.insert(schema.preventionEppRequirements).values({
      id: "peppr-legacy", eppTypeId: "et-oido", scopeType: "position", scopeValue: "Soldador", enforcement: "warning", reason: REASON, createdByUserId: "u-1",
    }).returning()
    const gaps = await gapsOf(legacy!.id)
    expect(gaps.map((gap) => gap.workerId)).toEqual(["w-leg"])
  })

  it("un requisito antiguo por texto se pasa al cargo del catálogo, y deja de depender del texto", async () => {
    const converted = await epp.updateEppRequirement({ id: "peppr-legacy", positionId: "wp-sold" }, GLOBAL_MANAGER)
    expect(converted).toMatchObject({ positionId: "wp-sold", scopeValue: "Soldador" })
    // La persona sin cargo del catálogo sigue alcanzada por el texto.
    expect((await gapsOf("peppr-legacy")).map((gap) => gap.workerId)).toEqual(["w-leg"])
  })

  it("sólo un requisito por cargo se puede convertir, y el cargo tiene que existir", async () => {
    const byWorksite = await epp.createEppRequirement({ eppTypeId: "et-mano", scopeType: "worksite", worksiteId: "ws-a", reason: REASON }, GLOBAL_MANAGER)
    await expect(epp.updateEppRequirement({ id: byWorksite.id, positionId: "wp-sold" }, GLOBAL_MANAGER)).rejects.toThrow(/por cargo/)
    await expect(epp.createEppRequirement({ eppTypeId: "et-mano", scopeType: "position", positionId: "no-existe", reason: REASON }, GLOBAL_MANAGER)).rejects.toThrow(/no existe en el catálogo/)
  })

  it("propone el cargo equivalente del texto antiguo («Mecánico» → «Mecánico de taller»)", async () => {
    const positions = await epp.listEppPositionsForRequirement(GLOBAL_MANAGER)
    expect(suggestPositionsForText("Mecánico", positions)[0]?.id).toBe("wp-mec")
    expect(suggestPositionsForText("mecanico de taller", positions)[0]?.id).toBe("wp-mec")
  })
})

describe("prevencionista de faena (FR-13)", () => {
  it("declara un requisito por cargo para su faena y no alcanza a las demás", async () => {
    const own = await epp.createEppRequirement({ eppTypeId: "et-pie", scopeType: "position", positionId: "wp-mec", worksiteId: "ws-a", reason: REASON }, MANAGER_A)
    expect(own.worksiteId).toBe("ws-a")
    const workers = (await gapsOf(own.id)).map((gap) => gap.workerId).sort()
    // Mecánicos de la faena A sí; el de la faena B no.
    expect(workers).toEqual(["w-a1", "w-a2"])
  })

  it("no puede declararlo para otra faena ni sin faena (regiría en todas)", async () => {
    await expect(epp.createEppRequirement({ eppTypeId: "et-cab", scopeType: "position", positionId: "wp-mec", worksiteId: "ws-b", reason: REASON }, MANAGER_A)).rejects.toThrow(/no encontrado o fuera de alcance/)
    await expect(epp.createEppRequirement({ eppTypeId: "et-cab", scopeType: "position", positionId: "wp-mec", reason: REASON }, MANAGER_A)).rejects.toThrow(/todas las faenas/)
  })
})

/* ── Entregas ────────────────────────────────────────────────────────────── */

let scenarioNumber = 0
async function deliveryScenario() {
  const n = ++scenarioNumber
  const worksiteId = `ws-ent-${n}`
  const workerId = `w-ent-${n}`
  const productId = `prod-ent-${n}`
  await inMemoryDb.insert(schema.worksites).values({ id: worksiteId, name: `Bodega ${n}`, code: `BE-${n}`, isActive: true })
  await inMemoryDb.insert(schema.workers).values({ id: workerId, firstName: "Andrea", lastName: `Operadora ${n}`, worksiteId, isActive: true })
  await inMemoryDb.insert(schema.productCategories).values({ id: `cat-ent-${n}`, name: `Cat ent ${n}`, slug: `cat-ent-${n}`, sortOrder: 0 })
  await inMemoryDb.insert(schema.eppProductFamilies).values({
    id: `fam-ent-${n}`, categoryId: `cat-ent-${n}`, canonicalName: `Casco ${n}`, identityKey: `casco-${n}`, eppTypeId: "et-cab", brand: "Marca X", model: "M-1", certification: null,
  })
  await inMemoryDb.insert(schema.products).values({
    id: productId, sku: `ENT-${n}`, name: `Casco ${n}`, categoryId: `cat-ent-${n}`, familyId: `fam-ent-${n}`, unitOfMeasure: "unidad", isActive: true, isService: false, isEpp: true, createdAt: NOW, updatedAt: NOW,
  })
  await inMemoryDb.insert(schema.worksiteStock).values({ id: `stock-ent-${n}`, worksiteId, productId, quantity: 20, minStock: 0, lastMovementAt: NOW, updatedAt: NOW })
  return { worksiteId, workerId, productId, familyId: `fam-ent-${n}` }
}

const baseDelivery = (s: Awaited<ReturnType<typeof deliveryScenario>>) => ({
  sourceWorksiteId: s.worksiteId, workerId: s.workerId, deliveredBy: "u-1", items: [{ productId: s.productId, quantity: 1 }],
})

describe("entrega con firma de la persona (PER-09)", () => {
  it("guarda la firma en la misma transacción que la entrega", async () => {
    const s = await deliveryScenario()
    const deliveryId = await registerWorkerStockDelivery({ ...baseDelivery(s), signature: UNABLE, requireSignature: true })
    const signatures = await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, deliveryId))
    expect(signatures).toHaveLength(1)
    expect(signatures[0]).toMatchObject({ subjectType: "epp_delivery", role: "trabajador", method: "no_pudo_firmar", signerWorkerId: s.workerId, worksiteId: s.worksiteId, capturedByUserId: "u-1" })
  })

  it("guarda una firma de pantalla subida por quien entrega", async () => {
    const s = await deliveryScenario()
    const imagePath = `storage/signature-evidence/ent-${s.workerId}.png`
    const imageSha256 = "a".repeat(64)
    await inMemoryDb.insert(schema.preventionEvidenceUploads).values({ path: imagePath, domain: "signature", uploadedByUserId: "u-1", sha256: imageSha256, sizeBytes: 900, mimeType: "image/png", createdAt: NOW })
    const deliveryId = await registerWorkerStockDelivery({
      ...baseDelivery(s),
      signature: { method: "pantalla", signerName: "Andrea Operadora", imagePath, imageSha256 },
      requireSignature: true,
    })
    const [signature] = await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, deliveryId))
    expect(signature).toMatchObject({ method: "pantalla", imagePath, imageSha256 })
  })

  it("rechaza la entrega sin firma y no deja nada: ni entrega ni descuento de stock", async () => {
    const s = await deliveryScenario()
    await expect(registerWorkerStockDelivery({ ...baseDelivery(s), requireSignature: true })).rejects.toThrow(DELIVERY_SIGNATURE_REQUIRED_MESSAGE)
    expect(await inMemoryDb.select().from(schema.deliveries).where(eq(schema.deliveries.workerId, s.workerId))).toHaveLength(0)
    const [stock] = await inMemoryDb.select().from(schema.worksiteStock).where(eq(schema.worksiteStock.productId, s.productId))
    expect(stock?.quantity).toBe(20)
  })

  it("una entrega sin EPP no exige la firma", async () => {
    const s = await deliveryScenario()
    await inMemoryDb.update(schema.products).set({ isEpp: false }).where(eq(schema.products.id, s.productId))
    const deliveryId = await registerWorkerStockDelivery({ ...baseDelivery(s), requireSignature: true })
    expect(await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, deliveryId))).toHaveLength(0)
  })

  it("una firma inválida revierte toda la entrega", async () => {
    const s = await deliveryScenario()
    await expect(registerWorkerStockDelivery({
      ...baseDelivery(s),
      signature: { method: "papel", signerName: "Andrea Operadora", paperEvidencePath: "storage/signature-evidence/no-subido.png" },
      requireSignature: true,
    })).rejects.toThrow()
    expect(await inMemoryDb.select().from(schema.deliveries).where(eq(schema.deliveries.workerId, s.workerId))).toHaveLength(0)
  })

  it("el reintento del mismo envío devuelve la entrega ya registrada y no duplica la firma", async () => {
    const s = await deliveryScenario()
    const clientSubmissionId = `V1StGXR8_Z5jdHi6B-${s.workerId}`.slice(0, 21)
    const first = await registerWorkerStockDeliveryOnce({ ...baseDelivery(s), signature: UNABLE, requireSignature: true, clientSubmissionId })
    const retry = await registerWorkerStockDeliveryOnce({ ...baseDelivery(s), signature: UNABLE, requireSignature: true, clientSubmissionId })
    expect(retry).toEqual({ deliveryId: first.deliveryId, replayed: true })
    expect(await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, first.deliveryId))).toHaveLength(1)
  })

  it("sin el interruptor de la pantalla, los scripts y la importación siguen entregando sin firma", async () => {
    const s = await deliveryScenario()
    const deliveryId = await registerWorkerStockDelivery(baseDelivery(s))
    expect(await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, deliveryId))).toHaveLength(0)
  })
})

describe("carga inicial (FR-14)", () => {
  const OLD = addDaysToPlainDate(todayInChile(), -400)

  it("sin la marca, el tope de 90 días sigue", async () => {
    const s = await deliveryScenario()
    await expect(registerWorkerStockDelivery({ ...baseDelivery(s), deliveredAt: OLD, signature: UNABLE, requireSignature: true })).rejects.toThrow(/no puede fecharse antes/)
  })

  it("con la marca, entra con su fecha real, sin tope y sin firma, y queda etiquetada", async () => {
    const s = await deliveryScenario()
    const deliveryId = await registerWorkerStockDelivery({ ...baseDelivery(s), deliveredAt: OLD, initialLoad: true, requireSignature: true })
    const [delivery] = await inMemoryDb.select().from(schema.deliveries).where(eq(schema.deliveries.id, deliveryId))
    expect(delivery?.initialLoad).toBe(true)
    expect(delivery?.deliveredAt.slice(0, 10)).toBe(OLD)
    expect(await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, deliveryId))).toHaveLength(0)
    // La cobertura cuenta con la fecha real: la entrega es de hace más de un año.
    const [normal] = await inMemoryDb.select().from(schema.deliveries).where(and(eq(schema.deliveries.workerId, s.workerId), eq(schema.deliveries.initialLoad, true)))
    expect(normal?.id).toBe(deliveryId)
  })

  it("no mueve inventario ni avanza solicitudes (A3): el stock queda igual y no hay egreso", async () => {
    const s = await deliveryScenario()
    const deliveryId = await registerWorkerStockDelivery({ ...baseDelivery(s), deliveredAt: OLD, initialLoad: true, requireSignature: true })
    const [stock] = await inMemoryDb.select().from(schema.worksiteStock).where(eq(schema.worksiteStock.productId, s.productId))
    expect(Number(stock?.quantity)).toBe(20)
    const movements = await inMemoryDb.select().from(schema.inventoryMovements).where(eq(schema.inventoryMovements.referenceId, deliveryId))
    expect(movements).toHaveLength(0)
    // La línea sí queda: es el historial del trabajador.
    expect(await inMemoryDb.select().from(schema.deliveryItems).where(eq(schema.deliveryItems.deliveryId, deliveryId))).toHaveLength(1)
  })

  it("una carga inicial se registra aunque no haya stock (el historial no depende del saldo de hoy)", async () => {
    const s = await deliveryScenario()
    await inMemoryDb.update(schema.worksiteStock).set({ quantity: 0 }).where(eq(schema.worksiteStock.productId, s.productId))
    await expect(registerWorkerStockDelivery({ ...baseDelivery(s), deliveredAt: OLD, initialLoad: true, requireSignature: true })).resolves.toBeTruthy()
  })

  it("una entrega normal no queda marcada", async () => {
    const s = await deliveryScenario()
    const deliveryId = await registerWorkerStockDelivery({ ...baseDelivery(s), signature: UNABLE, requireSignature: true })
    const [delivery] = await inMemoryDb.select().from(schema.deliveries).where(eq(schema.deliveries.id, deliveryId))
    expect(delivery?.initialLoad).toBe(false)
  })

  it("tampoco puede fecharse en el futuro", async () => {
    const s = await deliveryScenario()
    await expect(registerWorkerStockDelivery({ ...baseDelivery(s), deliveredAt: addDaysToPlainDate(todayInChile(), 2), initialLoad: true })).rejects.toThrow(/futura/)
  })

  // 2026-12-11: cuatro entregas de dos días atrás entraron como carga inicial
  // para saltarse la firma y no rebajaron stock en Biodiversa.
  it("no se acepta dentro del plazo de retroactividad (ahí va una entrega normal, que descuenta)", async () => {
    const s = await deliveryScenario()
    for (const deliveredAt of [addDaysToPlainDate(todayInChile(), -2), undefined]) {
      await expect(registerWorkerStockDelivery({ ...baseDelivery(s), deliveredAt, initialLoad: true })).rejects.toThrow(/no descuenta stock/)
    }
    const [stock] = await inMemoryDb.select().from(schema.worksiteStock).where(eq(schema.worksiteStock.productId, s.productId))
    expect(Number(stock?.quantity)).toBe(20)
  })
})

describe("avisos de la entrega (PER-09, PER-10)", () => {
  it("avisa del EPP sin certificación y de la capacitación pendiente en la primera entrega de la familia", async () => {
    const s = await deliveryScenario()
    const advisories = await getDeliveryAdvisories({ workerId: s.workerId, productIds: [s.productId] })
    expect(advisories.uncertified.map((item) => item.productId)).toEqual([s.productId])
    expect(advisories.newFamilies.map((item) => item.familyId)).toEqual([s.familyId])
    expect(advisories.trainingPending).toBe(true)
    const messages = deliveryAdvisoryMessages(advisories)
    expect(messages[0]).toContain("EPP sin certificación registrada")
    expect(messages[1]).toContain("Capacitación de EPP pendiente (art. 13 DS 44)")
  })

  it("no vuelve a avisar de la capacitación cuando la persona ya recibió esa familia", async () => {
    const s = await deliveryScenario()
    await registerWorkerStockDelivery({ ...baseDelivery(s), signature: UNABLE, requireSignature: true })
    const advisories = await getDeliveryAdvisories({ workerId: s.workerId, productIds: [s.productId] })
    expect(advisories.newFamilies).toEqual([])
    expect(advisories.trainingPending).toBe(false)
    // El aviso de certificación sigue: es del producto, no de la persona.
    expect(advisories.uncertified).toHaveLength(1)
  })

  it("no avisa de la capacitación si la persona asistió hoy a una sesión de EPP de 1 hora o más", async () => {
    const s = await deliveryScenario()
    await inMemoryDb.insert(schema.preventionCourseSessions).values({
      id: `cs-${s.workerId}`, worksiteId: s.worksiteId, kind: "epp_art13", title: "Uso y mantención de EPP", startsOn: todayInChile(), durationMinutes: 60,
      facilitatorName: "Prevencionista", status: "cerrada", createdByUserId: "u-1", createdAt: NOW, updatedAt: NOW,
    })
    await inMemoryDb.insert(schema.preventionCourseAttendees).values({ id: `ca-${s.workerId}`, sessionId: `cs-${s.workerId}`, workerId: s.workerId, attended: true, minutes: 60, createdAt: NOW })
    const advisories = await getDeliveryAdvisories({ workerId: s.workerId, productIds: [s.productId] })
    expect(advisories.newFamilies).toHaveLength(1)
    expect(advisories.trainingPending).toBe(false)
  })

  it("un EPP con certificación no genera el aviso de certificación", async () => {
    const s = await deliveryScenario()
    await inMemoryDb.update(schema.eppProductFamilies).set({ certification: "ISP 1234" }).where(eq(schema.eppProductFamilies.id, s.familyId))
    const advisories = await getDeliveryAdvisories({ workerId: s.workerId, productIds: [s.productId] })
    expect(advisories.uncertified).toEqual([])
  })
})
