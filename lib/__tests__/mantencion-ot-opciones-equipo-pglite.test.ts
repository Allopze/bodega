import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { MantViewer } from "@/lib/services/mantencion/access"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Opciones de equipo para una OT (`listWorkOrderEquipmentOptions`) contra Postgres de verdad. La ficha de un equipo
 * pide uno solo con `vehicleId`, y el filtro va en SQL (UI-FIC-12): no carga todos los equipos del alcance para
 * quedarse con uno. Sin ese parámetro, la lista es la de siempre.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __otOpcionesDb?: DB }
testGlobal.__otOpcionesDb = testDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__otOpcionesDb }, get Tx() { return undefined } }))

const { listWorkOrderEquipmentOptions } = await import("@/lib/services/mantencion/work-orders/query")

/** Jefatura: ve todas las OT del alcance. */
const GLOBAL: MantViewer = { userId: IDS.jefe, email: null, permissions: ["mant:ot:view_all"], worksiteIds: [], isGlobal: true }
/** Supervisor de la faena Biodiversa: sólo sus equipos. */
const SCOPED_BIO: MantViewer = { userId: IDS.supBio, email: null, permissions: ["mant:ot:view_worksite"], worksiteIds: [IDS.wsBio], isGlobal: false }

/**
 * Ids ordenados para comparar. Del fixture compartido: `truckBio` y `machineBio` están en Biodiversa, `truckCho` en
 * Cholguán, `truckAra` en Arauco, y `retired` está dado de baja (sin perfil, inactivo).
 */
const ids = (rows: ReadonlyArray<{ id: string }>) => rows.map((row) => row.id).sort()

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
})

describe("opciones de equipo de una OT", () => {
  it("sin filtro, quien ve todas las OT recibe todos los equipos con perfil y activos", async () => {
    const rows = await listWorkOrderEquipmentOptions(GLOBAL)
    expect(ids(rows)).toEqual(ids([{ id: IDS.machineBio }, { id: IDS.truckAra }, { id: IDS.truckBio }, { id: IDS.truckCho }]))
  })

  it("con `vehicleId`, devuelve sólo ese equipo, con su unidad", async () => {
    const rows = await listWorkOrderEquipmentOptions(GLOBAL, { vehicleId: IDS.truckCho })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: IDS.truckCho, worksiteId: IDS.wsCho, unit: "km" })
  })

  it("un equipo de unidad en horas trae su unidad", async () => {
    const rows = await listWorkOrderEquipmentOptions(GLOBAL, { vehicleId: IDS.machineBio })
    expect(rows).toEqual([expect.objectContaining({ id: IDS.machineBio, unit: "h" })])
  })

  it("un id que no existe, o un equipo dado de baja, no devuelve nada", async () => {
    expect(await listWorkOrderEquipmentOptions(GLOBAL, { vehicleId: "no-existe" })).toEqual([])
    expect(await listWorkOrderEquipmentOptions(GLOBAL, { vehicleId: IDS.retired })).toEqual([])
  })

  it("el alcance se aplica igual con el filtro: un equipo de otra faena no aparece para quien sólo ve Biodiversa", async () => {
    expect(await listWorkOrderEquipmentOptions(SCOPED_BIO, { vehicleId: IDS.truckCho })).toEqual([])
    expect(ids(await listWorkOrderEquipmentOptions(SCOPED_BIO, { vehicleId: IDS.truckBio }))).toEqual([IDS.truckBio])
  })

  it("sin filtro, quien ve sólo Biodiversa sigue recibiendo sólo sus equipos", async () => {
    expect(ids(await listWorkOrderEquipmentOptions(SCOPED_BIO))).toEqual(ids([{ id: IDS.machineBio }, { id: IDS.truckBio }]))
  })
})
