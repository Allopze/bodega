import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/**
 * Lectura de la telemetría Cat (fallas y estado de VisionLink) para la ficha y el Panel de Mantención,
 * contra Postgres de verdad. Las tablas se indexan por NÚMERO DE SERIE y el equipo se resuelve al leer:
 * `upper(trim(fuel_vehicles.serial_number)) = visionlink_*.serial_number`.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { loadEquipmentTelematics, countTelematicsAlerts, loadTelematicsAlertVehicleIds } = await import("@/lib/services/mantencion/equipment-telematics")

const NOW = new Date("2026-12-03T15:00:00.000Z")
const DAY_MS = 86_400_000
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS).toISOString()
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString()

const WS_A = "ws-tel-a"
const WS_B = "ws-tel-b"
const WS_C = "ws-tel-c"
const WS_D = "ws-tel-d"
const TYPE = "t-tel"
const BRAND = "b-tel"

const V = {
  repeat: "v-tel-repeat", noSerial: "v-tel-noserial", other: "v-tel-other", notReporting: "v-tel-notrep", stale: "v-tel-stale",
  retired: "v-tel-retired", noProfile: "v-tel-noprofile", many: "v-tel-many", old: "v-tel-old", unlinked: "v-tel-unlinked",
  snapshotOld: "v-tel-snapold", snapshotEdge: "v-tel-snapedge", nullVsZero: "v-tel-nullzero", both: "v-tel-both",
} as const

let seq = 0
async function addVehicle(id: string, options: { serial: string | null; worksiteId?: string; isActive?: boolean; profile?: boolean }) {
  seq++
  await testDb.insert(schema.fuelVehicles).values({
    id, plate: `TL-${seq}`, code: `TL-${seq}`, type: "tel", equipmentTypeId: TYPE, worksiteId: options.worksiteId ?? WS_A,
    isActive: options.isActive ?? true, serialNumber: options.serial,
  })
  if (options.profile ?? true) await testDb.insert(schema.mantEquipmentProfiles).values({ vehicleId: id, brandId: BRAND })
}

async function addStatus(serial: string, overrides: Partial<typeof schema.visionlinkAssetStatus.$inferInsert> = {}) {
  await testDb.insert(schema.visionlinkAssetStatus).values({
    serialNumber: serial, make: "CAT", subscription: "Performance", deviceStatus: "Reporting",
    hourMeter: 1234.5, hourMeterAt: daysAgo(0.2), address: "Cholguán", locationAt: daysAgo(0.2), fetchedAt: daysAgo(0.01),
    ...overrides,
  })
}

interface FaultSpec {
  serial: string
  at: string
  severity?: string | null
  type?: string | null
  description?: string
  mid?: number | null
  cid?: number | null
  eid?: number | null
  fmi?: number | null
  spn?: number | null
}

let faultSeq = 0
async function addFault(spec: FaultSpec) {
  faultSeq++
  await testDb.insert(schema.visionlinkFaults).values({
    id: `f-tel-${faultSeq}`, faultKey: `tel-${faultSeq}`, serialNumber: spec.serial, make: "CAT", occurredAt: spec.at,
    severity: spec.severity === undefined ? "Medium" : spec.severity, faultType: spec.type === undefined ? "Event" : spec.type,
    description: spec.description ?? "Low Intake Manifold Pressure",
    mid: spec.mid === undefined ? 263 : spec.mid, cid: spec.cid ?? null, eid: spec.eid === undefined ? 1045 : spec.eid,
    fmi: spec.fmi ?? null, spn: spec.spn ?? null,
  })
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.worksites).values([
    { id: WS_A, name: "Cholguán", code: "FN-TLA", isActive: true },
    { id: WS_B, name: "Teno", code: "FN-TLB", isActive: true },
    { id: WS_C, name: "Mulchén", code: "FN-TLC", isActive: true },
    { id: WS_D, name: "Yumbel", code: "FN-TLD", isActive: true },
  ])
  await testDb.insert(schema.fuelEquipmentTypes).values({
    id: TYPE, slug: "tel", name: "Cargador", category: "heavy", defaultMeterType: "hour_meter", defaultPerformanceUnit: "liters_per_hour",
  })
  await testDb.insert(schema.mantBrands).values({ id: BRAND, name: "Cat", nameKey: "cat" })

  // Serie guardada con mayúsculas y espacios de más: el cruce la normaliza.
  await addVehicle(V.repeat, { serial: " m5k05234 " })
  await addStatus("M5K05234")
  // 25 filas del mismo código en 5 días (5 por día) y una falla Diagnóstico/Baja de otro código.
  for (let i = 0; i < 25; i++) await addFault({ serial: "M5K05234", at: daysAgo(1 + (i % 5) + 0.01 * i), eid: 1045, mid: 263 })
  await addFault({ serial: "M5K05234", at: daysAgo(40), severity: "Low", type: "Diagnostic", description: "Water In Fuel System Switch: Voltage Above Normal", mid: 263, cid: 3547, eid: null, fmi: 3 })
  // Otra serie con una falla Alta ayer, en otra faena.
  await addVehicle(V.other, { serial: "OTHER001", worksiteId: WS_B })
  await addStatus("OTHER001")
  await addFault({ serial: "OTHER001", at: daysAgo(1), severity: "High", type: "Diagnostic", description: "Display Power Supply: Voltage Above Normal", mid: 256, cid: 821, eid: null, fmi: 3 })

  await addVehicle(V.noSerial, { serial: null })

  await addVehicle(V.notReporting, { serial: "NOTREP01" })
  await addStatus("NOTREP01", { deviceStatus: "Not Reporting", hourMeterAt: "2026-08-27T10:00:00.000Z", locationAt: "2026-08-26T09:00:00.000Z" })
  // Cat dice «Reporting», pero la última señal tiene 4 días.
  await addVehicle(V.stale, { serial: "STALE001" })
  await addStatus("STALE001", { deviceStatus: "Reporting", hourMeterAt: daysAgo(4), locationAt: daysAgo(5) })

  // Un retirado y un equipo que Mantención no maneja (sin perfil) no cuentan, aunque tengan falla Alta.
  await addVehicle(V.retired, { serial: "RETIRED1", isActive: false })
  await addStatus("RETIRED1", { deviceStatus: "Not Reporting" })
  await addFault({ serial: "RETIRED1", at: daysAgo(1), severity: "High" })
  await addVehicle(V.noProfile, { serial: "NOPROF01", profile: false })
  await addStatus("NOPROF01", { deviceStatus: "Not Reporting" })
  await addFault({ serial: "NOPROF01", at: daysAgo(1), severity: "High" })

  // 20 códigos de una sola fila (cid 1..20) en las últimas horas + uno que se repite pero es más viejo + uno fuera de los 90 días.
  await addVehicle(V.many, { serial: "MANY0001" })
  await addStatus("MANY0001")
  for (let cid = 1; cid <= 20; cid++) {
    await addFault({ serial: "MANY0001", at: daysAgo(0.01 * cid), severity: "Medium", type: "Diagnostic", description: `Cylinder #${cid} Injector: Other Failure Mode`, mid: 36, cid, eid: null, fmi: 11 })
  }
  for (let i = 0; i < 22; i++) await addFault({ serial: "MANY0001", at: daysAgo(2 + i * 0.01), eid: 396, description: "High Fuel Rail Pressure" })
  await addFault({ serial: "MANY0001", at: daysAgo(91), eid: 361, description: "High Engine Coolant Temperature" })

  // Estado guardado pero sólo fallas viejas: la tarjeta existe y no muestra fallas.
  await addVehicle(V.old, { serial: "OLD00001" })
  await addStatus("OLD00001")
  await addFault({ serial: "OLD00001", at: daysAgo(120), severity: "High" })

  // Serie con vehículo pero sin nada en VisionLink: no hay telemetría.
  await addVehicle(V.unlinked, { serial: "NOVL0001" })

  // Un equipo en las dos listas a la vez (sin reportar y con una falla Alta ayer): va sola en su faena y se cuenta una vez en cada cifra.
  await addVehicle(V.both, { serial: "BOTH0001", worksiteId: WS_D })
  await addStatus("BOTH0001", { deviceStatus: "Not Reporting", hourMeterAt: daysAgo(10), locationAt: daysAgo(10) })
  await addFault({ serial: "BOTH0001", at: daysAgo(1), severity: "High" })

  // Dos eventos que se leen igual («MID 263 · EID 1045») pero uno trae FMI ausente (NULL) y el otro FMI 0: son grupos distintos.
  await addVehicle(V.nullVsZero, { serial: "NULLZERO" })
  await addFault({ serial: "NULLZERO", at: daysAgo(3), fmi: null })
  await addFault({ serial: "NULLZERO", at: daysAgo(3), fmi: 0 })

  // La foto es de hace 8 horas: el sync de salud lleva rato sin correr. Aunque la foto diga «Not Reporting» no se sabe
  // si el equipo dejó de reportar o si lo que está viejo es la foto: no se afirma «sin reportar». Va sola en su faena.
  await addVehicle(V.snapshotOld, { serial: "SNAPOLD1", worksiteId: WS_C })
  await addStatus("SNAPOLD1", { deviceStatus: "Not Reporting", hourMeterAt: daysAgo(6), locationAt: daysAgo(6), fetchedAt: hoursAgo(8) })
  // Justo de 6 horas todavía es una foto vigente.
  await addVehicle(V.snapshotEdge, { serial: "SNAPEDGE", worksiteId: WS_C })
  await addStatus("SNAPEDGE", { deviceStatus: "Not Reporting", hourMeterAt: daysAgo(6), locationAt: daysAgo(6), fetchedAt: hoursAgo(6) })
})

describe("loadEquipmentTelematics", () => {
  it("cruza por serie con mayúsculas y espacios", async () => {
    const data = await loadEquipmentTelematics(V.repeat, NOW)
    expect(data).not.toBeNull()
    expect(data!.serialNumber).toBe("M5K05234")
    expect(data!.subscription).toBe("Performance")
    expect(data!.hourMeter).toBe(1234.5)
    expect(data!.address).toBe("Cholguán")
    expect(data!.faults.map((group) => group.description)).toEqual([
      "Low Intake Manifold Pressure",
      "Water In Fuel System Switch: Voltage Above Normal",
    ])
    // Las fechas salen en ISO.
    expect(data!.lastSignalAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(data!.hourMeterAt).toMatch(/Z$/)
    expect(data!.faults[0]!.lastAt).toMatch(/Z$/)
  })

  it("cada grupo lleva su llave cruda mid|cid|eid|fmi|spn|descripción, con NULL distinto de 0", async () => {
    const data = (await loadEquipmentTelematics(V.nullVsZero, NOW))!
    expect(data.faults).toHaveLength(2)
    // Se leen igual…
    expect(new Set(data.faults.map((group) => group.code))).toEqual(new Set(["MID 263 · EID 1045"]))
    // …pero la llave los distingue.
    expect(data.faults.map((group) => group.key).sort()).toEqual([
      "263||1045|0||Low Intake Manifold Pressure",
      "263||1045|||Low Intake Manifold Pressure",
    ])
  })

  it("las llaves de los grupos son únicas y `repeating` comparte la llave de su grupo en `faults`", async () => {
    const data = (await loadEquipmentTelematics(V.repeat, NOW))!
    expect(new Set(data.faults.map((group) => group.key)).size).toBe(data.faults.length)
    expect(data.repeating[0]!.key).toBe(data.faults[0]!.key)
  })

  it("vehículo sin serie devuelve null", async () => {
    expect(await loadEquipmentTelematics(V.noSerial, NOW)).toBeNull()
  })

  it("vehículo con serie pero sin estado ni fallas, o inexistente, devuelve null", async () => {
    expect(await loadEquipmentTelematics(V.unlinked, NOW)).toBeNull()
    expect(await loadEquipmentTelematics("v-tel-no-existe", NOW)).toBeNull()
  })

  it("agrupa por código y cuenta las de 7 días", async () => {
    const data = (await loadEquipmentTelematics(V.repeat, NOW))!
    expect(data.repeating).toHaveLength(1)
    expect(data.repeating[0]).toMatchObject({ description: "Low Intake Manifold Pressure", rows: 25, rows7d: 25 })
    const [event, diagnostic] = data.faults
    expect(event).toEqual({
      key: "263||1045|||Low Intake Manifold Pressure",
      code: "MID 263 · EID 1045", description: "Low Intake Manifold Pressure", severity: "Media", type: "Evento",
      rows: 25, rows7d: 25, lastAt: expect.any(String),
    })
    // Un diagnóstico de hace 40 días entra en los 90 días, pero no cuenta para los 7.
    expect(diagnostic).toMatchObject({
      key: "263|3547||3||Water In Fuel System Switch: Voltage Above Normal",
      code: "MID 263 · CID 3547 · FMI 3", severity: "Baja", type: "Diagnóstico", rows: 1, rows7d: 0,
    })
    expect(data.highCount7d).toBe(0)
  })

  it("la gravedad del grupo es la más grave y las Altas de 7 días se cuentan", async () => {
    const data = (await loadEquipmentTelematics(V.other, NOW))!
    expect(data.highCount7d).toBe(1)
    expect(data.faults[0]).toMatchObject({ severity: "Alta", code: "MID 256 · CID 821 · FMI 3" })
    expect(data.repeating).toEqual([])
  })

  it("sólo cuenta los últimos 90 días, con tope de 15 grupos por lastAt, y 'repeating' no depende del tope", async () => {
    const data = (await loadEquipmentTelematics(V.many, NOW))!
    expect(data.faults).toHaveLength(15)
    const times = data.faults.map((group) => Date.parse(group.lastAt))
    expect(times).toEqual([...times].sort((a, b) => b - a))
    expect(data.faults.some((group) => group.description === "High Engine Coolant Temperature")).toBe(false)
    // El grupo que se repite (22 filas en 7 días) es más viejo que los 20 recientes: queda fuera de las 15 filas, pero sigue avisando.
    expect(data.faults.some((group) => group.description === "High Fuel Rail Pressure")).toBe(false)
    expect(data.repeating).toHaveLength(1)
    expect(data.repeating[0]).toMatchObject({ code: "MID 263 · EID 396", rows: 22, rows7d: 22 })
  })

  it("sin fallas en 90 días pero con estado devuelve la tarjeta con faults vacío", async () => {
    const data = (await loadEquipmentTelematics(V.old, NOW))!
    expect(data.faults).toEqual([])
    expect(data.highCount7d).toBe(0)
    expect(data.repeating).toEqual([])
  })

  it("un equipo Not Reporting sale con la fecha de su última señal", async () => {
    const data = (await loadEquipmentTelematics(V.notReporting, NOW))!
    expect(data.notReporting).toBe(true)
    expect(data.lastSignalAt).toBe("2026-08-27T10:00:00.000Z")
    expect(data.faults).toEqual([])
  })

  it("una foto de más de 6 horas no afirma «sin reportar»: sale snapshotStaleSince con su fetched_at", async () => {
    const data = (await loadEquipmentTelematics(V.snapshotOld, NOW))!
    expect(data.notReporting).toBe(false)
    expect(data.snapshotStaleSince).toBe(hoursAgo(8))
    // Lo que sí se sabe de la foto sigue saliendo.
    expect(data.hourMeter).toBe(1234.5)
  })

  it("una foto vigente (y la de justo 6 horas) no lleva snapshotStaleSince y conserva su sin reportar", async () => {
    const fresh = (await loadEquipmentTelematics(V.notReporting, NOW))!
    expect(fresh.snapshotStaleSince).toBeNull()
    expect(fresh.notReporting).toBe(true)
    const edge = (await loadEquipmentTelematics(V.snapshotEdge, NOW))!
    expect(edge.snapshotStaleSince).toBeNull()
    expect(edge.notReporting).toBe(true)
  })

  it("un dato que Cat no entregó queda null, no 0", async () => {
    const data = (await loadEquipmentTelematics(V.repeat, NOW))!
    expect(data.fuelLevelPct).toBeNull()
    expect(data.fuelLevelAt).toBeNull()
    expect(data.lifetimeFuelLiters).toBeNull()
  })
})

describe("countTelematicsAlerts", () => {
  it("respeta el alcance de faenas: el equipo de otra faena no cuenta", async () => {
    // Faena A: repeat y many (código que se repite) con alerta; not reporting + stale sin reportar. Retirado y sin perfil quedan fuera.
    expect(await countTelematicsAlerts([WS_A], NOW)).toEqual({ notReporting: 2, withAlerts: 2 })
    // Faena B: sólo `other`, con una falla Alta ayer.
    expect(await countTelematicsAlerts([WS_B], NOW)).toEqual({ notReporting: 0, withAlerts: 1 })
    expect(await countTelematicsAlerts([], NOW)).toEqual({ notReporting: 0, withAlerts: 0 })
  })

  it("con alcance total suma todas las faenas y deja fuera retirados y equipos sin perfil de Mantención", async () => {
    // withAlerts: repeat + other + many (22 filas del mismo código). Retirado y sin perfil tienen falla Alta y no cuentan.
    expect(await countTelematicsAlerts("all", NOW)).toEqual({ notReporting: 4, withAlerts: 4 })
  })

  it("equipo Not Reporting cuenta en notReporting y uno con señal de hace 4 días también", async () => {
    const [notReporting, stale] = await Promise.all([loadEquipmentTelematics(V.notReporting, NOW), loadEquipmentTelematics(V.stale, NOW)])
    expect(notReporting!.notReporting).toBe(true)
    expect(stale!.notReporting).toBe(true)
    expect((await countTelematicsAlerts([WS_A], NOW)).notReporting).toBe(2)
  })

  it("la foto de más de 6 horas no cuenta equipos «sin reportar»; la vigente sí", async () => {
    // WS_C: uno con foto de hace 8 horas (no se sabe) y otro con foto de justo 6 horas (vigente y sin reportar).
    expect(await countTelematicsAlerts([WS_C], NOW)).toEqual({ notReporting: 1, withAlerts: 0 })
    // Con la foto aún más vieja, ninguno cuenta.
    expect(await countTelematicsAlerts([WS_C], new Date(NOW.getTime() + 2 * 3_600_000))).toEqual({ notReporting: 0, withAlerts: 0 })
  })

  it("un equipo sin reportar y con una falla Alta cuenta en las dos cifras", async () => {
    expect(await countTelematicsAlerts([WS_D], NOW)).toEqual({ notReporting: 1, withAlerts: 1 })
  })

  it("una falla Alta de hace más de 7 días ya no cuenta como alerta", async () => {
    const later = new Date(NOW.getTime() + 8 * DAY_MS)
    // 8 días después, ni la Alta de `other` (ayer) ni las filas que se repetían caen en la ventana de 7 días.
    expect((await countTelematicsAlerts("all", later)).withAlerts).toBe(0)
  })
})

describe("loadTelematicsAlertVehicleIds (el filtro «telemetria=alerta» de Equipos)", () => {
  const ids = async (scope: Parameters<typeof loadTelematicsAlertVehicleIds>[0], now: Date = NOW) => [...await loadTelematicsAlertVehicleIds(scope, now)].sort()

  it("devuelve los vehículos con alerta o sin reportar del alcance, con la misma regla de countTelematicsAlerts", async () => {
    // Faena A: `repeat` y `many` (código que se repite) con alerta; `notReporting` y `stale` sin reportar.
    expect(await ids([WS_A])).toEqual([V.many, V.notReporting, V.repeat, V.stale].sort())
    // Faena B: sólo `other`, con una falla Alta ayer.
    expect(await ids([WS_B])).toEqual([V.other])
    expect(await ids([])).toEqual([])
  })

  it("un equipo que está en las dos listas sale una sola vez", async () => {
    expect(await ids([WS_D])).toEqual([V.both])
  })

  it("la foto de más de 6 horas no mete equipos «sin reportar»; la vigente sí", async () => {
    // WS_C: `snapshotOld` (foto vieja: no se sabe) y `snapshotEdge` (foto de justo 6 horas: vigente y sin reportar).
    expect(await ids([WS_C])).toEqual([V.snapshotEdge])
  })

  it("con alcance total deja fuera retirados, equipos sin perfil de Mantención y los que no tienen nada", async () => {
    const all = await ids("all")
    expect(all).toEqual([V.both, V.many, V.notReporting, V.other, V.repeat, V.snapshotEdge, V.stale].sort())
    for (const out of [V.retired, V.noProfile, V.old, V.unlinked, V.noSerial, V.snapshotOld, V.nullVsZero]) expect(all).not.toContain(out)
  })

  it("coincide con las cifras del Panel: su tamaño está entre el mayor de las dos y su suma", async () => {
    for (const scope of [[WS_A], [WS_B], [WS_C], [WS_D], "all"] as Array<string[] | "all">) {
      const counts = await countTelematicsAlerts(scope, NOW)
      const size = (await ids(scope)).length
      expect(size).toBeGreaterThanOrEqual(Math.max(counts.notReporting, counts.withAlerts))
      expect(size).toBeLessThanOrEqual(counts.notReporting + counts.withAlerts)
    }
  })

  it("con el tiempo, lo que dejó de ser alerta sale del conjunto", async () => {
    const later = new Date(NOW.getTime() + 8 * DAY_MS)
    // 8 días después ninguna falla cae en la ventana de 7 días y todas las fotos están viejas (nada «sin reportar»).
    expect(await ids("all", later)).toEqual([])
  })
})
