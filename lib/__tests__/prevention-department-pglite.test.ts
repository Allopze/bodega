/**
 * Departamento de Prevención contra Postgres real (PGlite): experto (alta,
 * vigencia, término y baja, sin dos vigentes), perfil preventivo, permisos y
 * la designación del Delegado de SST con acta y mandato de hasta 2 años.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime.
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const MANAGER = { userId: "u-dep", permissions: ["prevention:cphs:view", "prevention:department:manage"] }
const VIEWER = { userId: "u-dep", permissions: ["prevention:cphs:view"] }
const NOBODY = { userId: "u-dep", permissions: [] as string[] }

const ALL: WorksiteScope = { mode: "all", ids: [] }
const CPHS_MANAGER = { userId: "u-dep", scope: ALL, permissions: ["prevention:cphs:view", "prevention:cphs:manage"] }

const EXPERT = {
  fullName: "Pía Soto Rojas",
  rut: "11.111.111-1",
  seremiRegistration: "SEREMI-2024-118",
  category: "profesional",
  weeklyHours: 44,
  contractKind: "planta",
  transitoryArt1: false,
  validFrom: "2026-01-01",
}

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

async function seedEvidence(file: string, domain: "expert" | "cphs", worksiteId: string | null = null) {
  await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
    path: `storage/${domain}-evidence/${file}`,
    domain,
    uploadedByUserId: "u-dep",
    worksiteId,
    sha256: "a".repeat(64),
    sizeBytes: 10,
    mimeType: "application/pdf",
    createdAt: new Date().toISOString(),
  })
  return `storage/${domain}-evidence/${file}`
}

beforeEach(async () => {
  await inMemoryDb.delete(schema.preventionExperts)
  await inMemoryDb.delete(schema.preventionWorksiteDelegates)
  await inMemoryDb.delete(schema.preventionEvidenceUploads)
  await inMemoryDb.delete(schema.systemSettings)
  await inMemoryDb.delete(schema.workers)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values({ id: "u-dep", name: "Prevencionista", email: "dep@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values({ id: "ws-1", name: "Faena Uno", code: "F1", isActive: true })
  await inMemoryDb.insert(schema.workers).values([
    { id: "wk-1", firstName: "Ana", lastName: "Rojas", worksiteId: "ws-1", isActive: true, createdAt: new Date().toISOString() },
  ])
})

describe("experto en prevención", () => {
  it("registra al experto y queda vigente", async () => {
    const { registerExpert } = await import("@/lib/services/prevention-department")
    const { getActiveExpert } = await import("@/lib/services/prevention-experts")
    const created = await registerExpert(EXPERT, MANAGER)
    expect(created).toMatchObject({ fullName: "Pía Soto Rojas", seremiRegistration: "SEREMI-2024-118", isActive: true })
    expect((await getActiveExpert(inMemoryDb as never, "2026-06-01"))?.id).toBe(created.id)
  })

  it("al registrar otro cierra el anterior: nunca hay dos vigentes", async () => {
    const { registerExpert } = await import("@/lib/services/prevention-department")
    const { getActiveExpert } = await import("@/lib/services/prevention-experts")
    const first = await registerExpert(EXPERT, MANAGER)
    const second = await registerExpert({ ...EXPERT, fullName: "Luis Vera Núñez", validFrom: "2026-07-01" }, MANAGER)

    const [closed] = await inMemoryDb.select().from(schema.preventionExperts).where((await import("drizzle-orm")).eq(schema.preventionExperts.id, first.id))
    expect(closed?.validTo).toBe("2026-06-30")
    expect((await getActiveExpert(inMemoryDb as never, "2026-06-30"))?.id).toBe(first.id)
    expect((await getActiveExpert(inMemoryDb as never, "2026-07-01"))?.id).toBe(second.id)
  })

  it("rechaza una designación que empieza antes que la vigente", async () => {
    const { registerExpert } = await import("@/lib/services/prevention-department")
    await registerExpert(EXPERT, MANAGER)
    await expect(registerExpert({ ...EXPERT, fullName: "Otra Persona", validFrom: "2025-06-01" }, MANAGER))
      .rejects.toThrow(/Ya hay un experto designado/)
  })

  it("termina la designación y deja de ser vigente después del término", async () => {
    const { registerExpert, endExpert } = await import("@/lib/services/prevention-department")
    const { getActiveExpert } = await import("@/lib/services/prevention-experts")
    const created = await registerExpert(EXPERT, MANAGER)
    await expect(endExpert({ expertId: created.id, endedOn: "2025-12-31", reason: "Fecha anterior al inicio" }, MANAGER))
      .rejects.toThrow(/anterior al inicio/)
    await endExpert({ expertId: created.id, endedOn: "2026-03-31", reason: "Renuncia voluntaria" }, MANAGER)
    expect(await getActiveExpert(inMemoryDb as never, "2026-03-31")).not.toBeNull()
    expect(await getActiveExpert(inMemoryDb as never, "2026-04-01")).toBeNull()
  })

  it("la baja saca el registro de la vigencia sin borrarlo", async () => {
    const { registerExpert, deactivateExpert } = await import("@/lib/services/prevention-department")
    const { getActiveExpert } = await import("@/lib/services/prevention-experts")
    const created = await registerExpert(EXPERT, MANAGER)
    await deactivateExpert({ expertId: created.id, reason: "Se cargó por error" }, MANAGER)
    expect(await getActiveExpert(inMemoryDb as never, "2026-06-01")).toBeNull()
    expect(await inMemoryDb.select().from(schema.preventionExperts)).toHaveLength(1)
  })

  it("liga la constancia de inscripción subida en el dominio expert", async () => {
    const { registerExpert } = await import("@/lib/services/prevention-department")
    const file = await seedEvidence("insc.pdf", "expert")
    const created = await registerExpert({ ...EXPERT, seremiRegistrationPath: file }, MANAGER)
    expect(created.seremiRegistrationPath).toBe(file)
    await expect(registerExpert({ ...EXPERT, fullName: "Luis Vera Núñez", validFrom: "2026-07-01", seremiRegistrationPath: file }, MANAGER))
      .rejects.toThrow(/ya respalda/)
    await expect(registerExpert({ ...EXPERT, fullName: "Luis Vera Núñez", validFrom: "2026-07-01", seremiRegistrationPath: "storage/expert-evidence/inventada.pdf" }, MANAGER))
      .rejects.toThrow(/subido a la plataforma/)
  })

  it("valida RUT, horas y categoría", async () => {
    const { registerExpert } = await import("@/lib/services/prevention-department")
    await expect(registerExpert({ ...EXPERT, rut: "11.111.111-9" }, MANAGER)).rejects.toThrow()
    await expect(registerExpert({ ...EXPERT, weeklyHours: 80 }, MANAGER)).rejects.toThrow()
    await expect(registerExpert({ ...EXPERT, category: "otro" }, MANAGER)).rejects.toThrow()
  })
})

describe("perfil preventivo y permisos", () => {
  const PROFILE = {
    adminOrganization: "achs",
    additionalContributionRate: "0,85",
    legalRepresentativeName: "Mario Pérez",
    legalRepresentativeRut: "11.111.111-1",
    headcountDeclared: 120,
    preventionPhone: "+56 9 1234 5678",
  }

  it("guarda y lee el perfil", async () => {
    const { savePreventionProfile } = await import("@/lib/services/prevention-department")
    const { getPreventionCompanyProfile } = await import("@/lib/services/system-settings")
    await savePreventionProfile(PROFILE, MANAGER)
    expect(await getPreventionCompanyProfile()).toEqual(PROFILE)
  })

  it("el teléfono de Prevención se valida y no se pierde al guardar sin él", async () => {
    const { savePreventionProfile } = await import("@/lib/services/prevention-department")
    const { getPreventionCompanyProfile, setPreventionCompanyProfile } = await import("@/lib/services/system-settings")
    await expect(savePreventionProfile({ ...PROFILE, preventionPhone: "llamar a Juan" }, MANAGER)).rejects.toThrow(/teléfono de Prevención/)
    await savePreventionProfile(PROFILE, MANAGER)
    const { preventionPhone: _omitted, ...withoutPhone } = PROFILE
    await setPreventionCompanyProfile({ ...withoutPhone, adminOrganization: "achs" }, { userId: MANAGER.userId })
    expect((await getPreventionCompanyProfile()).preventionPhone).toBe("+56 9 1234 5678")
  })

  it("rechaza una cotización fuera de rango", async () => {
    const { savePreventionProfile } = await import("@/lib/services/prevention-department")
    await expect(savePreventionProfile({ ...PROFILE, additionalContributionRate: "9" }, MANAGER)).rejects.toThrow()
  })

  it("sin prevention:department:manage no edita nada", async () => {
    const { savePreventionProfile, registerExpert, endExpert, deactivateExpert } = await import("@/lib/services/prevention-department")
    await expect(savePreventionProfile(PROFILE, VIEWER)).rejects.toThrow(/permiso/)
    await expect(registerExpert(EXPERT, VIEWER)).rejects.toThrow(/permiso/)
    await expect(endExpert({ expertId: "x", endedOn: "2026-01-01", reason: "Motivo válido" }, VIEWER)).rejects.toThrow(/permiso/)
    await expect(deactivateExpert({ expertId: "x", reason: "Motivo válido" }, VIEWER)).rejects.toThrow(/permiso/)
  })

  it("quien no tiene ni ver ni administrar no lee el resumen; quien ve, sí", async () => {
    const { getDepartmentSummary } = await import("@/lib/services/prevention-department")
    await expect(getDepartmentSummary(NOBODY)).rejects.toThrow(/permiso/)
    const summary = await getDepartmentSummary(VIEWER)
    expect(summary.activeExpert).toBeNull()
    expect(summary.structure.map((row) => row.id)).toContain("department")
  })

  it("con más de 100 personas declaradas y sin experto avisa que falta", async () => {
    const { savePreventionProfile, registerExpert, getDepartmentSummary } = await import("@/lib/services/prevention-department")
    await savePreventionProfile(PROFILE, MANAGER)
    expect((await getDepartmentSummary(VIEWER)).missingExpert).toBe(true)
    await registerExpert(EXPERT, MANAGER)
    const summary = await getDepartmentSummary(VIEWER)
    expect(summary.missingExpert).toBe(false)
    expect(summary.categorySuggestion).toMatchObject({ status: "ok", category: "tecnico_o_profesional" })
  })
})

describe("Delegado de SST: acta y mandato de hasta 2 años (GOB-10)", () => {
  it("rechaza la designación sin acta de la asamblea", async () => {
    const { designateDelegate } = await import("@/lib/services/prevention-cphs-organization")
    await expect(designateDelegate({ worksiteId: "ws-1", workerId: "wk-1", designatedOn: "2026-02-01" }, CPHS_MANAGER))
      .rejects.toThrow()
    await expect(designateDelegate({ worksiteId: "ws-1", workerId: "wk-1", designatedOn: "2026-02-01", assemblyMinutesPath: "storage/cphs-evidence/inventada.pdf" }, CPHS_MANAGER))
      .rejects.toThrow(/subido a la plataforma/)
  })

  it("rechaza un mandato de más de 2 años", async () => {
    const { designateDelegate } = await import("@/lib/services/prevention-cphs-organization")
    const file = await seedEvidence("acta.pdf", "cphs")
    await expect(designateDelegate({
      worksiteId: "ws-1", workerId: "wk-1", designatedOn: "2026-02-01", termEndsOn: "2028-02-02", assemblyMinutesPath: file,
    }, CPHS_MANAGER)).rejects.toThrow(/hasta 2 años/)
  })

  it("sin término toma designación + 2 años y guarda el acta", async () => {
    const { designateDelegate } = await import("@/lib/services/prevention-cphs-organization")
    const file = await seedEvidence("acta.pdf", "cphs")
    const created = await designateDelegate({
      worksiteId: "ws-1", workerId: "wk-1", designatedOn: "2026-02-01", assemblyMinutesPath: file,
    }, CPHS_MANAGER)
    expect(created.termEndsOn).toBe("2028-02-01")
    expect(created.assemblyMinutesPath).toBe(file)
  })

  it("acepta un término de exactamente 2 años y uno menor", async () => {
    const { designateDelegate, endDelegate } = await import("@/lib/services/prevention-cphs-organization")
    const file = await seedEvidence("acta.pdf", "cphs")
    const created = await designateDelegate({
      worksiteId: "ws-1", workerId: "wk-1", designatedOn: "2026-02-01", termEndsOn: "2028-02-01", assemblyMinutesPath: file,
    }, CPHS_MANAGER)
    expect(created.termEndsOn).toBe("2028-02-01")
    await endDelegate({ delegateId: created.id, expectedVersion: created.version, reason: "Cambio de delegado" }, CPHS_MANAGER)
    const file2 = await seedEvidence("acta2.pdf", "cphs")
    const second = await designateDelegate({
      worksiteId: "ws-1", workerId: "wk-1", designatedOn: "2026-06-01", termEndsOn: "2027-06-01", assemblyMinutesPath: file2,
    }, CPHS_MANAGER)
    expect(second.termEndsOn).toBe("2027-06-01")
  })
})
