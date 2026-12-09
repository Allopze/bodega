/**
 * Contratos de la Tanda 2 (Paso 0) contra la migración 0418 real:
 * `recordCommitteeDeliveries`, `suggestExtraordinaryMeeting`, `getActiveExpert`
 * y el perfil preventivo de la empresa. Fijan la idempotencia de la que dependen
 * las líneas 2-B, 2-C, 2-D y 2-E.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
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

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { recordCommitteeDeliveries, suggestExtraordinaryMeeting } = await import("@/lib/services/prevention-cphs-deliveries")
const { getActiveExpert } = await import("@/lib/services/prevention-experts")
const { getPreventionCompanyProfile, setPreventionCompanyProfile } = await import("@/lib/services/system-settings")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

beforeEach(async () => {
  await inMemoryDb.delete(schema.preventionCommitteeMeetingSuggestions)
  await inMemoryDb.delete(schema.preventionCommitteeDocumentDeliveries)
  await inMemoryDb.delete(schema.preventionCommittees)
  await inMemoryDb.delete(schema.preventionExperts)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-1", name: "Faena A", code: "FA", isActive: true },
    { id: "ws-2", name: "Faena B", code: "FB", isActive: true },
    { id: "ws-3", name: "Faena sin comité", code: "FC", isActive: true },
  ])
  await inMemoryDb.insert(schema.users).values([
    { id: "u-prev", name: "Prevencionista", email: "prev@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.preventionCommittees).values([
    { id: "c-1", worksiteId: "ws-1", name: "CPHS Faena A", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: "u-prev" },
    { id: "c-2", worksiteId: "ws-2", name: "CPHS Faena B", constitutedOn: "2026-02-10", mandateEndsOn: "2028-02-10", createdByUserId: "u-prev" },
  ])
})

describe("recordCommitteeDeliveries", () => {
  const item = { kind: "informe_mensual" as const, refType: "pdtp_period_closure", refId: "pc-2026-11", title: "Informe de noviembre", deliveredOn: "2026-12-05" }

  it("entrega a todos los comités activos y no duplica al reintentar", async () => {
    const first = await recordCommitteeDeliveries(inMemoryDb as never, { target: { allActive: true }, items: [item], actorUserId: "u-prev" })
    expect(first.committeeIds.sort()).toEqual(["c-1", "c-2"])
    expect(first.inserted).toBe(2)

    const again = await recordCommitteeDeliveries(inMemoryDb as never, { target: { allActive: true }, items: [item], actorUserId: "u-prev" })
    expect(again.inserted).toBe(0)
    expect(await inMemoryDb.select().from(schema.preventionCommitteeDocumentDeliveries)).toHaveLength(2)
  })

  it("resuelve el comité por faena y no falla si la faena no tiene", async () => {
    const one = await recordCommitteeDeliveries(inMemoryDb as never, { target: { worksiteId: "ws-1" }, items: [item], actorUserId: "u-prev" })
    expect(one).toEqual({ committeeIds: ["c-1"], inserted: 1 })
    const none = await recordCommitteeDeliveries(inMemoryDb as never, { target: { worksiteId: "ws-3" }, items: [item], actorUserId: "u-prev" })
    expect(none).toEqual({ committeeIds: [], inserted: 0 })
  })
})

describe("suggestExtraordinaryMeeting", () => {
  it("sugiere una vez por hecho y devuelve la misma sugerencia al repetir", async () => {
    const first = await suggestExtraordinaryMeeting(inMemoryDb as never, { worksiteId: "ws-1", reason: "accidente_grave", sourceRef: "incident:ev-1" })
    expect(first?.created).toBe(true)
    expect(first?.committeeId).toBe("c-1")
    const again = await suggestExtraordinaryMeeting(inMemoryDb as never, { worksiteId: "ws-1", reason: "accidente_grave", sourceRef: "incident:ev-1" })
    expect(again).toEqual({ suggestionId: first?.suggestionId, committeeId: "c-1", created: false })
    expect(await inMemoryDb.select().from(schema.preventionCommitteeMeetingSuggestions)).toHaveLength(1)
  })

  it("devuelve null sin comité activo en la faena", async () => {
    expect(await suggestExtraordinaryMeeting(inMemoryDb as never, { worksiteId: "ws-3", reason: "riesgo_grave_inminente", sourceRef: "imminent_risk:r-1" })).toBeNull()
  })
})

describe("getActiveExpert", () => {
  it("toma el vigente en la fecha y descarta el vencido o inactivo", async () => {
    await inMemoryDb.insert(schema.preventionExperts).values([
      { id: "e-old", fullName: "Experta anterior", category: "tecnico", contractKind: "planta", validFrom: "2024-01-01", validTo: "2025-12-31", createdByUserId: "u-prev" },
      { id: "e-now", fullName: "Experto vigente", category: "profesional", contractKind: "planta", validFrom: "2026-01-01", createdByUserId: "u-prev" },
      { id: "e-off", fullName: "Experto dado de baja", category: "profesional", contractKind: "externo", validFrom: "2026-06-01", isActive: false, createdByUserId: "u-prev" },
    ])
    expect((await getActiveExpert(inMemoryDb as never, "2026-12-09"))?.id).toBe("e-now")
    expect((await getActiveExpert(inMemoryDb as never, "2025-06-01"))?.id).toBe("e-old")
    expect(await getActiveExpert(inMemoryDb as never, "2023-06-01")).toBeNull()
  })
})

describe("perfil preventivo de la empresa", () => {
  it("parte vacío, guarda normalizado y deja auditoría", async () => {
    expect(await getPreventionCompanyProfile(inMemoryDb as never)).toEqual({
      adminOrganization: null, additionalContributionRate: "", legalRepresentativeName: "", legalRepresentativeRut: "", headcountDeclared: null, preventionPhone: "",
    })
    const saved = await setPreventionCompanyProfile({
      adminOrganization: "mutual", additionalContributionRate: " 0,85 ", legalRepresentativeName: "Representante Legal", legalRepresentativeRut: "11.111.111-1", headcountDeclared: 132,
    }, { userId: "u-prev" }, inMemoryDb as never)
    expect(saved.additionalContributionRate).toBe("0,85")
    expect(await getPreventionCompanyProfile(inMemoryDb as never)).toEqual(saved)
    const audits = await inMemoryDb.select().from(schema.auditLog)
    expect(audits.map((row) => row.entityId)).toEqual(["prevention_company_profile"])
  })
})
