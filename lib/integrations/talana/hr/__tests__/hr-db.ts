/** Base de las pruebas PGlite del traslado: la siembra común, volver a ella en cada prueba y Talana diciendo lo mismo. */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { asc, eq } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite"
import * as schema from "@/db/schema"
import { seedHrFixture } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { FakeTalana, rawBalance, rawContract, rawPerson } from "./fake-talana"

/** Lo que escribe el módulo, menos las corridas. */
const TABLES = ["hr_worksites", "hr_people", "hr_contracts", "hr_absences", "hr_vacation_entries", "hr_talana_outbox", "hr_documents"]

export interface HrSeed {
  worksites: Array<typeof schema.hrWorksites.$inferSelect>
  people: Array<typeof schema.hrPeople.$inferSelect>
  entries: Array<typeof schema.hrVacationEntries.$inferSelect>
}

/** Lo sembrado que las pruebas cambian: se lee una vez y se repone antes de cada una. */
export async function readHrSeed(db: PgliteDatabase<typeof schema>): Promise<HrSeed> {
  return {
    worksites: await db.select().from(schema.hrWorksites), people: await db.select().from(schema.hrPeople),
    entries: await db.select().from(schema.hrVacationEntries),
  }
}

export async function resetHrSeed(db: PgliteDatabase<typeof schema>, seed: HrSeed, exec: (statements: string) => Promise<unknown>): Promise<void> {
  await exec(`
    UPDATE hr_absences SET replaces_absence_id = NULL;
    DELETE FROM hr_documents; DELETE FROM hr_talana_outbox; DELETE FROM hr_vacation_entries; DELETE FROM hr_absences; DELETE FROM hr_contracts;
    DELETE FROM hr_transfer_runs; DELETE FROM hr_people; DELETE FROM hr_worksites; DELETE FROM user_invitations;
    DELETE FROM notifications; DELETE FROM audit_log;
    DELETE FROM workers WHERE id LIKE 'w-extra-%'; UPDATE workers SET is_active = true;
    UPDATE workers SET worksite_id = CASE id WHEN 'w-hr-tomas' THEN 'ws-hr-b' ELSE 'ws-hr-a' END; UPDATE users SET is_active = true;
  `)
  await db.insert(schema.hrWorksites).values(seed.worksites)
  await db.insert(schema.hrPeople).values(seed.people)
  await db.insert(schema.hrVacationEntries).values(seed.entries)
}

export function openHrDb() {
  const pg = new PGlite()
  const db = drizzle(pg, { schema })
  const testGlobal = globalThis as unknown as { __db?: unknown }
  testGlobal.__db = db
  let seeded: HrSeed

  return {
    pg, db,
    async seed() {
      await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
      await seedHrFixture(db)
      seeded = await readHrSeed(db)
    },
    reset: () => resetHrSeed(db, seeded, (statements) => pg.exec(statements)),
    async close() {
      delete testGlobal.__db
      await pg.close()
    },
    /** Todo lo guardado, sin las corridas ni su registro: dos fotos iguales es que no se escribió nada. */
    async dump(): Promise<string> {
      const rows = []
      for (const table of TABLES) rows.push((await pg.query(`SELECT * FROM ${table} ORDER BY 1`)).rows)
      rows.push((await pg.query("SELECT * FROM audit_log WHERE entity_type <> 'hr_transfer' ORDER BY id")).rows)
      return JSON.stringify(rows, null, 1)
    },
    /** Hasta lo que no se ve: para buscar un dato que no debía llegar. */
    async everything(): Promise<string> {
      const rows = []
      for (const table of [...TABLES, "hr_transfer_runs", "hr_transfer_items", "audit_log", "notifications"]) {
        rows.push((await pg.query(`SELECT * FROM ${table}`)).rows)
      }
      return JSON.stringify(rows)
    },
  }
}

/** Talana con lo mismo que ya está en Chome: ficha, jefatura, un contrato y el saldo de cada persona. */
export async function talanaLike(db: PgliteDatabase<typeof schema>): Promise<FakeTalana> {
  const manager = alias(schema.workers, "manager")
  const people = await db.select({ person: schema.hrPeople, rut: schema.workers.rut, worksite: schema.worksites.name, managerRut: manager.rut })
    .from(schema.hrPeople)
    .innerJoin(schema.workers, eq(schema.workers.id, schema.hrPeople.workerId))
    .innerJoin(schema.worksites, eq(schema.worksites.id, schema.workers.worksiteId))
    .leftJoin(manager, eq(manager.id, schema.hrPeople.managerWorkerId))
    .orderBy(asc(schema.hrPeople.talanaPersonId))
  const entries = await db.select().from(schema.hrVacationEntries).where(eq(schema.hrVacationEntries.kind, "apertura"))
  const talana = new FakeTalana()
  for (const { person, rut, worksite, managerRut } of people) {
    const id = person.talanaPersonId!
    if (!rut) throw new Error("La siembra trae a todos con RUT")
    const opening = (bucket: string) => entries.find((entry) => entry.workerId === person.workerId && entry.bucket === bucket)
    talana.people.push(rawPerson({ id, rut, email: person.personalEmail, phone: person.mobile ?? undefined }))
    talana.contracts.push(rawContract(id, id, rut, {
      fechaContratacion: person.seniorityOn, desde: person.seniorityOn, centroCosto: { id: 1, nombre: worksite },
      jefe: managerRut ? { id: 1, rut: managerRut, nombre: "SENSIBLE-jefatura" } : null,
    }))
    const normal = opening("normal")
    if (normal) talana.balances.push(rawBalance(id, rut, normal.days, opening("progresivo")?.days, normal.effectiveOn))
  }
  return talana
}
