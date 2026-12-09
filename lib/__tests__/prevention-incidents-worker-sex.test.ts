import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { IncidentAccess } from "@/lib/services/prevention-incidents"

/*
 * El sexo vive en la ficha del trabajador y el incidente lo copia al vincular a
 * la persona. Sin esa copia, la desagregación por sexo de los indicadores cae
 * entera en «sin dato» aunque el padrón lo tenga.
 */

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

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const USER_ID = "u-sex-1"
const WS_ID = "ws-sex-1"
const OCCURRED_AT = new Date(Date.now() - 60 * 60_000).toISOString()
const KNOWN_AT = new Date(Date.now() - 50 * 60_000).toISOString()

const access: IncidentAccess = {
  ctx: { userId: USER_ID },
  scope: { mode: "all", ids: [] },
  permissions: ["prevention:incidents:view", "prevention:incidents:report"],
}

beforeEach(async () => {
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.preventionIncidentNotifications)
  await inMemoryDb.delete(schema.preventionIncidentPeople)
  await inMemoryDb.delete(schema.preventionIncidents)
  await inMemoryDb.delete(schema.workers)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)

  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "sex@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena Sexo", code: "FSEX", isActive: true })
  await inMemoryDb.insert(schema.workers).values([
    { id: "wrk-mujer", firstName: "Rosa", lastName: "Díaz", worksiteId: WS_ID, sex: "female", position: "Operadora de grúa" },
    { id: "wrk-sin-dato", firstName: "Juan", lastName: "Soto", worksiteId: WS_ID },
  ])
})

async function reportWith(people: Array<{ workerId: string | null; sex?: "male" | "female" | "other" | null; sexPendingLegacy?: boolean }>, submission: string, opts: { directLegacy?: boolean } = {}) {
  const { reportPreventionIncident } = await import("@/lib/services/prevention-incidents")
  const res = await reportPreventionIncident({
    access,
    input: {
      clientSubmissionId: submission,
      worksiteId: WS_ID,
      companyName: "Empresa Test",
      eventType: "work_accident",
      occurredAt: OCCURRED_AT,
      knownAt: KNOWN_AT,
      location: "Planta",
      initialNarrative: "Golpe con herramienta",
      actualSeverity: "medical_treatment",
      potentialSeverity: "medium",
      // `sexPendingLegacy` sólo lo acepta un reenvío de la cola sin conexión (B4).
      ...(people.some((person) => person.sexPendingLegacy) && !opts.directLegacy ? { offlineSync: true, queuedAt: new Date().toISOString() } : {}),
      people: people.map((person, index) => ({
        ...person,
        displayLabel: `Persona ${index + 1}`,
        employerName: "Empresa Test",
        relationshipType: "employee" as const,
      })),
    },
  })
  return inMemoryDb.select().from(schema.preventionIncidentPeople)
    .where(eq(schema.preventionIncidentPeople.incidentId, res.incident.id))
    .orderBy(schema.preventionIncidentPeople.displayLabel)
}

describe("sexo del trabajador en el incidente", () => {
  it("copia el sexo del padrón a la persona vinculada", async () => {
    const [person] = await reportWith([{ workerId: "wrk-mujer" }], "sub-sex-copia")
    expect(person?.sex).toBe("female")
    // Tanda 3 (2-F): el cargo del padrón queda congelado al registrar a la persona.
    expect(person?.positionSnapshot).toBe("Operadora de grúa")
  })

  it("lo que declara el reporte prevalece sobre el padrón", async () => {
    const [person] = await reportWith([{ workerId: "wrk-mujer", sex: "other" }], "sub-sex-declarado")
    expect(person?.sex).toBe("other")
  })

  it("un trabajador sin sexo en el padrón queda sin dato", async () => {
    const people = await reportWith([{ workerId: "wrk-sin-dato" }], "sub-sex-vacio")
    expect(people.map((person) => person.sex)).toEqual([null])
  })

  // INC-05: sin vínculo al padrón no hay de dónde copiar el sexo.
  it("rechaza a un tercero sin sexo", async () => {
    await expect(reportWith([{ workerId: null }], "sub-sex-tercero-vacio")).rejects.toThrow(/sexo/i)
  })

  it("acepta a un tercero que declara su sexo y varias personas en el mismo reporte", async () => {
    const people = await reportWith([{ workerId: "wrk-mujer" }, { workerId: null, sex: "male" }, { workerId: null, sex: "other" }], "sub-sex-varias")
    expect(people.map((person) => person.sex).sort()).toEqual(["female", "male", "other"])
  })

  // Un borrador de la cola sin conexión anterior al sexo obligatorio no puede perderse.
  it("un borrador antiguo marcado entra sin sexo y queda pendiente", async () => {
    const people = await reportWith([{ workerId: null, sexPendingLegacy: true }], "sub-sex-legacy")
    expect(people.map((person) => person.sex)).toEqual([null])
  })

  it("B4: `sexPendingLegacy` desde un reporte directo (sin cola offline) se rechaza", async () => {
    await expect(reportWith([{ workerId: null, sexPendingLegacy: true }], "sub-sex-legacy-directo", { directLegacy: true })).rejects.toThrow(/sexo/i)
  })

  it("el padrón rechaza un valor fuera del catálogo", async () => {
    await expect(inMemoryDb.insert(schema.workers).values({
      id: "wrk-invalido", firstName: "X", lastName: "Y", worksiteId: WS_ID, sex: "otro",
    })).rejects.toThrow()
  })
})

describe("personas del incidente: agregar y corregir (INC-05)", () => {
  const editor: IncidentAccess = {
    ctx: { userId: USER_ID },
    scope: { mode: "all", ids: [] },
    permissions: ["prevention:incidents:view", "prevention:incidents:investigate"],
  }

  async function incidentWithLegacyPerson(submission: string) {
    const people = await reportWith([{ workerId: null, sexPendingLegacy: true }], submission)
    return { incidentId: people[0]!.incidentId, personId: people[0]!.id }
  }

  it("corrige el sexo de una persona y agrega otra del padrón con su sexo copiado", async () => {
    const { savePreventionIncidentPeople } = await import("@/lib/services/prevention-incidents")
    const { incidentId, personId } = await incidentWithLegacyPerson("sub-edit-1")
    const result = await savePreventionIncidentPeople({
      access: editor,
      input: {
        incidentId,
        people: [
          { personId, displayLabel: "Persona 1", employerName: "Empresa Test", sex: "male", relationshipType: "contractor" },
          { workerId: "wrk-mujer", displayLabel: "Rosa Díaz", employerName: "Empresa Test", relationshipType: "employee" },
        ],
      },
    })
    expect(result).toMatchObject({ added: 1, updated: 1 })
    const rows = await inMemoryDb.select().from(schema.preventionIncidentPeople).where(eq(schema.preventionIncidentPeople.incidentId, incidentId))
    expect(rows.map((row) => [row.displayLabel, row.sex]).sort()).toEqual([["Persona 1", "male"], ["Rosa Díaz", "female"]])
    const history = await inMemoryDb.select().from(schema.preventionIncidentHistory).where(eq(schema.preventionIncidentHistory.incidentId, incidentId))
    expect(history.filter((entry) => entry.changeType === "person")).toHaveLength(2)
  })

  it("exige el sexo de un tercero nuevo y permiso sobre el incidente", async () => {
    const { savePreventionIncidentPeople } = await import("@/lib/services/prevention-incidents")
    const { incidentId } = await incidentWithLegacyPerson("sub-edit-2")
    await expect(savePreventionIncidentPeople({
      access: editor,
      input: { incidentId, people: [{ displayLabel: "Visita", employerName: "Otra SpA", relationshipType: "visitor" }] },
    })).rejects.toThrow(/sexo/i)
    await expect(savePreventionIncidentPeople({
      access: { ...editor, permissions: ["prevention:incidents:view"] },
      input: { incidentId, people: [{ displayLabel: "Visita", employerName: "Otra SpA", sex: "male", relationshipType: "visitor" }] },
    })).rejects.toThrow(/fuera de alcance/i)
  })

  it("no edita un incidente cerrado", async () => {
    const { savePreventionIncidentPeople } = await import("@/lib/services/prevention-incidents")
    const { incidentId, personId } = await incidentWithLegacyPerson("sub-edit-3")
    await inMemoryDb.update(schema.preventionIncidents).set({ status: "closed" }).where(eq(schema.preventionIncidents.id, incidentId))
    await expect(savePreventionIncidentPeople({
      access: editor,
      input: { incidentId, people: [{ personId, displayLabel: "Persona 1", employerName: "Empresa Test", sex: "female", relationshipType: "employee" }] },
    })).rejects.toThrow(/cerrado/i)
  })

  it("la dotación ofrece nombre, sexo y cargo del padrón, y la bandeja cuenta a quienes no tienen sexo", async () => {
    const { listIncidentRoster, countIncidentPeopleWithoutSex } = await import("@/lib/services/prevention-incident-people")
    const roster = await listIncidentRoster([WS_ID])
    expect(roster.find((worker) => worker.id === "wrk-mujer")).toMatchObject({ name: "Rosa Díaz", sex: "female" })
    const { incidentId } = await incidentWithLegacyPerson("sub-edit-4")
    expect((await countIncidentPeopleWithoutSex([incidentId])).get(incidentId)).toBe(1)
  })
})

describe("registro del art. 73 y desagregación por sexo (GOB-06)", () => {
  it("lista una fila por persona, con «sin sexo» como categoría, y resume por sexo", async () => {
    const { getArt73Register } = await import("@/lib/services/prevention-indicadores")
    const { buildArt73SexSummary } = await import("@/lib/prevention/safety-indicators-calc")
    await reportWith([{ workerId: "wrk-mujer" }, { workerId: null, sexPendingLegacy: true }], "sub-art73-1")
    const rows = await getArt73Register(new Date(OCCURRED_AT).getFullYear(), { mode: "all", ids: [] })
    const mine = rows.filter((row) => row.worksiteName === "Faena Sexo")
    expect(mine).toHaveLength(2)
    expect(mine.map((row) => row.sex ?? "sin")).toEqual(expect.arrayContaining(["female", "sin"]))
    expect(JSON.stringify(mine)).not.toMatch(/Rosa|Díaz/)
    const summary = buildArt73SexSummary(mine)
    const accident = summary.filter((row) => row.eventType === "work_accident")
    expect(accident.map((row) => row.sex)).toEqual(["male", "female", "other", "unspecified"])
    expect(accident.find((row) => row.sex === "unspecified")?.cases).toBe(1)
    expect(accident.find((row) => row.sex === "female")?.cases).toBe(1)
  })

  it("respeta el alcance: sin faenas visibles no devuelve nada", async () => {
    const { getArt73Register } = await import("@/lib/services/prevention-indicadores")
    await reportWith([{ workerId: "wrk-mujer" }], "sub-art73-2")
    expect(await getArt73Register(new Date(OCCURRED_AT).getFullYear(), { mode: "some", ids: ["otra-faena"] })).toEqual([])
    expect(await getArt73Register(new Date(OCCURRED_AT).getFullYear(), { mode: "none", ids: [] })).toEqual([])
  })
})
