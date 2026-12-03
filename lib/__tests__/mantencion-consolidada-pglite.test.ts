import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { PAUTA_NAMES } from "@/lib/services/mantencion/matrices-2026/specs"
import { nameKey } from "@/lib/mantencion/normalize"
import { planillaDesdeMatrices } from "./mantencion-consolidada-planilla"
import { prepararBase, puntoDe } from "./mantencion-consolidada-fixtures"
import { validateConsolidada, type ConsolidadaSource } from "@/lib/services/mantencion/matrices-2026/consolidada-source"

/**
 * Actualización a la planilla consolidada (2026-12) contra Postgres real, en secuencia: sobre una base con las 10 pautas cargadas por
 * `applyMatrices` (versión 1), la simulación no escribe; la aplicación deja E1, E2 y N5 (versión 2 de las tres pautas de camión, con
 * su bitácora); la segunda corrida no cambia nada; una planilla inválida o una diferencia no esperada no escribe; la reversión
 * restaura todo. Los registros firmados y las OT abiertas están en `mantencion-consolidada-registros-pglite.test.ts`.
 */

const testGlobal = globalThis as typeof globalThis & { __db?: DB }
vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { applyConsolidada } = await import("@/lib/services/mantencion/matrices-2026/consolidada-apply")
type Informe = Awaited<ReturnType<typeof applyConsolidada>>

const ACTOR = "jefe.consolidada@chome.test"
const CAMH = PAUTA_NAMES.camionesHoras
const CAMK = PAUTA_NAMES.camionesKm
const PLUMA = PAUTA_NAMES.pluma
const CON_CAMION = [CAMH, CAMK, PLUMA]
const E2_TEXTO = "Solo aljibe / recolector (ampliroll y pluma: en su propia pauta)"

let pg: PGlite
let db: DB
let source: ConsolidadaSource

async function pautaId(nombre: string): Promise<string> {
  const [row] = await db.select({ id: schema.mantSchedules.id }).from(schema.mantSchedules)
    .where(and(eq(schema.mantSchedules.nameKey, nameKey(nombre)))).limit(1)
  if (!row) throw new Error(`Sin la pauta ${nombre}`)
  return row.id
}

/** Foto de lo que la carga puede tocar: pautas (versión), puntos (activo, condición, detalle, nombre), perfiles y bitácora. */
async function estadoBase() {
  const pautas = await db.select({ id: schema.mantSchedules.id, name: schema.mantSchedules.name, version: schema.mantSchedules.version })
    .from(schema.mantSchedules).orderBy(schema.mantSchedules.name)
  const puntos = await db.select({
    id: schema.mantScheduleItems.id, scheduleId: schema.mantScheduleItems.scheduleId, itemKey: schema.mantScheduleItems.itemKey,
    name: schema.mantScheduleItems.name, isActive: schema.mantScheduleItems.isActive, requires: schema.mantScheduleItems.requires,
    detail: schema.mantScheduleItems.detail,
  }).from(schema.mantScheduleItems).orderBy(schema.mantScheduleItems.id)
  const perfiles = await db.select({ vehicleId: schema.mantEquipmentProfiles.vehicleId, features: schema.mantEquipmentProfiles.features })
    .from(schema.mantEquipmentProfiles).orderBy(schema.mantEquipmentProfiles.vehicleId)
  const versiones = (await db.select({ id: schema.mantScheduleVersions.scheduleId, version: schema.mantScheduleVersions.version })
    .from(schema.mantScheduleVersions)).length
  const bitacora = (await db.select({ id: schema.auditLog.id }).from(schema.auditLog)).length
  const historia = (await db.select({ id: schema.mantEquipmentHistory.id }).from(schema.mantEquipmentHistory)).length
  return { pautas, puntos, perfiles, versiones, bitacora, historia }
}

/** Snapshot de la versión vigente (la que compara la carga) y su número. */
async function snapshotActual(nombre: string) {
  const id = await pautaId(nombre)
  const version = await versionDe(nombre)
  const [row] = await db.select({ snapshot: schema.mantScheduleVersions.snapshot }).from(schema.mantScheduleVersions)
    .where(and(eq(schema.mantScheduleVersions.scheduleId, id), eq(schema.mantScheduleVersions.version, version))).limit(1)
  return { id, version, snapshot: row!.snapshot }
}

async function versionDe(nombre: string): Promise<number> {
  const [row] = await db.select({ version: schema.mantSchedules.version }).from(schema.mantSchedules)
    .where(eq(schema.mantSchedules.id, await pautaId(nombre))).limit(1)
  return row!.version
}

async function featuresDe(codigo: string): Promise<string[]> {
  const [vehicle] = await db.select({ id: schema.fuelVehicles.id }).from(schema.fuelVehicles).where(eq(schema.fuelVehicles.code, codigo)).limit(1)
  const [perfil] = await db.select({ features: schema.mantEquipmentProfiles.features }).from(schema.mantEquipmentProfiles)
    .where(eq(schema.mantEquipmentProfiles.vehicleId, vehicle!.id)).limit(1)
  return [...(perfil?.features ?? [])]
}

beforeAll(async () => {
  pg = new PGlite()
  db = drizzle(pg, { schema }) as unknown as DB
  testGlobal.__db = db
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await prepararBase(db, ACTOR)
  source = planillaDesdeMatrices()
}, 300_000)

afterAll(async () => {
  await pg.close()
  testGlobal.__db = undefined
})

describe("planilla de prueba y simulación", () => {
  it("la planilla de prueba es coherente y la base tiene las 10 pautas en versión 1", async () => {
    expect(validateConsolidada(source)).toEqual([])
    for (const nombre of CON_CAMION) expect(await versionDe(nombre)).toBe(1)
  })

  it("la simulación dice lo que haría (E1, E2 y N5) y no escribe nada", async () => {
    const antes = await estadoBase()
    const informe: Informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: true, source })
    expect(informe.modo).toBe("simulacion")
    expect(informe.estado).toBe("pendiente")
    expect(informe.noEsperadas).toEqual([])
    expect(informe.desactivar).toHaveLength(6)
    expect(informe.condicion).toHaveLength(14)
    expect(informe.caracteristicas.map((item) => item.codigo).sort()).toEqual(["H-17", "H-4"])
    expect(await estadoBase()).toEqual(antes)
  })
})

describe("aplicación", () => {
  it("quita cam-15.3 y cam-15.6 en las tres pautas de camión y publica la versión 2 de cada una", async () => {
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, source })
    expect(informe.estado).toBe("aplicada")
    expect(informe.cambios).toBe(22)
    for (const nombre of CON_CAMION) {
      expect(await versionDe(nombre)).toBe(2)
      expect((await puntoDe(db, await pautaId(nombre), "cam-15.3"))!.isActive).toBe(false)
      expect((await puntoDe(db, await pautaId(nombre), "cam-15.6"))!.isActive).toBe(false)
    }
    expect(await versionDe(PAUTA_NAMES.cargador)).toBe(1)
  })

  it("cambia la condición de los puntos E2 a «aljibe o recolector» con el texto de la planilla como detalle", async () => {
    for (const nombre of CON_CAMION) {
      const keys = nombre === PLUMA ? ["cam-6.5", "cam-15.2", "cam-15.4", "cam-15.5"] : ["cam-6.5", "cam-15.1", "cam-15.2", "cam-15.4", "cam-15.5"]
      for (const key of keys) {
        const punto = await puntoDe(db, await pautaId(nombre), key)
        expect(punto!.requires).toEqual(["aljibe", "recolector"])
        expect(punto!.detail).toBe(E2_TEXTO)
      }
    }
  })

  it("H-4 y H-17 suman gas y diésel y conservan sus otras características", async () => {
    expect(await featuresDe("H-4")).toEqual(["gas", "diesel", "ruedas"])
    expect(await featuresDe("H-17")).toEqual(["gas", "diesel"])
    expect(await featuresDe("H-1")).toEqual(["gas"])
  })

  it("deja una fila resumen con el actor y el SHA-256, y una fila por punto con su valor anterior y el nuevo", async () => {
    const resumen = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_schedule_consolidada"))
    expect(resumen).toHaveLength(1)
    expect(resumen[0]!.action).toBe("update")
    expect(resumen[0]!.userEmail).toBe(ACTOR)
    expect(JSON.parse(resumen[0]!.newState!).sha256).toBe(source.sha256)
    const puntos = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_schedule"))
    const quitados = puntos.filter((row) => row.newState?.includes("Punto quitado"))
    expect(quitados).toHaveLength(6)
    expect(quitados[0]!.oldState).toContain("\"isActive\":true")
    expect(quitados[0]!.newState).toContain("\"isActive\":false")
  })

  it("una segunda aplicación no cambia nada: ni puntos, ni versiones, ni bitácora", async () => {
    const antes = await estadoBase()
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, source })
    expect(informe.estado).toBe("al_dia")
    expect(informe.cambios).toBe(0)
    expect(await estadoBase()).toEqual(antes)
  })

  it("una planilla que no pasa la validación aborta antes de consultar producción: no se escribe nada", async () => {
    const antes = await estadoBase()
    const mala = structuredClone(source)
    mala.resumen[0]!.niveles.A += 1
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, source: mala })
    expect(informe.estado).toBe("invalida")
    expect(informe.errores.join("\n")).toContain("«Nivel A» dice")
    expect(await estadoBase()).toEqual(antes)
  })

  it("un texto de producción distinto de la planilla bloquea la carga entera: no se escribe nada", async () => {
    const id = await pautaId(CAMH)
    const punto = await puntoDe(db, id, "cam-1.1")
    const publicado = await snapshotActual(CAMH)
    const snapshot = structuredClone(publicado.snapshot) as { groups: Array<{ items: Array<{ key: string; name: string }> }> }
    for (const group of snapshot.groups) for (const item of group.items) if (item.key === "cam-1.1") item.name = "Texto de otra versión"
    await db.update(schema.mantScheduleItems).set({ name: "Texto de otra versión" }).where(eq(schema.mantScheduleItems.id, punto!.id))
    await db.update(schema.mantScheduleVersions).set({ snapshot }).where(and(eq(schema.mantScheduleVersions.scheduleId, id), eq(schema.mantScheduleVersions.version, publicado.version)))
    const antes = await estadoBase()
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, source })
    expect(informe.estado).toBe("bloqueada")
    expect(informe.noEsperadas.some((item) => item.tipo === "texto" && item.itemKey === "cam-1.1")).toBe(true)
    expect(await estadoBase()).toEqual(antes)
    // Se restaura: la siguiente corrida vuelve a estar al día.
    await db.update(schema.mantScheduleItems).set({ name: punto!.name }).where(eq(schema.mantScheduleItems.id, punto!.id))
    await db.update(schema.mantScheduleVersions).set({ snapshot: publicado.snapshot }).where(and(eq(schema.mantScheduleVersions.scheduleId, id), eq(schema.mantScheduleVersions.version, publicado.version)))
    expect((await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, source })).estado).toBe("al_dia")
  })
})

describe("reversión", () => {
  it("la simulación de la reversión no escribe nada", async () => {
    const antes = await estadoBase()
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: true, revert: true, source })
    expect(informe.modo).toBe("revertir_simulacion")
    expect(informe.estado).toBe("revertida")
    expect(await estadoBase()).toEqual(antes)
  })

  it("restaura puntos, condición y características, publica la versión 3 y deja la fila de reversión", async () => {
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, revert: true, source })
    expect(informe.estado).toBe("revertida")
    for (const nombre of CON_CAMION) {
      const id = await pautaId(nombre)
      expect(await versionDe(nombre)).toBe(3)
      expect((await puntoDe(db, id, "cam-15.3"))!.isActive).toBe(true)
      expect((await puntoDe(db, id, "cam-15.6"))!.isActive).toBe(true)
      const seis = await puntoDe(db, id, "cam-6.5")
      expect(seis!.requires).toEqual(["ampliroll", "pluma", "aljibe", "recolector"])
      expect(seis!.detail).toBeNull()
    }
    expect(await featuresDe("H-4")).toEqual(["ruedas"])
    expect(await featuresDe("H-17")).toEqual([])
    expect(await featuresDe("H-1")).toEqual(["gas"])
    const bitacora = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_schedule_consolidada"))
    expect(bitacora.map((row) => row.action).sort()).toEqual(["cancel", "update"])
  })

  it("sin una aplicación pendiente, revertir no hace nada más", async () => {
    const antes = await estadoBase()
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, revert: true, source })
    expect(informe.estado).toBe("nada_que_revertir")
    expect(await estadoBase()).toEqual(antes)
  })

  it("aplicar otra vez después de revertir deja la misma base que la primera aplicación", async () => {
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, source })
    expect(informe.estado).toBe("aplicada")
    expect((await puntoDe(db, await pautaId(CAMH), "cam-15.3"))!.isActive).toBe(false)
    expect(await featuresDe("H-4")).toEqual(["gas", "diesel", "ruedas"])
    expect(await versionDe(CAMH)).toBe(4)
  })
})
