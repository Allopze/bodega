/**
 * Sustancias peligrosas y lodos (RIE-17) contra la migración real: catálogo con
 * puestos, constancia de entrega de la HDS (art. 31 DS 298), generadores de
 * lodos con autorización vencida o por vencer (DS 4/2009), descarga de sus
 * archivos y permisos.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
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
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }))
vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const service = await import("@/lib/services/prevention-substances")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const MANAGE: import("@/lib/services/prevention-substances").SubstancesAccess = {
  userId: "u-prev",
  scope: "all",
  permissions: ["prevention:substances:view", "prevention:substances:manage"],
}
const VIEW_ONLY = { ...MANAGE, permissions: ["prevention:substances:view"] }
const SCOPED = { ...MANAGE, scope: ["ws-1"] }

beforeAll(async () => {
  await inMemoryDb.insert(schema.users).values({ id: "u-prev", name: "Prevencionista", email: "prev@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-1", name: "Faena A", code: "FA", isActive: true },
    { id: "ws-2", name: "Faena B", code: "FB", isActive: true },
  ])
  await inMemoryDb.insert(schema.workerPositions).values([
    { id: "wp-mec", code: "MEC", name: "Mecánico", normalizedKey: "mecanico" },
    { id: "wp-chof", code: "CHOF", name: "Chofer", normalizedKey: "chofer" },
  ])
})

beforeEach(async () => {
  await inMemoryDb.delete(schema.preventionSdsDeliveries)
  await inMemoryDb.delete(schema.preventionSubstancePositions)
  await inMemoryDb.delete(schema.preventionHazardousSubstances)
  await inMemoryDb.delete(schema.preventionSludgeGenerators)
  await inMemoryDb.delete(schema.preventionEvidenceUploads)
})

describe("catálogo de sustancias", () => {
  it("guarda la ficha con puestos, normaliza el N° ONU y lo lee por puesto", async () => {
    const { id } = await service.saveSubstance({
      name: "Thinner", hazardClasses: ["toxico_agudo", "inflamable"], unNumber: "1263", storage: "Bodega de inflamables",
      sdsIssuedOn: "2025-03-01", sdsVersion: "v2", positionIds: ["wp-mec"],
    }, MANAGE)
    const [row] = await service.listSubstances(MANAGE)
    expect(row).toMatchObject({ id, name: "Thinner", unNumber: "UN1263", hazardClasses: ["inflamable", "toxico_agudo"], sdsState: "sin_hds", positionNames: ["Mecánico"] })

    expect((await service.listSubstancesForPosition("wp-mec", inMemoryDb as never)).map((s) => s.name)).toEqual(["Thinner"])
    expect(await service.listSubstancesForPosition("wp-chof", inMemoryDb as never)).toEqual([])
  })

  it("rechaza N° ONU inválido, nombre repetido vigente y archivo que no se subió desde la plataforma", async () => {
    await expect(service.saveSubstance({ name: "Ácido", unNumber: "12" }, MANAGE)).rejects.toThrow(/cuatro dígitos/)
    await service.saveSubstance({ name: "Diésel" }, MANAGE)
    await expect(service.saveSubstance({ name: "diésel" }, MANAGE)).rejects.toThrow(/Ya hay una sustancia vigente/)
    await expect(service.saveSubstance({ name: "Aceite", sdsPath: "storage/substances-evidence/falso.pdf" }, MANAGE)).rejects.toThrow(/subirse a la plataforma/)
  })

  it("acepta la HDS subida por la misma persona y la marca «Con HDS»", async () => {
    await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
      path: "storage/substances-evidence/hds1.pdf", domain: "substances", uploadedByUserId: "u-prev", sha256: "a".repeat(64), sizeBytes: 1000, mimeType: "application/pdf", createdAt: "2026-12-09T15:00:00.000Z",
    })
    await service.saveSubstance({ name: "Desengrasante", sdsPath: "storage/substances-evidence/hds1.pdf" }, MANAGE)
    const [row] = await service.listSubstances(MANAGE)
    expect(row?.sdsState).toBe("con_hds")
  })

  it("retirar la saca de la información de riesgos del puesto y exige motivo", async () => {
    const { id } = await service.saveSubstance({ name: "Gasolina", positionIds: ["wp-chof"] }, MANAGE)
    await expect(service.retireSubstance(id, "no", MANAGE)).rejects.toThrow(/motivo/)
    await service.retireSubstance(id, "Ya no se usa en faena", MANAGE)
    expect(await service.listSubstancesForPosition("wp-chof", inMemoryDb as never)).toEqual([])
    expect(await service.listSubstances(MANAGE)).toEqual([])
    expect(await service.listSubstances(MANAGE, { includeRetired: true })).toHaveLength(1)
    await expect(service.saveSubstance({ id, name: "Gasolina" }, MANAGE)).rejects.toThrow(/retirada/)
    // Retirada, su nombre queda libre.
    await expect(service.saveSubstance({ name: "Gasolina" }, MANAGE)).resolves.toBeTruthy()
  })

  it("ver no es mantener: sin el permiso de gestión no escribe, sin el de ver no lee", async () => {
    await expect(service.saveSubstance({ name: "Solvente" }, VIEW_ONLY)).rejects.toThrow(/permiso/)
    await expect(service.listSubstances({ ...MANAGE, permissions: [] })).rejects.toThrow(/permiso/)
  })
})

describe("constancia de entrega de la HDS (art. 31 DS 298)", () => {
  it("registra la entrega con guía o factura y filtra por sustancia", async () => {
    const { id: a } = await service.saveSubstance({ name: "Diésel" }, MANAGE)
    const { id: b } = await service.saveSubstance({ name: "Thinner" }, MANAGE)
    await service.recordSdsDelivery({ substanceId: a, deliveredOn: "2026-12-01", tripOrClient: "Cliente Norte", documentType: "guia_despacho", documentNumber: "G-1001", worksiteId: "ws-1" }, MANAGE)
    await service.recordSdsDelivery({ substanceId: b, deliveredOn: "2026-12-02", tripOrClient: "Viaje 45", documentType: "factura", documentNumber: "F-77" }, MANAGE)

    const all = await service.listSdsDeliveries(MANAGE)
    expect(all.map((d) => d.documentNumber)).toEqual(["F-77", "G-1001"])
    expect(all[0]?.recordedByName).toBe("Prevencionista")
    expect((await service.listSdsDeliveries(MANAGE, { substanceId: a })).map((d) => d.substanceName)).toEqual(["Diésel"])
  })

  it("exige documento, no admite fechas futuras ni sustancias retiradas ni faenas fuera de alcance", async () => {
    const { id } = await service.saveSubstance({ name: "Diésel" }, MANAGE)
    const base = { substanceId: id, deliveredOn: "2026-12-01", tripOrClient: "Cliente", documentType: "guia_despacho", documentNumber: "G-1" }
    await expect(service.recordSdsDelivery({ ...base, documentType: "boleta" }, MANAGE)).rejects.toThrow(/guía de despacho o factura/)
    await expect(service.recordSdsDelivery({ ...base, documentNumber: "" }, MANAGE)).rejects.toThrow(/número/)
    await expect(service.recordSdsDelivery({ ...base, deliveredOn: "2999-01-01" }, MANAGE)).rejects.toThrow(/futura/)
    await expect(service.recordSdsDelivery({ ...base, worksiteId: "ws-2" }, SCOPED)).rejects.toThrow(/alcance/)
    await service.retireSubstance(id, "Fuera de catálogo", MANAGE)
    await expect(service.recordSdsDelivery(base, MANAGE)).rejects.toThrow(/retirada/)
  })

  it("quien tiene alcance parcial no ve las entregas de otras faenas", async () => {
    const { id } = await service.saveSubstance({ name: "Diésel" }, MANAGE)
    await service.recordSdsDelivery({ substanceId: id, deliveredOn: "2026-12-01", tripOrClient: "Cliente Sur", documentType: "factura", documentNumber: "F-1", worksiteId: "ws-2" }, MANAGE)
    expect(await service.listSdsDeliveries(SCOPED)).toEqual([])
  })
})

describe("generadores de lodos (DS 4/2009)", () => {
  it("clasifica la autorización: vencida, por vencer, vigente y sin autorización", async () => {
    const mk = (name: string, expires: string | null) => service.saveSludgeGenerator({
      name, sludgeClass: expires ? "A" : "sin_clasificar", authorizationNumber: expires ? `RS-${name}` : undefined, authorizationExpiresOn: expires ?? undefined,
    }, MANAGE)
    await mk("Planta vencida", "2026-12-01")
    await mk("Planta por vencer", "2026-12-20")
    await mk("Planta vigente", "2027-06-30")
    await mk("Planta sin papeles", null)

    const rows = await service.listSludgeGenerators(MANAGE, { today: "2026-12-09" })
    const byName = Object.fromEntries(rows.map((r) => [r.name, r.authorization.state]))
    expect(byName).toEqual({ "Planta vencida": "vencido", "Planta por vencer": "por_vencer", "Planta vigente": "vigente", "Planta sin papeles": "sin_autorizacion" })

    const attention = service.sludgeAttention(rows)
    expect(attention.expired.map((r) => r.name)).toEqual(["Planta vencida"])
    expect(attention.expiring.map((r) => r.name)).toEqual(["Planta por vencer"])
    expect(attention.missing.map((r) => r.name)).toEqual(["Planta sin papeles"])
  })

  it("la autorización necesita número y vencimiento; clase inválida se rechaza", async () => {
    await expect(service.saveSludgeGenerator({ name: "Planta X", sludgeClass: "A", authorizationNumber: "RS-1" }, MANAGE)).rejects.toThrow(/número y su fecha de vencimiento/)
    await expect(service.saveSludgeGenerator({ name: "Planta X", sludgeClass: "C" }, MANAGE)).rejects.toThrow(/clase del lodo/)
  })

  it("retirar deja el generador fuera de los vigentes, con motivo", async () => {
    const { id } = await service.saveSludgeGenerator({ name: "Planta Y", sludgeClass: "B" }, MANAGE)
    await expect(service.retireSludgeGenerator(id, "", MANAGE)).rejects.toThrow(/motivo/)
    await service.retireSludgeGenerator(id, "Contrato terminado", MANAGE)
    expect(await service.listSludgeGenerators(MANAGE)).toEqual([])
    const [row] = await inMemoryDb.select().from(schema.preventionSludgeGenerators).where(eq(schema.preventionSludgeGenerators.id, id))
    expect(row?.status).toBe("retirado")
  })

  it("el alcance se exige sobre la faena ACTUAL del generador: no se edita, mueve ni retira el de otra faena", async () => {
    const { id: idB } = await service.saveSludgeGenerator({ name: "Planta B", sludgeClass: "A", worksiteId: "ws-2" }, MANAGE)
    await expect(service.saveSludgeGenerator({ id: idB, name: "Planta B", sludgeClass: "A", worksiteId: "ws-1" }, SCOPED)).rejects.toThrow(/fuera de tu alcance/)
    await expect(service.retireSludgeGenerator(idB, "Motivo válido", SCOPED)).rejects.toThrow(/fuera de tu alcance/)
    const { id: corp } = await service.saveSludgeGenerator({ name: "Corporativo", sludgeClass: "B" }, MANAGE)
    await expect(service.retireSludgeGenerator(corp, "Motivo válido", SCOPED)).rejects.toThrow(/fuera de tu alcance/)
    await expect(service.saveSludgeGenerator({ name: "Nuevo corp", sludgeClass: "B" }, SCOPED)).rejects.toThrow(/sin faena/)
    const [row] = await inMemoryDb.select().from(schema.preventionSludgeGenerators).where(eq(schema.preventionSludgeGenerators.id, idB))
    expect(row).toMatchObject({ status: "vigente", worksiteId: "ws-2" })
    // Dentro de su alcance sí puede.
    const { id: idA } = await service.saveSludgeGenerator({ name: "Planta A", sludgeClass: "A", worksiteId: "ws-1" }, SCOPED)
    await service.retireSludgeGenerator(idA, "Motivo válido", SCOPED)
  })
})

describe("descarga de archivos", () => {
  const storage = mkdtempSync(path.join(tmpdir(), "sustancias-"))
  const download = async (name: string, worksiteIds: string[]) => {
    mockAuth.mockResolvedValue({ user: { id: "u-prev", roles: ["prevencionista"], permissions: ["prevention:substances:view"], worksiteIds, isGlobal: false } })
    const { GET } = await import("@/app/api/prevencion/sustancias/evidence/[name]/route")
    return GET(new NextRequest(`http://app/api/prevencion/sustancias/evidence/${name}`), { params: Promise.resolve({ name }) })
  }

  beforeAll(() => {
    vi.stubEnv("STORAGE_PATH", storage)
    mkdirSync(path.join(storage, "substances-evidence"))
    for (const name of ["retiro.pdf", "suelto.pdf"]) writeFileSync(path.join(storage, "substances-evidence", name), "%PDF-1.4")
  })
  afterAll(() => {
    vi.unstubAllEnvs()
    rmSync(storage, { recursive: true })
  })

  it("abre el comprobante de un retiro de residuos sólo a quien ve esa faena", async () => {
    await inMemoryDb.insert(schema.preventionWasteRecords).values({
      id: "waste-1", worksiteId: "ws-1", wasteName: "Aceite usado", hazardClass: "inflamabilidad", quantity: "200", unit: "l",
      evidencePath: "storage/substances-evidence/retiro.pdf", createdByUserId: "u-prev",
    })
    const own = await download("retiro.pdf", ["ws-1"])
    expect(own.status).toBe(200)
    expect(own.headers.get("Content-Type")).toBe("application/pdf")
    expect((await download("retiro.pdf", ["ws-2"])).status).toBe(404)
    expect((await download("suelto.pdf", ["ws-1"])).status).toBe(404)
  })
})
