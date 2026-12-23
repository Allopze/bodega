import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { IDS, seedControlFixtures } from "@/lib/combustibles/control/queries/test-fixtures"
import type { IntentoCuenta } from "./portales/dominio/cobertura"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
vi.mock("@/db", () => ({
  get db() {
    return testDb
  },
}))
vi.mock("server-only", () => ({}))
vi.stubEnv("DTE_SETTINGS_KEYRING", JSON.stringify({ prueba: Buffer.alloc(32, 7).toString("base64url") }))
vi.stubEnv("DTE_SETTINGS_ACTIVE_KEY_ID", "prueba")
const { syncTolls } = await import("./sync")
const { report, summary } = await import("./report")
const { receiveBatch } = await import("./import")
const { reception } = await import("./lots")
const { suggestProfiles } = await import("./suggestions")
const { storeResult } = await import("./store")
const settings = await import("./settings")
const queries = await import("./queries")
const f = { from: "2026-12-01", to: "2026-12-31", faena: "", estado: "", cuenta: "", patente: "" }
const account = "valles_biobio_chome"
const batch = {
  version: 2,
  fuente: "peajes-scrapper",
  estado: "preliminar",
  revision: "20261221-abcd",
  revisionAnterior: null,
  periodoDesde: f.from,
  periodoHasta: f.to,
  totalMonto: 3800,
  totalFilas: 1,
  totalTransacciones: 1,
  cuentas: [{ cuentaId: account, origen: "automatico", cobertura: "incompleta", filas: 1, monto: 3800 }],
  transitos: [
    {
      clave: "a",
      patente: "AA0001",
      cuentaId: account,
      puntoCobro: "PLAZA DE PEAJE HUINANCO",
      sentido: "ORIENTE",
      fechaHora: "2026-12-20T12:00:06",
      monto: 3800,
    },
  ],
}
beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedControlFixtures(testDb)
  await testDb.insert(schema.tollProfiles).values({
    id: "p",
    vehicleId: IDS.vA,
    category: "Liviano",
    payment: "TAG",
    since: "2026-01-01",
    author: IDS.user,
  })
  await testDb.insert(schema.fleetGpsPositionHistory).values(
    [0, 1].map((i) => ({
      id: "p" + i,
      provider: "onway",
      vehicleId: IDS.vA,
      worksiteId: IDS.wsA,
      externalDeviceId: "test",
      externalPointKey: String(i),
      occurredAt: "2026-12-20T15:00:" + i + "0Z",
      latitude: -36.960304,
      longitude: -72.728914 + i * 0.001,
      speedKph: 35,
    })),
  )
}, 90000)
it("replays positions and batches once, reconciles only within the historical scope", async () => {
  const now = new Date("2026-12-20T15:15:00Z")
  await syncTolls(now)
  await syncTolls(now)
  const raw = JSON.stringify(batch)
  expect(await receiveBatch(raw, IDS.user)).toEqual({ duplicate: false })
  expect(await receiveBatch(raw, IDS.user)).toEqual({ duplicate: true })
  await expect(receiveBatch(JSON.stringify({ ...batch, totalMonto: 0 }), IDS.user)).rejects.toThrow()
  const { lines } = await report([IDS.wsA], f)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatchObject({ status: "Diferencia", estimate: 3900, charge: 3800, site: "Faena A" })
  expect(summary(lines, "site")[0]?.difference).toBe(-100)
  expect((await report([IDS.wsB], { ...f, faena: IDS.wsA })).lines).toHaveLength(0)
  await testDb
    .insert(schema.fuelVehiclePersonalUsePeriods)
    .values({ id: "private", vehicleId: IDS.vA, startedOn: f.from, endedOn: f.to, createdByUserId: IDS.user })
  expect((await report("all", f)).lines).toHaveLength(0)
}, 30000)

it("acepta a mano sólo archivos preliminares y no admite dos contenidos con la misma revisión", async () => {
  const other = { ...batch, revision: "20261221-manual", periodoDesde: "2026-07-01", periodoHasta: "2026-07-31" }
  const transitos = [{ ...batch.transitos[0], fechaHora: "2026-07-20T12:00:06" }]
  await expect(receiveBatch(JSON.stringify({ ...other, transitos, estado: "definitivo" }), IDS.user)).rejects.toThrow("cierre definitivo")
  expect(await receiveBatch(JSON.stringify({ ...other, transitos }), IDS.user)).toEqual({ duplicate: false })
  await expect(
    receiveBatch(JSON.stringify({ ...other, transitos: [{ ...transitos[0], clave: "b" }] }), IDS.user),
  ).rejects.toThrow("otro contenido")
})

it("Puentes Negros admite siete minutos y evita reutilizar un cobro ambiguo", async () => {
  const { reconcile } = await import("./report")
  const { initialCatalog } = await import("./catalog")
  const gate = initialCatalog.points.find((p) => p.id === "INT_281")!
  expect(gate.forward).toBe("Poniente")
  expect(gate.reverse).toBe("Oriente")
  const e = {
    vehicleId: "test",
    plate: "AA0001",
    account,
    operator: "Valles",
    day: "2026-11-26",
    time: "12:00:00",
    point: gate.name,
    site: "A",
    category: "Liviano",
    confidence: "Alta",
    provider: "onway",
    rule: "Fija",
    source: "",
    revision: "",
    official: false,
    direction: gate.forward,
    aliases: ["puentes negros"],
    status: "Solo GPS",
    estimate: 550,
    charge: null,
    toleranceSeconds: gate.toleranceSeconds,
  }
  const b = {
    ...e,
    provider: "",
    time: "11:54:00",
    status: "Solo concesionaria",
    charge: 550,
    estimate: null,
  }
  expect(reconcile([e], [b])[0]?.status).toBe("Coincide")
  expect(reconcile([e], [{ ...b, direction: "Oriente" }])).toHaveLength(2)
  expect(reconcile([e], [{ ...b, time: "11:52:59" }])).toHaveLength(2)
  expect(reconcile([e, e], [b]).map((l) => l.status)).toEqual(["Pendiente", "Pendiente", "Pendiente"])
})

it("mantiene la mejor cobertura por cuenta y distingue medianoche de hora desconocida", async () => {
  const month = { ...f, from: "2026-09-01", to: "2026-09-30" }
  const original = {
    ...batch,
    periodoDesde: month.from,
    periodoHasta: month.to,
    revision: "20261221-prueba1",
    cuentas: [{ ...batch.cuentas[0], cobertura: "completa" }],
    transitos: [{ ...batch.transitos[0], fechaHora: "2026-09-20T00:00:00", horaInformada: true }],
  }
  await receiveBatch(JSON.stringify(original), IDS.user)
  for (const n of [1, 0]) {
    const partial = {
      ...original,
      revision: "20261221-parcial" + n,
      revisionAnterior: original.revision,
      cuentas: [{ ...batch.cuentas[0], origen: "manual", filas: n, monto: n * 100 }],
      totalMonto: n * 100,
      totalFilas: n,
      totalTransacciones: n,
      transitos: n ? [{ ...original.transitos[0], monto: 100 }] : [],
    }
    await receiveBatch(JSON.stringify(partial), IDS.user)
    const result = await report("all", month)
    expect(result.lines).toMatchObject([
      { charge: 3800, chargeTime: "00:00:00", revision: original.revision },
    ])
  }
  const unknown = {
    ...original,
    revision: "20261221-sinhora",
    transitos: [{ ...original.transitos[0], horaInformada: false }],
  }
  await receiveBatch(JSON.stringify(unknown), IDS.user)
  expect((await report("all", month)).lines).toMatchObject([{ chargeTime: "", status: "Pendiente" }])
  const empty = {
    ...original,
    revision: "20261221-cero",
    totalMonto: 0,
    totalFilas: 0,
    totalTransacciones: 0,
    transitos: [],
    cuentas: [{ ...original.cuentas[0], filas: 0, monto: 0 }],
  }
  await expect(receiveBatch(JSON.stringify(empty), IDS.user)).rejects.toThrow("Cobertura")
  empty.cuentas[0]!.cobertura = "sin_movimientos_confirmado"
  await receiveBatch(JSON.stringify(empty), IDS.user)
  expect((await report("all", month)).lines).toHaveLength(0)
})

it("guarda la categoría cobrada y la usa para proponer el perfil", async () => {
  const transitos = Array.from({ length: 6 }, (_, i) => ({
    clave: "s" + i,
    patente: "BB0002",
    cuentaId: "survias_chome",
    puntoCobro: "RIO CLARO",
    fechaHora: `2026-08-1${i}T12:00:00`,
    monto: 1000,
    categoria: "AUTOMÓVILES Y CAMIONETAS",
  }))
  await receiveBatch(
    JSON.stringify({
      ...batch,
      periodoDesde: "2026-08-01",
      periodoHasta: "2026-08-31",
      revision: "20261223-survias",
      cuentas: [{ cuentaId: "survias_chome", origen: "automatico", cobertura: "incompleta", filas: 6, monto: 6000 }],
      transitos,
      totalFilas: 6,
      totalTransacciones: 6,
      totalMonto: 6000,
    }),
    IDS.user,
  )
  expect((await reception("2026", true))["2026-08survias_chome"]).toEqual({
    state: "incompleta",
    official: false,
    passes: 6,
    total: 6000,
  })
  expect((await reception("2026", false))["2026-08survias_chome"]?.total).toBeNull()
  expect(await suggestProfiles("2026-12-23")).toMatchObject([
    { vehicleId: IDS.vB, plate: "BB-0002", category: "Liviano", total: 6, since: "2026-08-10", clear: true },
  ])
  const lines = (await report("all", { ...f, from: "2026-08-01", to: "2026-08-31" })).lines
  expect(lines[0]).toMatchObject({ billedCategory: "AUTOMÓVILES Y CAMIONETAS", charge: 1000 })
}, 30000)

const intento = (over: Partial<IntentoCuenta> = {}): IntentoCuenta => ({
  cuentaId: "ruta_sur_chome",
  consultadaEl: "2026-07-05",
  cobertura: "completa",
  fuentes: [],
  avisos: [],
  cobrosRepetidos: [],
  transitos: [
    {
      concesionaria: "ruta_sur",
      cuentaId: "ruta_sur_chome",
      patente: "AA0001",
      fechaHora: "2026-06-10T08:00:00",
      puntoCobro: "Santa Clara",
      monto: 4000,
      raw: {},
    },
  ],
  ...over,
})

it("un cierre leído del portal manda sobre lo parcial y sobre un archivo cargado después", async () => {
  const cell = async () => (await reception("2026", true))["2026-06ruta_sur_chome"]
  const [pass] = intento().transitos
  // Consultado antes de que termine el mes: queda parcial aunque el portal cuadre.
  expect(await storeResult(intento({ consultadaEl: "2026-06-20" }), "2026-06", IDS.user)).toBe("stored")
  expect(await cell()).toEqual({ state: "incompleta", official: false, passes: 1, total: 4000 })
  expect(await storeResult(intento({ cobertura: "fallida" }), "2026-06", IDS.user)).toBe("skipped")
  expect(await storeResult(intento({ cobertura: "incompleta", transitos: [] }), "2026-06", IDS.user)).toBe("skipped")

  const closed = intento({ transitos: [pass!, { ...pass!, fechaHora: "2026-06-28T08:00:00", monto: 5000 }] })
  expect(await storeResult(closed, "2026-06", IDS.user)).toBe("stored")
  expect(await cell()).toEqual({ state: "completa", official: true, passes: 2, total: 9000 })
  // Repetir la consulta con el mismo resultado no duplica lotes; una parcial posterior no lo reemplaza.
  expect(await storeResult({ ...closed, consultadaEl: "2026-07-09" }, "2026-06", IDS.user)).toBe("same")
  expect(await storeResult(intento({ cobertura: "incompleta" }), "2026-06", IDS.user)).toBe("skipped")

  await receiveBatch(
    JSON.stringify({
      ...batch,
      revision: "20261222-archivo",
      periodoDesde: "2026-06-01",
      periodoHasta: "2026-06-30",
      cuentas: [{ cuentaId: "ruta_sur_chome", origen: "automatico", cobertura: "completa", filas: 1, monto: 3800 }],
      transitos: [{ ...batch.transitos[0], cuentaId: "ruta_sur_chome", fechaHora: "2026-06-20T12:00:06" }],
    }),
    IDS.user,
  )
  expect(await cell()).toMatchObject({ official: true, total: 9000 })
}, 30000)

describe("cola de consultas", () => {
  const actor = { userId: IDS.user }
  const [a, b] = ["ruta_sur_chome", "ruta_maipo_chome"]
  const done = { coverage: "completa", passes: 1, error: null, notices: [], repeated: [] }
  const rows = () => testDb.select().from(schema.tollQueries).orderBy(schema.tollQueries.account, schema.tollQueries.month)

  beforeEach(async () => {
    await testDb.delete(schema.tollQueries)
  })

  it("guarda los accesos cifrados y la pantalla sólo sabe cuáles están", async () => {
    await settings.saveTollAccount(a!, { usuario: "76.000.000-0", clave: "secreta-1" }, actor)
    await settings.saveTollAccount(b!, { usuario: "76.000.000-0", clave: "secreta-2" }, actor)
    const stored = JSON.stringify(await testDb.select().from(schema.systemSettings))
    const audited = JSON.stringify(await testDb.select().from(schema.auditLog))
    expect(stored + audited).not.toContain("secreta")
    const status = await settings.tollSettingsStatus()
    expect(status.accounts.sort()).toEqual([b, a])
    expect(JSON.stringify(status)).not.toContain("76.000")
    expect((await settings.readTollAccess()).credentials.get(a!)).toEqual({ usuario: "76.000.000-0", clave: "secreta-1" })
  })

  it("atiende de a una, no repite la que está activa y recupera la que quedó huérfana", async () => {
    expect(await queries.enqueueQueries([{ account: a!, month: "2026-10" }], null)).toBe(1)
    expect(await queries.enqueueQueries([{ account: a!, month: "2026-10" }, { account: b!, month: "2026-10" }], IDS.user)).toBe(1)
    const first = await queries.claimQuery()
    // Lo pedido por una persona pasa antes que lo automático.
    expect(first).toMatchObject({ account: b, status: "running" })
    expect(await queries.claimQuery()).toBeNull()

    await queries.releaseQuery(first!.id)
    const again = await queries.claimQuery()
    expect(again!.id).toBe(first!.id)
    await testDb.update(schema.tollQueries).set({ heartbeatAt: "2026-01-01T00:00:00Z" }).where(eq(schema.tollQueries.id, again!.id))
    const second = await queries.claimQuery()
    expect(second!.account).toBe(a)
    expect((await rows()).find((q) => q.id === again!.id)).toMatchObject({ status: "failed", error: expect.stringContaining("interrumpió") })

    await queries.finishQuery(second!.id, done)
    // Terminada, el mismo mes se puede volver a pedir.
    expect(await queries.enqueueQueries([{ account: a!, month: "2026-10" }], IDS.user)).toBe(1)
    await queries.dropPending(a!, "Sin ingreso.")
    expect((await rows()).filter((q) => q.status === "pending")).toHaveLength(0)
  })

  it("pide solo el mes anterior, una vez al día, y se detiene tras tres fallas seguidas", async () => {
    const at = (day: number, hour = 12) => new Date(Date.UTC(2026, 11, day, hour))
    expect(await queries.enqueueAutomatic(at(5))).toBe(0)
    await settings.saveTollAuto(true, actor)
    expect(await queries.enqueueAutomatic(at(1))).toBe(0)
    expect(await queries.enqueueAutomatic(at(5, 9))).toBe(0)
    expect(await queries.enqueueAutomatic(at(5))).toBe(2)
    expect((await rows()).every((q) => q.month === "2026-11" && q.author === null)).toBe(true)
    // La cola guarda la hora real; se corre al día simulado para probar los siguientes.
    const settle = (day: number, error: string | null) =>
      testDb
        .update(schema.tollQueries)
        .set({ status: error ? "failed" : "done", error, createdAt: at(day).toISOString(), finishedAt: at(day).toISOString() })
        .where(eq(schema.tollQueries.status, "pending"))
    await testDb.update(schema.systemSettings).set({ updatedAt: "2026-12-01T00:00:00Z" })
    for (const day of [5, 6, 7]) {
      if (day > 5) expect(await queries.enqueueAutomatic(at(day))).toBe(2)
      await settle(day, "No ingresó.")
      expect(await queries.enqueueAutomatic(at(day, 20))).toBe(0)
    }
    expect(await queries.enqueueAutomatic(at(8))).toBe(0)
    // Una clave nueva vuelve a habilitar sólo esa cuenta.
    await testDb
      .update(schema.systemSettings)
      .set({ updatedAt: at(8).toISOString() })
      .where(eq(schema.systemSettings.key, "flota.peajes.cuenta." + a))
    expect(await queries.enqueueAutomatic(at(9))).toBe(1)
    await settle(9, null)
    await storeResult(
      intento({ consultadaEl: "2026-12-09", transitos: [{ ...intento().transitos[0]!, fechaHora: "2026-11-10T08:00:00" }] }),
      "2026-11",
      "automático",
    )
    expect(await queries.enqueueAutomatic(at(10))).toBe(0)
  })

  it("lo que falta de un año son los meses cerrados sin cobros completos, de cuentas con acceso", async () => {
    const missing = await queries.missingMonths("2026", "2026-12-23")
    expect(missing).not.toContainEqual({ account: a, month: "2026-06" })
    expect(missing).not.toContainEqual({ account: a, month: "2026-12" })
    expect(missing).toContainEqual({ account: a, month: "2026-10" })
    expect(missing.some((m) => m.account === "survias_chome")).toBe(false)
  })
})
