import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { asc, eq } from "drizzle-orm"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { syncRecordSchema, type SyncRecord } from "@/lib/mantencion/contracts"
import { createWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { checklistFor, serviceOfPoint } from "@/lib/mantencion/schedule"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { PAUTA_NAMES } from "@/lib/services/mantencion/matrices-2026/specs"
import { getScheduleSnapshot } from "@/lib/services/mantencion/schedule-versions"
import { daysAgo, IDS, insertOrphanPhoto } from "./mantencion-sync-fixtures"
import { prepararBase } from "./mantencion-consolidada-fixtures"
import { planillaDesdeMatrices } from "./mantencion-consolidada-planilla"
import { validateConsolidada, type ConsolidadaSource } from "@/lib/services/mantencion/matrices-2026/consolidada-source"
import { E1_DESACTIVAR, E2_CONDICION } from "@/lib/services/mantencion/matrices-2026/consolidada-diff"
import { nameKey } from "@/lib/mantencion/normalize"
import type { MantEquipmentFeature } from "@/lib/mantencion/features"

/**
 * Lo que ya está firmado no cambia con la planilla consolidada: una preventiva de un camión con ampliroll firmada ANTES de la carga
 * (con todo su checklist de la versión 1) y una OT abierta. Después de aplicar: el registro conserva sus puntos, la OT sus ítems, la
 * próxima mantención de cada equipo es la misma, la secuencia cíclica no cambia y los checklists nuevos muestran lo que deben.
 */

const testGlobal = globalThis as typeof globalThis & { __db?: DB }
vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { createRecord } = await import("@/lib/services/mantencion/records-create")
const { createWorkOrder } = await import("@/lib/services/mantencion/work-orders/create")
const { loadFleet } = await import("@/lib/services/mantencion/fleet")
const { applyConsolidada } = await import("@/lib/services/mantencion/matrices-2026/consolidada-apply")
const { getUserRbacById } = await import("@/lib/auth/rbac")

const ACTOR = "jefe.consolidada@chome.test"
const KA91 = "v-consolidada-ka91"
const KA90 = "v-consolidada-ka90"
const KPL133 = "v-consolidada-kpl133"
const MECANICO = IDS.mecBio
const PUNTOS_CICLO = [300, 600, 900, 1200, 1500, 1800]
const E1E2 = new Set([...E1_DESACTIVAR, ...E2_CONDICION])

let pg: PGlite
let db: DB
let source: ConsolidadaSource
/** Preventivas firmadas antes de la carga: una de KA-91 (ve el 15.3) y una de KPL-133 (ve el 15.6, que sólo aplica con pluma). */
const registros: Array<{ id: string; version: number; filas: string }> = []
let otId: string
let otFilas: string
const antes: Record<string, unknown> = {}
/** Checklist visible de cada equipo por servicio, antes de la carga (versión 1). */
const antesVisibles: { ka90: Record<number, string[]>; ka91: Record<number, string[]> } = { ka90: {}, ka91: {} }

async function contextOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    userName: rbac.name, deviceId: "dev-test", credentialId: "cred-test",
    viewer: { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal },
  }
}

async function actorOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return { userId: rbac.id, name: rbac.name, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
}

async function pautaPorNombre(nombre: string): Promise<{ id: string; version: number }> {
  const [row] = await db.select({ id: schema.mantSchedules.id, version: schema.mantSchedules.version }).from(schema.mantSchedules)
    .where(eq(schema.mantSchedules.nameKey, nameKey(nombre))).limit(1)
  if (!row) throw new Error(`Sin la pauta ${nombre}`)
  return row
}
const pautaDeCamion = () => pautaPorNombre(PAUTA_NAMES.camionesHoras)

/** Checklist de un equipo en un servicio, con la versión publicada indicada. Devuelve las claves visibles. */
async function visibles(vehicleId: string, servicio: number, version: number): Promise<string[]> {
  const pauta = await pautaDeCamion()
  const snapshot = await getScheduleSnapshot(pauta.id, version, db)
  const [perfil] = await db.select().from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, vehicleId)).limit(1)
  return checklistFor(snapshot!, servicio, perfil!.brandId, (perfil!.features ?? []) as MantEquipmentFeature[]).map((item) => item.key).sort()
}

/** Puntos de un registro firmado, ordenados por clave (para comparar antes y después). */
async function filasRegistro(id: string) {
  return db.select().from(schema.mantRecordItems).where(eq(schema.mantRecordItems.recordId, id)).orderBy(asc(schema.mantRecordItems.itemKey))
}

/** Ítems de una OT, en su orden de creación (para comparar antes y después). */
async function filasOt(id: string) {
  return db.select().from(schema.mantWorkOrderItems).where(eq(schema.mantWorkOrderItems.workOrderId, id)).orderBy(asc(schema.mantWorkOrderItems.id))
}

beforeAll(async () => {
  configureZodLocale()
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

/** Firma una preventiva con todo el checklist de la versión 1 en el primer servicio donde aparece el punto `punto`. */
async function firmarPreventiva(vehicleId: string, nombrePauta: string, punto: string): Promise<{ id: string; filas: string }> {
  const pauta = await pautaPorNombre(nombrePauta)
  expect(pauta.version).toBe(1)
  const snapshot = await getScheduleSnapshot(pauta.id, 1, db)
  const [perfil] = await db.select().from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, vehicleId)).limit(1)
  const features = (perfil!.features ?? []) as MantEquipmentFeature[]
  const servicio = [300, 600, 900, 1200].find((candidato) => checklistFor(snapshot!, candidato, perfil!.brandId, features).some((item) => item.key === punto))
  expect(servicio).toBeDefined()
  const checklist = checklistFor(snapshot!, servicio!, perfil!.brandId, features)
  const photos = []
  for (const kind of ["filtros", "sticker"] as const) {
    const id = crypto.randomUUID()
    await insertOrphanPhoto(db, { id, userId: MECANICO, kind })
    photos.push({ id, kind })
  }
  const record: SyncRecord = syncRecordSchema.parse({
    id: crypto.randomUUID(), vehicleId, reading: servicio!, workDate: daysAgo(5), signedAt: new Date().toISOString(),
    offlineSince: null, deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: false, duplicateConfirmed: false,
    correctsRecordId: null, kind: "P", scheduleId: pauta.id, scheduleVersion: 1, intervalValue: servicio!, suggestedIntervalValue: servicio!,
    manualScheduleReason: null, notes: "Sin novedad", photos, features,
    items: checklist.map((item) => ({ itemKey: item.key, value: "R", reason: null })),
  })
  const outcome = await createRecord(record, await contextOf(MECANICO))
  expect(outcome.body.ok).toBe(true)
  return { id: record.id, filas: JSON.stringify(await filasRegistro(record.id)) }
}

describe("antes de la actualización: preventivas firmadas y una OT abierta", () => {
  it("firma una preventiva de KA-91 (ve el 15.3) y otra de KPL-133 (ve el 15.6), y abre una OT para KA-91", async () => {
    const ka91 = await firmarPreventiva(KA91, PAUTA_NAMES.camionesHoras, "cam-15.3")
    const kpl = await firmarPreventiva(KPL133, PAUTA_NAMES.pluma, "cam-15.6")
    expect(JSON.parse(ka91.filas).some((fila: { itemKey: string }) => fila.itemKey === "cam-15.3")).toBe(true)
    expect(JSON.parse(kpl.filas).some((fila: { itemKey: string }) => fila.itemKey === "cam-15.6")).toBe(true)
    registros.push({ id: ka91.id, version: 1, filas: ka91.filas }, { id: kpl.id, version: 1, filas: kpl.filas })

    const ot = await createWorkOrder(await actorOf(IDS.adminBio), createWorkOrderSchema.parse({
      canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId: KA91, repair: true, maintenance: true, requestDate: daysAgo(3),
      requesterName: "Ana Contrato", repairDescription: "Revisión previa a la actualización de pautas", observations: null,
      annexItems: ["Cambiar manguera de aire"], maintenanceItems: ["Mantención de 300 h"], assignedToUserId: MECANICO,
    }))
    if (!ot.ok) throw new Error(ot.message)
    otId = ot.value.id
    otFilas = JSON.stringify(await filasOt(otId))
    expect(otFilas).not.toBe("[]")
  })

  it("registra el estado previo: la próxima mantención de cada equipo y el servicio de cada punto del ciclo", async () => {
    const flota = await loadFleet({ scope: "all", vehicleIds: [KA91, KA90], includeRetired: false, today: "2026-12-03" })
    antes.estado = JSON.stringify(flota.map((row) => ({ codigo: row.code, status: row.status })).sort((a, b) => a.codigo.localeCompare(b.codigo)))
    const pauta = await pautaDeCamion()
    const snapshot = await getScheduleSnapshot(pauta.id, 1, db)
    antes.servicios = PUNTOS_CICLO.map((punto) => serviceOfPoint(snapshot!.intervals, punto, true).intervalValue)
    for (const servicio of [300, 600, 900, 1200]) {
      antesVisibles.ka91[servicio] = await visibles(KA91, servicio, 1)
      antesVisibles.ka90[servicio] = await visibles(KA90, servicio, 1)
    }
    // Servicios del ciclo (intervalos 300/600/900/1200): 300→A, 600→A+B, 900→A, 1200→A+B+C, 1500→A (300), 1800→A+B (600).
    expect(antes.servicios).toEqual([300, 600, 900, 1200, 300, 600])
  })
})

describe("después de aplicar la planilla consolidada", () => {
  it("aplica la planilla: E1 y E2 en camión, y N5", async () => {
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, source })
    expect(informe.estado).toBe("aplicada")
    expect(validateConsolidada(source)).toEqual([])
  })

  it("cada registro firmado conserva sus puntos, incluido el 15.3 (KA-91) y el 15.6 (KPL-133), con su detalle y su versión", async () => {
    for (const registro of registros) {
      expect(JSON.stringify(await filasRegistro(registro.id))).toBe(registro.filas)
      const [fila] = await db.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, registro.id)).limit(1)
      expect(fila!.scheduleVersion).toBe(registro.version)
    }
    const kpl = await filasRegistro(registros[1]!.id)
    expect(kpl.some((fila) => fila.itemKey === "cam-15.6")).toBe(true)
  })

  it("una OT abierta conserva sus ítems, sin cambios", async () => {
    expect(JSON.stringify(await filasOt(otId))).toBe(otFilas)
  })

  it("la próxima mantención de cada equipo no cambia", async () => {
    const flota = await loadFleet({ scope: "all", vehicleIds: [KA91, KA90], includeRetired: false, today: "2026-12-03" })
    const despues = JSON.stringify(flota.map((row) => ({ codigo: row.code, status: row.status })).sort((a, b) => a.codigo.localeCompare(b.codigo)))
    expect(despues).toBe(antes.estado)
  })

  it("el checklist nuevo: el aljibe ve lo mismo que antes salvo E1; el camión con ampliroll no ve 6.5 ni del 15.1 al 15.5, pero sí sus amp-", async () => {
    const pauta = await pautaDeCamion()
    const v2 = await getScheduleSnapshot(pauta.id, 2, db)
    const aplicaEn = (key: string, servicio: number) => {
      const punto = v2!.groups.flatMap((grupo) => grupo.items).find((item) => item.key === key)!
      return punto.applies[v2!.intervals.indexOf(servicio)] === true
    }
    for (const servicio of [300, 600, 900, 1200]) {
      const aljibe = await visibles(KA90, servicio, 2)
      expect(aljibe).toEqual(antesVisibles.ka90[servicio]!.filter((key) => !E1_DESACTIVAR.includes(key)))
      for (const key of E2_CONDICION) if (aplicaEn(key, servicio)) expect(aljibe).toContain(key)
      const ampliroll = await visibles(KA91, servicio, 2)
      for (const key of E2_CONDICION) expect(ampliroll).not.toContain(key)
      expect(ampliroll.some((key) => key.startsWith("amp-"))).toBe(true)
    }
  })

  it("la secuencia cíclica sigue como hoy (300→A, 600→A+B, 900→A, 1200→A+B+C, 1500→A) y el checklist sólo cambia en E1 y E2", async () => {
    const pauta = await pautaDeCamion()
    const snapshot = await getScheduleSnapshot(pauta.id, pauta.version, db)
    const servicios = PUNTOS_CICLO.map((punto) => serviceOfPoint(snapshot!.intervals, punto, true).intervalValue)
    expect(servicios).toEqual(antes.servicios)
    for (const servicio of [300, 600, 900, 1200]) {
      const previo = antesVisibles.ka91[servicio]!
      const ahora = await visibles(KA91, servicio, 2)
      expect(ahora.filter((key) => !E1E2.has(key))).toEqual(previo.filter((key) => !E1E2.has(key)))
    }
  })

  it("reejecutar la carga no cambia el registro, la OT ni la base", async () => {
    const informe = await applyConsolidada(db, { actorEmail: ACTOR, dryRun: false, source })
    expect(informe.estado).toBe("al_dia")
    for (const registro of registros) expect(JSON.stringify(await filasRegistro(registro.id))).toBe(registro.filas)
    expect(JSON.stringify(await filasOt(otId))).toBe(otFilas)
    const [pauta] = await db.select({ version: schema.mantSchedules.version }).from(schema.mantSchedules)
      .where(eq(schema.mantSchedules.nameKey, nameKey(PAUTA_NAMES.camionesHoras))).limit(1)
    expect(pauta!.version).toBe(2)
  })
})
