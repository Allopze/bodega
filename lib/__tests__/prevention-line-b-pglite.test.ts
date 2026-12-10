/**
 * Cierre de Prevención normativa, línea B: antigüedad de la persona del incidente
 * (INC-05), cierre bloqueado sin sexo (INC-05), denominadores por sexo desde
 * Talana (GOB-06) y acta de fiscalización con archivo (INC-20).
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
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
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/services/pdtp-adapters/external-engagement-accreditation-connector", () => ({ onExternalEngagementClosed: vi.fn() }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const USER_ID = "u-lb-1"
const WS_ID = "ws-lb-1"
const OCCURRED_AT = "2026-12-01T15:00:00.000Z"
const KNOWN_AT = "2026-12-01T15:10:00.000Z"

beforeEach(async () => {
  await pg.exec("set time zone 'UTC'")
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.preventionExternalEngagements)
  await inMemoryDb.delete(schema.preventionEvidenceUploads)
  await inMemoryDb.delete(schema.safetyIndicatorDenominators)
  await inMemoryDb.delete(schema.talanaContracts)
  await inMemoryDb.delete(schema.talanaWorkerLinks)
  await inMemoryDb.delete(schema.preventionIncidentNotifications)
  await inMemoryDb.delete(schema.preventionIncidentPeople)
  await inMemoryDb.delete(schema.preventionIncidents)
  await inMemoryDb.delete(schema.workers)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "lb@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena B", code: "FLB", isActive: true })
})

let contractSeq = 1000
async function seedTalanaWorker(args: { id: string; rut: string; sex: "female" | "male" | null; startsOn: string; endsOn?: string | null }) {
  await inMemoryDb.insert(schema.workers).values({ id: args.id, firstName: args.id, lastName: "Test", worksiteId: WS_ID, sex: args.sex })
  await inMemoryDb.insert(schema.talanaWorkerLinks).values({ rut: args.rut, workerId: args.id })
  await inMemoryDb.insert(schema.talanaContracts).values({
    talanaContractId: contractSeq++,
    rut: args.rut,
    rutValid: true,
    startsOn: args.startsOn,
    endsOn: args.endsOn ?? null,
    finiquitado: Boolean(args.endsOn),
    listedActive: !args.endsOn,
  })
}

describe("INC-05: antigüedad de la persona del incidente", () => {
  const editor: IncidentAccess = {
    ctx: { userId: USER_ID },
    scope: { mode: "all", ids: [] },
    permissions: ["prevention:incidents:view", "prevention:incidents:report", "prevention:incidents:investigate"],
  }

  it("al reportar, congela los meses entre el inicio del contrato de Talana y el evento", async () => {
    await seedTalanaWorker({ id: "wrk-a", rut: "11111111-1", sex: "female", startsOn: "2024-12-15" })
    const { reportPreventionIncident } = await import("@/lib/services/prevention-incidents")
    const res = await reportPreventionIncident({
      access: editor,
      input: {
        clientSubmissionId: "lb-seniority-1", worksiteId: WS_ID, companyName: "Empresa", eventType: "work_accident",
        occurredAt: OCCURRED_AT, knownAt: KNOWN_AT, location: "Planta", initialNarrative: "Golpe con herramienta en planta", actualSeverity: "medical_treatment", potentialSeverity: "medium",
        people: [{ workerId: "wrk-a", displayLabel: "Ana Pérez", employerName: "Empresa", relationshipType: "employee" }],
      },
    })
    const [person] = await inMemoryDb.select().from(schema.preventionIncidentPeople).where(eq(schema.preventionIncidentPeople.incidentId, res.incident.id))
    // 15-12-2024 → 01-12-2026: 23 meses completos.
    expect(person?.seniorityMonths).toBe(23)
  })

  it("al agregar una persona del padrón a un incidente ya reportado, también", async () => {
    await seedTalanaWorker({ id: "wrk-b", rut: "22222222-2", sex: "male", startsOn: "2026-06-01" })
    const { reportPreventionIncident, savePreventionIncidentPeople } = await import("@/lib/services/prevention-incidents")
    const res = await reportPreventionIncident({
      access: editor,
      input: {
        clientSubmissionId: "lb-seniority-2", worksiteId: WS_ID, companyName: "Empresa", eventType: "work_accident",
        occurredAt: OCCURRED_AT, knownAt: KNOWN_AT, location: "Planta", initialNarrative: "Golpe con herramienta en planta", actualSeverity: "medical_treatment", potentialSeverity: "medium",
        people: [{ workerId: null, sex: "other", displayLabel: "Visita", employerName: "Otra", relationshipType: "visitor" }],
      },
    })
    await savePreventionIncidentPeople({
      access: editor,
      input: { incidentId: res.incident.id, people: [{ workerId: "wrk-b", displayLabel: "Beto Díaz", employerName: "Empresa", relationshipType: "employee" }] },
    })
    const rows = await inMemoryDb.select().from(schema.preventionIncidentPeople).where(eq(schema.preventionIncidentPeople.incidentId, res.incident.id))
    expect(rows.find((row) => row.displayLabel === "Beto Díaz")?.seniorityMonths).toBe(6)
    expect(rows.find((row) => row.displayLabel === "Visita")?.seniorityMonths).toBeNull()
  })

  it("seniorityMonthsAt cuenta meses completos y no inventa sin fecha de inicio", async () => {
    const { seniorityMonthsAt } = await import("@/lib/services/prevention-incidents")
    expect(seniorityMonthsAt("2026-11-30", "2026-12-29T15:00:00.000Z")).toBe(0)
    expect(seniorityMonthsAt("2026-11-29", "2026-12-29T15:00:00.000Z")).toBe(1)
    expect(seniorityMonthsAt(null, "2026-12-29T15:00:00.000Z")).toBeNull()
    expect(seniorityMonthsAt("2027-01-01", "2026-12-29T15:00:00.000Z")).toBeNull()
  })
})

describe("INC-05: el cierre se bloquea sin sexo registrado", () => {
  const closing = (extra: { peopleWithoutSexCount?: number; incidentCreatedAt?: string | null }) => import("@/lib/services/prevention-incidents").then(({ assertIncidentTransition }) => () => assertIncidentTransition({
    incident: { status: "pending_verification", eventType: "work_accident", actualSeverity: "lost_time", potentialSeverity: "high", isFatalOrSerious: false, immediateMeasures: "Área aislada y atención" },
    toStatus: "closed", permissions: ["prevention:incidents:close"], investigationCompleted: true, investigationCompletedByUserId: "otro", actorUserId: USER_ID,
    capaStatuses: ["closed"], notificationLanes: [], ...extra,
  }))

  it("bloquea un incidente nuevo con personas sin sexo y dice cómo resolverlo", async () => {
    const { SEX_REQUIRED_EFFECTIVE_AT } = await import("@/lib/services/prevention-incidents")
    const run = await closing({ peopleWithoutSexCount: 2, incidentCreatedAt: new Date(new Date(SEX_REQUIRED_EFFECTIVE_AT).getTime() + 86_400_000).toISOString() })
    expect(run).toThrow(/2 personas del incidente no tienen sexo registrado.*Edita las personas/)
  })

  it("no bloquea a los incidentes anteriores al corte ni a los que tienen todo el sexo", async () => {
    const { SEX_REQUIRED_EFFECTIVE_AT } = await import("@/lib/services/prevention-incidents")
    const before = new Date(new Date(SEX_REQUIRED_EFFECTIVE_AT).getTime() - 86_400_000).toISOString()
    const after = new Date(new Date(SEX_REQUIRED_EFFECTIVE_AT).getTime() + 86_400_000).toISOString()
    expect((await closing({ peopleWithoutSexCount: 1, incidentCreatedAt: before }))).not.toThrow()
    expect((await closing({ peopleWithoutSexCount: 0, incidentCreatedAt: after }))).not.toThrow()
  })
})

describe("GOB-06: denominadores por sexo desde Talana", () => {
  it("cuenta contratos vigentes en el mes, sin duplicar personas, y prorratea las horas", async () => {
    await seedTalanaWorker({ id: "wrk-f1", rut: "30000001-1", sex: "female", startsOn: "2025-01-01" })
    await seedTalanaWorker({ id: "wrk-f2", rut: "30000002-2", sex: "female", startsOn: "2025-01-01", endsOn: "2026-11-15" }) // terminó antes del mes
    await seedTalanaWorker({ id: "wrk-m1", rut: "30000003-3", sex: "male", startsOn: "2025-01-01" })
    await seedTalanaWorker({ id: "wrk-m2", rut: "30000004-4", sex: "male", startsOn: "2026-12-16" }) // entra a mitad de mes
    const { computeDenominatorsBySex } = await import("@/lib/services/prevention-indicadores")
    const result = await computeDenominatorsBySex(WS_ID, 2026, 12, 3000)
    expect(result.female.workerCount).toBe(1)
    expect(result.male.workerCount).toBe(2)
    // Días-persona: f1 31, m1 31, m2 16 (16 al 31) → total 78.
    expect(result.female.personDays).toBe(31)
    expect(result.male.personDays).toBe(47)
    expect((result.female.workedHours ?? 0) + (result.male.workedHours ?? 0)).toBeCloseTo(3000, 1)
    expect(result.female.workedHours).toBeCloseTo((3000 * 31) / 78, 1)
  })

  it("al guardar el denominador sin cifras por sexo las precarga desde Talana; si vienen, quedan manuales", async () => {
    await seedTalanaWorker({ id: "wrk-f1", rut: "30000001-1", sex: "female", startsOn: "2025-01-01" })
    await seedTalanaWorker({ id: "wrk-m1", rut: "30000003-3", sex: "male", startsOn: "2025-01-01" })
    const { upsertSafetyIndicatorDenominator } = await import("@/lib/services/prevention-indicadores")
    const access = { userId: USER_ID, scope: { mode: "all" as const, ids: [] as [] }, permissions: ["prevention:indicadores:manage"] }
    const base = {
      worksiteId: WS_ID, year: 2026, month: 12, workerCount: 2, workedHours: 400, sourceType: "rrhh", sourceReference: "Nómina diciembre",
      evidenceReference: "Folio 1", reconciliationStatus: "matched", submitForReview: false,
    }
    const created = await upsertSafetyIndicatorDenominator(base, access)
    expect(created).toMatchObject({ workerCountFemale: 1, workerCountMale: 1, bySexSource: "talana" })
    expect((created.workedHoursFemale ?? 0) + (created.workedHoursMale ?? 0)).toBeCloseTo(400, 1)

    const edited = await upsertSafetyIndicatorDenominator({ ...base, expectedVersion: created.version, workerCountFemale: 4, workerCountMale: 6, workedHoursFemale: 100, workedHoursMale: 300 }, access)
    expect(edited).toMatchObject({ workerCountFemale: 4, workerCountMale: 6, bySexSource: "manual" })
  })

  it("las tasas por sexo rotulan el grupo pequeño en vez de publicar la tasa", async () => {
    const { buildSexRates } = await import("@/lib/prevention/safety-indicators-by-sex")
    const rates = buildSexRates(
      [{ month: 12, status: "approved", workerCountFemale: 3, workerCountMale: 40, workedHoursFemale: 500, workedHoursMale: 7000 }],
      [{ sex: "female", eventType: "work_accident", inclusionStatus: "included", sexApplies: true }, { sex: "male", eventType: "work_accident", inclusionStatus: "included", sexApplies: true }],
    )
    expect(rates.find((row) => row.sex === "female")).toMatchObject({ smallGroup: true, accidentabilityRate: null, frequencyRate: null })
    expect(rates.find((row) => row.sex === "male")?.accidentabilityRate).toBeCloseTo(2.5, 5)
  })

  // El tablero pasa a `buildSexRates` las filas de la tabla tal cual (con su mes y su
  // estado): la suma por mes y la exclusión de lo rechazado dependen de esos dos campos.
  it("el tablero del año suma las faenas de cada mes y deja fuera el denominador rechazado", async () => {
    type DenominatorInsert = typeof schema.safetyIndicatorDenominators.$inferInsert
    const stamp = "2026-12-01T12:00:00.000Z"
    const denominatorRow = (id: string, worksiteId: string, month: number, extra: Partial<DenominatorInsert>): DenominatorInsert => ({
      id, worksiteId, year: 2026, month, workerCount: 0, workedHours: 0,
      sourceType: "rrhh", sourceReference: "Nómina", status: "draft", reconciliationStatus: "pending",
      createdByUserId: USER_ID, updatedByUserId: USER_ID, createdAt: stamp, updatedAt: stamp,
      ...extra,
    })
    await inMemoryDb.insert(schema.worksites).values({ id: "ws-lb-2", name: "Faena B2", code: "FLB2", isActive: true })
    await inMemoryDb.insert(schema.safetyIndicatorDenominators).values([
      // Enero, dos faenas: mujeres 3 + 4 = 7; hombres 25 + 27 = 52.
      denominatorRow("sid-gob06-a-1", WS_ID, 1, { workerCount: 28, workedHours: 3500, workerCountFemale: 3, workerCountMale: 25, workedHoursFemale: 500, workedHoursMale: 3000 }),
      denominatorRow("sid-gob06-b-1", "ws-lb-2", 1, { workerCount: 31, workedHours: 4000, workerCountFemale: 4, workerCountMale: 27, workedHoursFemale: 600, workedHoursMale: 3400 }),
      // Febrero rechazado: no es dato, aunque esté en la tabla.
      denominatorRow("sid-gob06-a-2", WS_ID, 2, { workerCount: 100, workedHours: 20_000, status: "rejected", workerCountFemale: 50, workerCountMale: 50, workedHoursFemale: 10_000, workedHoursMale: 10_000 }),
      // Marzo aprobado, una sola faena.
      denominatorRow("sid-gob06-a-3", WS_ID, 3, {
        workerCount: 26, workedHours: 1600, workerCountFemale: 6, workerCountMale: 20, workedHoursFemale: 400, workedHoursMale: 1200,
        status: "approved", reconciliationStatus: "matched", evidenceReference: "Folio 3", approvedByUserId: USER_ID, approvedAt: stamp,
      }),
    ])
    const { getCanonicalSafetyIndicatorYear } = await import("@/lib/services/prevention-indicadores")

    const view = await getCanonicalSafetyIndicatorYear(2026, { mode: "all", ids: [] })

    // La pantalla de denominadores sigue mostrando las cuatro filas, la rechazada incluida.
    expect(view.denominators).toHaveLength(4)
    const female = view.sexRates?.find((row) => row.sex === "female")
    const male = view.sexRates?.find((row) => row.sex === "male")
    // Mujeres: enero 7 y marzo 6 → 6,5 sobre 2 meses (no (3+4+50+6)/4); horas sin febrero.
    expect(female).toMatchObject({ workerAverage: 6.5, monthsWithData: 2, workedHours: 1500, smallGroup: false, cases: 0 })
    expect(male).toMatchObject({ workerAverage: 36, monthsWithData: 2, workedHours: 7600, smallGroup: false, cases: 0 })
  })
})

describe("INC-20: acta de fiscalización con archivo", () => {
  async function upload(domain: "engagement" | "cphs", name: string) {
    const storagePath = `storage/${domain === "engagement" ? "engagement-evidence" : "cphs-evidence"}/${name}`
    await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
      path: storagePath, domain, uploadedByUserId: USER_ID, worksiteId: null, sha256: "a".repeat(64), sizeBytes: 10, mimeType: "application/pdf", createdAt: new Date().toISOString(),
    })
    return storagePath
  }
  const access = { userId: USER_ID, scope: { mode: "all" as const, ids: [] as [] }, permissions: ["prevention:engagement:manage"] }
  const input = (extra: Record<string, unknown>) => ({
    worksiteId: WS_ID, kind: "fiscalizacion", direction: "received", counterpartyType: "direccion_trabajo", counterpartyName: "Inspección del Trabajo",
    occurredOn: "2026-12-02", subject: "Fiscalización", officialReference: "ACTA-1", inspectorName: "Inspector Pérez", ...extra,
  })

  it("guarda la ruta del acta y la liga a la faena", async () => {
    const { createExternalEngagement } = await import("@/lib/services/prevention-external-engagements")
    const storagePath = await upload("engagement", "acta1.pdf")
    const created = await createExternalEngagement(input({ actEvidencePath: storagePath }), access)
    expect(created.actEvidencePath).toBe(storagePath)
    const [claimed] = await inMemoryDb.select().from(schema.preventionEvidenceUploads).where(eq(schema.preventionEvidenceUploads.path, storagePath))
    expect(claimed?.worksiteId).toBe(WS_ID)
  })

  it("rechaza un archivo que no es de la plataforma o es de otro dominio", async () => {
    const { createExternalEngagement } = await import("@/lib/services/prevention-external-engagements")
    await expect(createExternalEngagement(input({ actEvidencePath: "storage/engagement-evidence/inventado.pdf" }), access)).rejects.toThrow(/subido a la plataforma/)
    const other = await upload("cphs", "otro.pdf")
    await expect(createExternalEngagement(input({ actEvidencePath: other }), access)).rejects.toThrow(/subido a la plataforma/)
  })

  it("sin archivo sigue funcionando y la coordinación ignora el campo", async () => {
    const { createExternalEngagement } = await import("@/lib/services/prevention-external-engagements")
    const noFile = await createExternalEngagement(input({}), access)
    expect(noFile.actEvidencePath).toBeNull()
    const storagePath = await upload("engagement", "acta2.pdf")
    const coordination = await createExternalEngagement({
      worksiteId: WS_ID, kind: "coordinacion", direction: "received", counterpartyType: "mandante", counterpartyName: "Mandante SA", occurredOn: "2026-12-02",
      subject: "Coordinación", infoTypes: ["riesgos"], actEvidencePath: storagePath,
    }, access)
    expect(coordination.actEvidencePath).toBeNull()
  })
})
