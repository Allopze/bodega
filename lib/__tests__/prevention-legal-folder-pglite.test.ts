/**
 * Carpeta para fiscalización (GOB-05) y fiscalización con plazo (INC-20), con
 * PGlite: la carpeta de una faena mínima lista todas las exigencias sin
 * inventar cumplimiento, el índice Excel las trae y quien no tiene un permiso
 * lo ve como «sin acceso», no como «falta».
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { DB } from "@/db"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const WORKSITE_ID = "folder-worksite"
const USER_ID = "folder-user"
const ALL_PERMISSIONS = [
  "prevention:docs:view", "prevention:risk:view", "prevention:risk_information:view", "prevention:training:view",
  "prevention:epp:view", "prevention:cphs:view", "prevention:emergency:view", "prevention:indicadores:view",
  "prevention:engagement:manage", "prevention:engagement:view",
]

beforeAll(async () => {
  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "folder@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values({ id: WORKSITE_ID, name: "Faena Carpeta", code: "CARP", isActive: true })
})

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

describe("carpeta para fiscalización", () => {
  it("una faena sin nada cargado muestra faltas, no cumplimiento, y el índice las lista", async () => {
    const { loadLegalFolder, buildLegalFolderIndexWorkbook } = await import("@/lib/services/prevention-legal-folder-export")
    const access = { userId: USER_ID, scope: { mode: "all" as const, ids: [] as [] }, permissions: ALL_PERMISSIONS }
    const folder = await loadLegalFolder({ worksiteId: WORKSITE_ID, access, today: "2026-12-09" })

    expect(folder.exigencies.length).toBeGreaterThan(5)
    expect(folder.exigencies.some((item) => item.status === "vigente" && item.document === null && item.key === "riohs")).toBe(false)
    expect(folder.exigencies.find((item) => item.key === "riohs")?.status).toBe("falta")

    const workbook = await buildLegalFolderIndexWorkbook(folder, new Map())
    const ExcelJS = await import("exceljs")
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(workbook as never)
    expect(book.getWorksheet("Portada")).toBeTruthy()
    const sheet = book.getWorksheet("Exigencias")!
    expect(sheet.rowCount).toBeGreaterThan(folder.exigencies.length)
  })

  it("sin el permiso de un módulo, su exigencia queda «sin acceso» y no «falta»", async () => {
    const { loadLegalFolder } = await import("@/lib/services/prevention-legal-folder-export")
    const access = { userId: USER_ID, scope: { mode: "all" as const, ids: [] as [] }, permissions: ["prevention:docs:view"] }
    const folder = await loadLegalFolder({ worksiteId: WORKSITE_ID, access, today: "2026-12-09" })
    expect(folder.exigencies.find((item) => item.key === "miper")?.status).toBe("sin_acceso")
  })

  it("una faena fuera del alcance no se puede armar", async () => {
    const { loadLegalFolder } = await import("@/lib/services/prevention-legal-folder-export")
    const access = { userId: USER_ID, scope: { mode: "none" as const, ids: [] as [] }, permissions: ALL_PERMISSIONS }
    await expect(loadLegalFolder({ worksiteId: WORKSITE_ID, access })).rejects.toThrow()
  })
})

describe("fiscalización con plazo (INC-20)", () => {
  it("guarda funcionario, acta y plazo; rechaza un plazo anterior al acta", async () => {
    const { createExternalEngagement } = await import("@/lib/services/prevention-external-engagements")
    const access = { userId: USER_ID, scope: { mode: "all" as const, ids: [] as [] }, permissions: ["prevention:engagement:manage"] }
    const base = {
      worksiteId: WORKSITE_ID, kind: "fiscalizacion", direction: "received", counterpartyType: "direccion_trabajo",
      counterpartyName: "Inspección del Trabajo", occurredOn: "2026-12-05", subject: "Fiscalización de seguridad", officialReference: "Acta 123",
    }
    const created = await createExternalEngagement({ ...base, inspectorName: "Ana Soto", actDate: "2026-12-05", complianceDueOn: "2026-12-30" }, access)
    const [row] = await inMemoryDb.select().from(schema.preventionExternalEngagements).where(eq(schema.preventionExternalEngagements.id, created.id))
    expect(row).toMatchObject({ inspectorName: "Ana Soto", actDate: "2026-12-05", complianceDueOn: "2026-12-30" })
    await expect(createExternalEngagement({ ...base, actDate: "2026-12-05", complianceDueOn: "2026-12-01" }, access)).rejects.toThrow(/plazo/i)
  })
})
