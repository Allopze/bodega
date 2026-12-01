import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/**
 * Hitos de la preventiva (UI-PAN-6, migración 0407): la tabla `mant_record_milestones`, la columna
 * `prior_preventive_milestone` y los CHECK que impiden un hito incoherente. La regla de cada rama
 * vive en `lib/mantencion/milestones.ts`; aquí se fija lo que la base rechaza aunque otro camino
 * (un script, una importación) lo intente.
 */

const pg = new PGlite()
const db = drizzle(pg, { schema })
const NOW = new Date().toISOString()

afterAll(async () => { await pg.close() })

async function expectRejected(operation: Promise<unknown>, expected: RegExp): Promise<void> {
  const thrown = await operation.then(() => null, (error: unknown) => error as Error & { cause?: Error })
  expect(thrown, "la base debía rechazar la fila").not.toBeNull()
  expect(`${thrown!.message}\n${thrown!.cause?.message ?? ""}`).toMatch(expected)
}

const SHAPE = /mant_record_milestones_shape_valid/
const BASIS = /mant_record_milestones_basis_valid/

async function insertRecord(id: string): Promise<void> {
  await db.insert(schema.mantRecords).values({
    id, folio: `MP-${id}`, kind: "P", vehicleId: "v-hitos",
    equipmentSnapshot: { code: "KA-001", plate: "HITO-01", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Faena Hitos", unit: "km" },
    worksiteId: "ws-hitos", reading: 80_500, unit: "km", workDate: "2026-11-01",
    registeredBy: "u-jefe-hitos", executorKind: "yo", executorUserId: "u-jefe-hitos", executorWorkshopId: null,
    executorName: "Jefe de Prueba", signedAt: NOW,
    scheduleVersion: 1, scheduleNameSnapshot: "Camiones", intervalValue: 80_000, suggestedIntervalValue: 80_000, notes: "Sin novedad",
  })
}

type Milestone = typeof schema.mantRecordMilestones.$inferInsert
let seq = 0
async function insertMilestone(overrides: Partial<Milestone>): Promise<string> {
  seq += 1
  const recordId = `r-hito-${seq}`
  await insertRecord(recordId)
  await db.insert(schema.mantRecordMilestones).values({ recordId, covered: 80_000, due: 80_000, basis: "pendiente", ...overrides })
  return recordId
}

const DECIDED = { decidedBy: "u-jefe-hitos", decidedAt: NOW, reason: "Se adelantó por la parada del contrato" }

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await db.insert(schema.users).values({ id: "u-jefe-hitos", name: "Jefe de Prueba", email: "jefe-hitos@test", hashedPassword: "x", isActive: true })
  await db.insert(schema.worksites).values({ id: "ws-hitos", name: "Faena Hitos", code: "WS-HITOS", isActive: true })
  await db.insert(schema.fuelEquipmentTypes).values({ id: "fet-hitos", slug: "t-camion-hitos", name: "Camión", category: "truck", defaultMeterType: "odometer" })
  await db.insert(schema.mantBrands).values({ id: "b-hitos", name: "Scania", nameKey: "scania" })
  await db.insert(schema.fuelVehicles).values({ id: "v-hitos", plate: "HITO-01", code: "KA-001", type: "Camión", equipmentTypeId: "fet-hitos", worksiteId: "ws-hitos", isActive: true })
}, 60_000)

describe("tabla mant_record_milestones (migración 0407)", () => {
  it("la tabla, el índice parcial de por confirmar y la columna de la declarada existen", async () => {
    const table = await pg.query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'mant_record_milestones' order by ordinal_position`)
    expect(table.rows.map((row) => row.column_name)).toEqual(["record_id", "covered", "due", "basis", "review_code", "reason", "decided_by", "decided_at", "created_at", "updated_at"])
    const index = await pg.query<{ indexdef: string }>(`select indexdef from pg_indexes where indexname = 'mant_record_milestones_review_idx'`)
    expect(index.rows[0]?.indexdef).toMatch(/WHERE \(?\(?basis\)?(::text)? = 'por_confirmar'/)
    const column = await pg.query<{ is_nullable: string }>(`select is_nullable from information_schema.columns where table_name = 'mant_equipment_profiles' and column_name = 'prior_preventive_milestone'`)
    expect(column.rows[0]?.is_nullable).toBe("YES")
  })

  it("acepta cada forma válida: pendiente, salto, ancla, repetida, migrada, confirmada y por confirmar", async () => {
    await insertMilestone({ basis: "pendiente", covered: 80_000, due: 80_000 })
    await insertMilestone({ basis: "migrada", covered: 40_000, due: 40_000 })
    await insertMilestone({ basis: "ancla", covered: 120_000, due: 120_000 })
    await insertMilestone({ basis: "salto", covered: 120_000, due: 80_000, ...DECIDED })
    await insertMilestone({ basis: "repetida", covered: 40_000, due: 80_000 })
    await insertMilestone({ basis: "confirmada", covered: 80_000, due: 80_000, ...DECIDED })
    await insertMilestone({ basis: "por_confirmar", covered: null, due: null, reviewCode: "servicio_no_calza" })
    await insertMilestone({ basis: "por_confirmar", covered: null, due: 80_000, reviewCode: "servicio_distinto" })
    const rows = await db.select().from(schema.mantRecordMilestones)
    expect(rows.filter((row) => row.basis === "por_confirmar")).toHaveLength(2)
  })

  it("rechaza una base desconocida", async () => {
    await expectRejected(insertMilestone({ basis: "inventada" }), BASIS)
  })

  it("rechaza un salto sin motivo, sin quién o con motivo corto", async () => {
    await expectRejected(insertMilestone({ basis: "salto", covered: 120_000, due: 80_000 }), SHAPE)
    await expectRejected(insertMilestone({ basis: "salto", covered: 120_000, due: 80_000, decidedBy: "u-jefe-hitos", decidedAt: NOW, reason: "corto" }), SHAPE)
    await expectRejected(insertMilestone({ basis: "salto", covered: 120_000, due: 80_000, reason: DECIDED.reason }), SHAPE)
    await expectRejected(insertMilestone({ basis: "confirmada", covered: 80_000, due: 80_000, decidedBy: "u-jefe-hitos", decidedAt: NOW, reason: "        " }), SHAPE)
  })

  it("rechaza un salto que no avanza (covered ≤ due)", async () => {
    await expectRejected(insertMilestone({ basis: "salto", covered: 80_000, due: 80_000, ...DECIDED }), SHAPE)
    await expectRejected(insertMilestone({ basis: "salto", covered: 40_000, due: 80_000, ...DECIDED }), SHAPE)
  })

  it("rechaza por confirmar con covered, sin código o con código sin ser por confirmar", async () => {
    await expectRejected(insertMilestone({ basis: "por_confirmar", covered: 80_000, due: 80_000, reviewCode: "servicio_no_calza" }), SHAPE)
    await expectRejected(insertMilestone({ basis: "por_confirmar", covered: null, due: null, reviewCode: null }), SHAPE)
    await expectRejected(insertMilestone({ basis: "pendiente", covered: 80_000, due: 80_000, reviewCode: "servicio_no_calza" }), SHAPE)
  })

  it("rechaza una repetida con covered ≥ due y una pendiente o migrada con covered ≠ due", async () => {
    await expectRejected(insertMilestone({ basis: "repetida", covered: 80_000, due: 80_000 }), SHAPE)
    await expectRejected(insertMilestone({ basis: "repetida", covered: 120_000, due: 80_000 }), SHAPE)
    await expectRejected(insertMilestone({ basis: "pendiente", covered: 120_000, due: 80_000 }), SHAPE)
    await expectRejected(insertMilestone({ basis: "migrada", covered: 80_000, due: null }), SHAPE)
  })

  it("rechaza hitos no positivos", async () => {
    await expectRejected(insertMilestone({ basis: "pendiente", covered: 0, due: 0 }), SHAPE)
    await expectRejected(insertMilestone({ basis: "pendiente", covered: -40_000, due: -40_000 }), SHAPE)
  })

  it("borrar el registro borra su hito (ON DELETE CASCADE)", async () => {
    const recordId = await insertMilestone({ basis: "pendiente", covered: 80_000, due: 80_000 })
    await db.delete(schema.mantRecords).where(eq(schema.mantRecords.id, recordId))
    expect(await db.select().from(schema.mantRecordMilestones).where(eq(schema.mantRecordMilestones.recordId, recordId))).toEqual([])
  })

  it("no se puede borrar a quien decidió un salto (ON DELETE RESTRICT)", async () => {
    await db.insert(schema.users).values({ id: "u-decide", name: "Quien decide", email: "decide@test", hashedPassword: "x", isActive: true })
    await insertMilestone({ basis: "salto", covered: 120_000, due: 80_000, decidedBy: "u-decide", decidedAt: NOW, reason: DECIDED.reason })
    await expectRejected(db.delete(schema.users).where(eq(schema.users.id, "u-decide")), /decided_by|foreign key|violates/i)
  })
})

describe("columna mant_equipment_profiles.prior_preventive_milestone (migración 0407)", () => {
  async function profile(id: string, extra: Partial<typeof schema.mantEquipmentProfiles.$inferInsert>) {
    await db.insert(schema.fuelVehicles).values({ id, plate: `P-${id}`, code: `C-${id}`, type: "Camión", equipmentTypeId: "fet-hitos", worksiteId: "ws-hitos", isActive: true })
    await db.insert(schema.mantEquipmentProfiles).values({ vehicleId: id, brandId: "b-hitos", ...extra })
  }

  it("acepta nulo, con la declarada y sin las otras tres columnas (las ya cargadas no lo tenían)", async () => {
    await profile("v-p1", {})
    await profile("v-p2", { priorPreventiveDate: "2026-08-20", priorPreventiveReading: 414_394, priorPreventiveInterval: 40_000, priorPreventiveEvidence: "OT 35513" })
    await profile("v-p3", { priorPreventiveDate: "2026-08-20", priorPreventiveReading: 414_394, priorPreventiveInterval: 40_000, priorPreventiveEvidence: "OT 35513", priorPreventiveMilestone: 400_000 })
    const [row] = await db.select().from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, "v-p3"))
    expect(row?.priorPreventiveMilestone).toBe(400_000)
  })

  it("rechaza un hito no positivo o sin declarada", async () => {
    await expectRejected(profile("v-p4", { priorPreventiveDate: "2026-08-20", priorPreventiveReading: 1, priorPreventiveInterval: 40_000, priorPreventiveEvidence: "OT 1", priorPreventiveMilestone: 0 }), /mant_equipment_profiles_prior_milestone_valid/)
    await expectRejected(profile("v-p5", { priorPreventiveMilestone: 40_000 }), /mant_equipment_profiles_prior_milestone_valid/)
  })
})

describe("la migración no toca los registros existentes", () => {
  it("el SQL de la 0407 es sólo DDL aditiva: ninguna sentencia escribe en mant_records ni en otra fila", () => {
    const dir = path.resolve(process.cwd(), "db/migrations")
    const file = readdirSync(dir).find((name) => name.startsWith("0407_") && name.endsWith(".sql"))
    expect(file).toBeDefined()
    const statements = readFileSync(path.join(dir, file!), "utf8").split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)
    for (const statement of statements) {
      expect(statement).toMatch(/^(CREATE TABLE "mant_record_milestones"|ALTER TABLE "mant_(record_milestones|equipment_profiles)" ADD (COLUMN|CONSTRAINT)|CREATE INDEX "mant_record_milestones_review_idx")/)
    }
  })
})
