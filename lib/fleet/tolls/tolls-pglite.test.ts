import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { IDS, seedControlFixtures } from "@/lib/combustibles/control/queries/test-fixtures"
import documents from "./__fixtures__/mop-tariffs.json"
import { crearPdfConPosiciones } from "./portales/__tests__/pdf"
import type { IntentoCuenta } from "./portales/dominio/cobertura"
import type { TextItem } from "./tariffs"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
vi.mock("@/db", () => ({
  get db() {
    return testDb
  },
}))
vi.mock("server-only", () => ({}))
const notify = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/notification-create", () => ({ createNotifications: notify }))
vi.mock("@/lib/services/notification-targeting", () => ({
  getTechAlertRecipientIds: async () => ["ti"],
  getGlobalUserIdsWithPermission: async () => ["admin"],
}))
vi.stubEnv("DTE_SETTINGS_KEYRING", JSON.stringify({ prueba: Buffer.alloc(32, 7).toString("base64url") }))
vi.stubEnv("DTE_SETTINGS_ACTIVE_KEY_ID", "prueba")
const { currentCatalog, syncTolls } = await import("./sync")
const { report, summary } = await import("./report")
const { receiveBatch } = await import("./import")
const { lastMonths, reception } = await import("./lots")
const { monthCosts } = await import("./costs")
const { suggestProfiles } = await import("./suggestions")
const { storeResult } = await import("./store")
const settings = await import("./settings")
const queries = await import("./queries")
const options = await import("./options")
const board = await import("./board")
const exits = await import("./exits")
const { alertTolls } = await import("./alerts")
const watch = await import("./watch")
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

it("el costo del mes sale de los cobros, respeta el alcance de faena y avisa lo que falta", async () => {
  const { data, notes } = await monthCosts("all", "2026-08")
  expect(data.vehicles).toHaveLength(1)
  expect(data.rows.reduce((sum, row) => sum + row.at(-1)!, 0)).toBe(6000)
  expect(notes[0]).toMatchObject({ title: "Faltan cobros por recibir", href: "/peajes/portales" })
  expect(notes[0]!.body).toContain("Con datos parciales: Survías.")
  expect((await monthCosts([IDS.wsA], "2026-08")).data.rows).toHaveLength(0)
  // El vehículo cobrado en diciembre estaba marcado como uso personal.
  const december = await monthCosts("all", "2026-12")
  expect(december.data.rows).toHaveLength(0)
  expect(december.notes.map((n) => n.title)).toContain("El uso personal no se suma")
}, 30000)

it("un cobro con la patente mal leída va al vehículo que pasó y conserva la que se cobró", async () => {
  const february = { ...f, from: "2026-02-01", to: "2026-02-28" }
  await receiveBatch(
    JSON.stringify({
      ...batch,
      revision: "20261223-malleida",
      periodoDesde: february.from,
      periodoHasta: february.to,
      totalMonto: 7600,
      totalFilas: 2,
      totalTransacciones: 2,
      cuentas: [{ ...batch.cuentas[0], filas: 2, monto: 7600 }],
      transitos: ["FZFS28", "FZFS29"].map((patente, i) => ({ ...batch.transitos[0], clave: "m" + i, patente, fechaHora: `2026-02-1${i}T12:00:00` })),
    }),
    IDS.user,
  )
  const plates = async () => (await report("all", february)).lines.map((l) => [l.plate, l.misreadPlate, Boolean(l.vehicleId)])
  expect(await plates()).toEqual([["FZFS29", undefined, false], ["FZFS28", undefined, false]])
  await testDb.insert(schema.fuelVehicles).values({ ...(await testDb.select().from(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, IDS.vA)))[0]!, id: "real", plate: "FZFS-26", code: "KCH-119" })
  expect(await plates()).toEqual([["FZFS29", undefined, false], ["FZFS-26", "FZFS28", true]])
  const { notes } = await monthCosts("all", "2026-02")
  expect(notes.find((n) => n.title.includes("no está en la flota"))?.body).toContain("FZFS-29")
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
    await settings.saveTollSchedule({ auto: true, day: 6, hour: 7 }, actor)
    expect(await queries.enqueueAutomatic(at(5))).toBe(0)
    await settings.saveTollSchedule({ auto: true, day: 2, hour: 7 }, actor)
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

  it("un rango pide sólo lo que falta, salvo que se quiera leer de nuevo, y nunca un mes futuro", async () => {
    const range = (over = {}) =>
      queries.rangeMonths({ accounts: [a!, "survias_chome"], from: "2026-05", to: "2026-07", again: false, ...over }, "2026-12-23")
    // Junio está cerrado; Survías no tiene clave guardada.
    expect(await range()).toEqual([{ account: a, month: "2026-07" }, { account: a, month: "2026-05" }])
    expect((await range({ again: true })).map((m) => m.month)).toEqual(["2026-07", "2026-06", "2026-05"])
    expect((await range({ from: "2026-12", to: "2027-02" })).map((m) => m.month)).toEqual(["2026-12"])
    expect((await lastMonths()).get(a!)).toBe("2026-11")
  })

  it("una cuenta en pausa sale de lo automático y de lo que falta, y vuelve al reanudarla", async () => {
    const at = new Date("2027-01-05T15:00:00Z")
    await settings.saveTollPause(a!, true, actor)
    expect((await settings.tollSettingsStatus()).paused).toEqual([a])
    expect((await queries.missingMonths("2026", "2026-12-23")).some((m) => m.account === a)).toBe(false)
    expect(await queries.enqueueAutomatic(at)).toBe(1)
    await settings.saveTollPause(a!, false, actor)
    expect(await queries.enqueueAutomatic(at)).toBe(1)
    expect((await rows()).map((q) => q.month)).toEqual(["2026-12", "2026-12"])
  })

  it("prueba un ingreso sin mes, aparte de las consultas de esa cuenta", async () => {
    const probe = { account: a!, month: null }
    expect(await queries.enqueueQueries([probe, { account: a!, month: "2026-10" }], IDS.user)).toBe(2)
    expect(await queries.enqueueQueries([probe], IDS.user)).toBe(0)
    const claimed = await queries.claimQuery()
    await queries.finishQuery(claimed!.id, { ...queries.NOTHING, coverage: options.LOGIN_ONLY })
    expect((await board.lastLogins()).get(a!)).toMatchObject({ ok: true })
    const next = await queries.claimQuery()
    await queries.finishQuery(next!.id, { ...queries.NOTHING, coverage: options.NO_LOGIN, error: "Clave rechazada." })
    expect((await board.lastLogins()).get(a!)).toMatchObject({ ok: false, error: "Clave rechazada." })
    // El tablero del año sólo lleva meses; el historial, todo.
    expect((await board.yearQueries("2026")).every((q) => q.month !== null)).toBe(true)
    expect((await board.recentQueries()).some((q) => q.month === null)).toBe(true)
  })

  it("cancela en el acto lo que espera y avisa al servicio de lo que corre", async () => {
    await queries.enqueueQueries([{ account: a!, month: "2026-10" }, { account: b!, month: "2026-10" }], IDS.user)
    const running = await queries.claimQuery()
    const waiting = (await rows()).find((q) => q.status === "pending")!
    expect(await queries.cancelQuery(waiting.id)).toBe("cancelled")
    expect(await queries.beat(running!.id)).toEqual({ cancelled: false })
    expect(await queries.cancelQuery(running!.id)).toBe("stopping")
    expect((await board.recentQueries())[0]).toMatchObject({ id: running!.id, stopping: true })
    expect(await queries.beat(running!.id)).toEqual({ cancelled: true })
    // Un deploy justo entonces no la devuelve a la cola.
    await queries.releaseQuery(running!.id)
    expect((await rows()).map((q) => q.status)).toEqual(["cancelled", "cancelled"])
    expect(await queries.cancelQuery(running!.id)).toBeNull()
  })

  it("guarda los pasos y la captura, y se la lleva al borrar la consulta", async () => {
    await queries.enqueueQueries([{ account: a!, month: "2026-10" }], IDS.user)
    const { id } = (await queries.claimQuery())!
    await queries.addStep(id, "Navegador abierto.")
    await queries.addStep(id, "Ingreso: sesión nueva.")
    await queries.saveShot(id, Buffer.from("foto"))
    const detail = await board.queryDetail(id)
    expect(detail).toMatchObject({ hasShot: true, row: { lastStep: "Ingreso: sesión nueva.", status: "running" } })
    expect(detail!.steps.map((s) => s.text)).toEqual(["Navegador abierto.", "Ingreso: sesión nueva."])
    expect((await queries.readShot(id))!.toString()).toBe("foto")
    await testDb.update(schema.tollQueryShots).set({ createdAt: "2026-01-01T00:00:00Z" })
    await queries.pruneShots()
    expect(await queries.readShot(id)).toBeNull()
  })

  it("avisa a TI si el servicio calla y a la administración cuando termina la tanda", async () => {
    await queries.enqueueQueries([{ account: a!, month: "2026-11" }, { account: b!, month: "2026-11" }], null)
    await queries.beat()
    notify.mockClear()
    expect(await alertTolls()).toEqual({ workerDown: false, portals: 0, tariffs: 0 })

    const old = "2026-01-01T00:00:00Z"
    await testDb.update(schema.systemSettings).set({ value: old }).where(eq(schema.systemSettings.key, queries.workerKey))
    expect((await alertTolls(new Date(Date.now() + 20 * 60_000))).workerDown).toBe(true)
    expect(notify).toHaveBeenLastCalledWith(["ti"], expect.objectContaining({ entityHref: "/ti/integraciones" }))

    const first = await queries.claimQuery()
    await queries.finishQuery(first!.id, { ...queries.NOTHING, coverage: options.NO_LOGIN, error: "Clave rechazada." })
    const second = await queries.claimQuery()
    await queries.finishQuery(second!.id, done)
    notify.mockClear()
    expect(await alertTolls()).toEqual({ workerDown: false, portals: 1, tariffs: 0 })
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      ["admin"],
      expect.objectContaining({ title: "Peajes no pudo entrar a un portal", body: expect.stringContaining("Ruta") }),
    )
  })
})

describe("salidas de respaldo", () => {
  const actor = { userId: IDS.user }
  const account = "costa_arauco_chome"
  const vps = (name: string) => ({ kind: "ssh" as const, name, host: `${name}.test`, port: 22, user: "chome", cloudflare: false })
  const names = async (now?: number) => (await exits.exitRoute(account, now)).map((exit) => exit?.name ?? "servidor")
  const ids = async () => Object.fromEntries((await exits.exitsStatus()).exits.map((exit) => [exit.name, exit.id]))

  it("crea la llave con la primera, guarda cifrada la privada y sólo muestra la pública", async () => {
    expect(await exits.exitsStatus()).toEqual({ authorize: null, exits: [] })
    expect(await names()).toEqual(["servidor"])
    await exits.saveExit(vps("debian"), "", null, actor)
    const { authorize, exits: rows } = await exits.exitsStatus()
    expect(authorize).toMatch(/'restrict,port-forwarding,permitopen="\*:443",command="\/bin\/false" ssh-ed25519 \S+ plataforma-peajes'/)
    expect(rows).toMatchObject([{ name: "debian", testing: false, at: null, error: null }])
    const visible = JSON.stringify([rows, await testDb.select().from(schema.systemSettings), await testDb.select().from(schema.auditLog)])
    expect(visible).not.toContain("PRIVATE KEY")
    expect((await exits.exitRoute(account))[1]).toMatchObject({ privateKey: expect.stringContaining("BEGIN OPENSSH PRIVATE KEY") })

    await exits.saveExit(vps("oracle"), "", null, actor)
    expect((await exits.exitsStatus()).authorize).toBe(authorize)
    expect(await names()).toEqual(["servidor", "debian", "oracle"])
  })

  it("respeta el orden y olvida la identidad del equipo al editarlo", async () => {
    const { debian, oracle } = await ids()
    await exits.raiseExit(oracle!, actor)
    expect(await names()).toEqual(["servidor", "oracle", "debian"])

    await exits.askExitCheck(debian!)
    expect((await exits.exitsToCheck()).map((exit) => exit.name)).toEqual(["debian"])
    await exits.recordExit(debian!, { error: null, hostKey: "huella-1" })
    await exits.recordExit(debian!, { error: "No se pudo conectar con el equipo." })
    expect(await exits.exitsToCheck()).toEqual([])
    expect((await exits.exitRoute(account))[2]).toMatchObject({ name: "debian", hostKey: "huella-1" })
    expect((await exits.exitsStatus()).exits[1]).toMatchObject({ testing: false, at: expect.any(String), error: "No se pudo conectar con el equipo." })

    await exits.saveExit({ ...vps("debian"), host: "otro.test" }, "", debian!, actor)
    expect((await exits.exitRoute(account))[2]).toMatchObject({ host: "otro.test", hostKey: undefined })
    expect((await exits.exitsStatus()).exits[1]).toMatchObject({ at: null, error: null })
  })

  it("parte un día por la que abrió y después vuelve a probar con el servidor", async () => {
    const now = Date.parse("2026-12-24T12:00:00Z")
    const debian = (await exits.exitRoute(account)).find((exit) => exit?.name === "debian")!
    await exits.rememberExit(account, debian, now)
    expect(await names(now + 3_600_000)).toEqual(["debian", "servidor", "oracle"])
    // Usarla de nuevo no corre la fecha: si no, nunca se volvería al servidor.
    await exits.rememberExit(account, debian, now + 20 * 3_600_000)
    expect(await names(now + 25 * 3_600_000)).toEqual(["servidor", "oracle", "debian"])
    await exits.rememberExit(account, null, now)
    expect(await names(now)).toEqual(["servidor", "oracle", "debian"])
  })

  it("al quitar la última borra la llave", async () => {
    for (const id of Object.values(await ids())) await exits.removeExit(id, actor)
    expect(await exits.exitsStatus()).toEqual({ authorize: null, exits: [] })
    const keys = (await testDb.select().from(schema.systemSettings)).map((row) => row.key)
    expect(keys.filter((key) => key.startsWith("flota.peajes.salidas"))).toEqual([])
  })

  describe("por proxy", () => {
    const webshare = (name: string) => ({ kind: "proxy" as const, name, host: "45.38.107.97", port: 6014, user: "abcd-cl-1" })
    const stored = async () => (await testDb.select().from(schema.systemSettings)).filter((row) => row.key.startsWith("flota.peajes.salidas"))
    const passwords = async () => (await exits.exitRoute(account)).flatMap((exit) => (exit?.kind === "proxy" ? [[exit.name, exit.password]] : []))

    it("guarda cifrada la clave, no la muestra y no crea la llave de los equipos", async () => {
      await exits.saveExit(webshare("uno"), "secreta-1", null, actor)
      await exits.saveExit(webshare("dos"), "secreta-2", null, actor)
      const status = await exits.exitsStatus()
      expect(status).toMatchObject({ authorize: null, exits: [{ name: "uno", kind: "proxy" }, { name: "dos" }] })
      expect(await passwords()).toEqual([["uno", "secreta-1"], ["dos", "secreta-2"]])
      expect((await stored()).map((row) => row.key).sort()).toEqual(["flota.peajes.salidas", "flota.peajes.salidas.claves"])
      expect(JSON.stringify([status, await stored(), await testDb.select().from(schema.auditLog)])).not.toContain("secreta")
    })

    it("al editar conserva la clave o la cambia, sin tocar la del otro", async () => {
      await exits.saveExit({ ...webshare("uno"), port: 7000 }, "", (await ids()).uno!, actor)
      expect((await exits.exitRoute(account))[1]).toMatchObject({ name: "uno", port: 7000, password: "secreta-1" })
      await exits.saveExit(webshare("uno"), "nueva", (await ids()).uno!, actor)
      await exits.raiseExit((await ids()).dos!, actor)
      expect(await passwords()).toEqual([["dos", "secreta-2"], ["uno", "nueva"]])
    })

    it("convive con un equipo: cada tipo borra lo suyo al quitar el último", async () => {
      await exits.saveExit(vps("debian"), "", null, actor)
      expect((await exits.exitsStatus()).authorize).toContain("ssh-ed25519")
      await exits.removeExit((await ids()).debian!, actor)
      expect((await exits.exitsStatus()).authorize).toBeNull()
      expect(await passwords()).toHaveLength(2)

      await exits.saveExit(vps("debian"), "", null, actor)
      for (const name of ["uno", "dos"]) await exits.removeExit((await ids())[name]!, actor)
      expect((await stored()).map((row) => row.key)).not.toContain("flota.peajes.salidas.claves")
      expect(await names()).toEqual(["servidor", "debian"])
    })

    it("lee como equipos las salidas guardadas antes de que hubiera proxies", async () => {
      const [row] = (await stored()).filter(({ key }) => key === "flota.peajes.salidas")
      const old = (JSON.parse(row!.value) as Record<string, unknown>[]).map(({ kind: _, ...exit }) => exit)
      await testDb.update(schema.systemSettings).set({ value: JSON.stringify(old) }).where(eq(schema.systemSettings.key, row!.key))
      expect((await exits.exitRoute(account))[1]).toMatchObject({ kind: "ssh", name: "debian", privateKey: expect.any(String) })
      await exits.removeExit((await ids()).debian!, actor)
      expect(await stored()).toEqual([])
    })
  })
})

describe("tarifas del MOP", () => {
  const files: Record<string, string> = {
    valles_biobio_chome: "CONCE-CABRERO",
    ruta_nahuelbuta_chome: "NAHUELBUTA",
    costa_arauco_chome: "RUTA-160",
    puente_industrial_chome: "PUENTE-INDUSTRIAL-1",
    ruta_maipo_chome: "SANTIAGO-TALCA",
    ruta_sur_chome: "CHILLAN-COLLIPULLI",
  }
  const base = "https://concesiones.mop.gob.cl/uploads/sites/4/"
  type Edit = (text: string, account: string) => string
  const raise: Edit = (text) =>
    text.startsWith("$") ? "$" + (Math.round((Number(text.replace(/\D/g, "")) * 1.05) / 50) * 50).toLocaleString("es-CL", { useGrouping: "always" as never }) : text.replace("TARIFAS 2026", "TARIFAS 2027")
  /** El sitio del MOP con los documentos reales de 2026, retocados por `edit`. `down` son rutas que no responden. */
  const publish = (folder: string, edit: Edit = (text) => text, down: string[] = []) => {
    const site = vi.fn(async (url: string) => {
      if (down.some((part) => url.includes(part))) return new Response("", { status: 503 })
      if (url.endsWith("/")) return new Response(Object.values(files).map((file) => `<a href="${base}${folder}/${file}.pdf">PDF</a>`).join(""))
      const account = Object.keys(files).find((key) => url === `${base}${folder}/${files[key]}.pdf`)!
      const items = (documents as unknown as Record<string, TextItem[]>)[`2026/${account}`]!
      return new Response(new Uint8Array(crearPdfConPosiciones(items.map(([x, y, text]) => [x, y, edit(text, account)] as const))))
    })
    vi.stubGlobal("fetch", site)
    return site
  }
  const catalogs = () => testDb.select().from(schema.tollCatalogs)
  const lastRate = async (id: string) => (await currentCatalog()).catalog.points.find((p) => p.id === id)!.rates.at(-1)!

  beforeEach(async () => {
    await testDb.delete(schema.tollCatalogs)
    await testDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, watch.tariffKey))
    notify.mockClear()
  })
  afterAll(async () => {
    vi.unstubAllGlobals()
    await testDb.delete(schema.tollCatalogs)
  })

  it("carga el año nuevo en cuanto el MOP lo publica y revisa una sola vez al día", async () => {
    let site = publish("2026/01")
    const { state, loaded } = await watch.checkTariffs(new Date("2026-12-23T12:00:00Z"))
    expect(loaded).toEqual([])
    expect(await catalogs()).toEqual([])
    expect(Object.values(state.accounts).map((entry) => [Boolean(entry.sha), entry.problem])).toEqual(Object.keys(files).map(() => [true, undefined]))
    await watch.checkTariffs(new Date("2026-12-23T18:00:00Z"))
    expect(site).toHaveBeenCalledTimes(7)

    site = publish("2027/01", raise)
    expect((await watch.checkTariffs(new Date("2027-01-04T12:00:00Z"))).loaded).toEqual(Object.keys(files))
    expect(await catalogs()).toMatchObject([{ author: watch.TARIFF_AUTHOR }])
    expect(await lastRate("INT_280")).toMatchObject({ from: "2027-01-01", to: "2027-12-31", source: `${base}2027/01/CONCE-CABRERO.pdf`, amounts: [1200, 4100, 4100, 7350, 12250, 13000, 20350, 12250, 12250, null] })
    // Los urbanos no se cargan solos.
    expect((await lastRate("DGC17_187")).to).toBe("2026-12-31")
    expect((await watch.checkTariffs(new Date("2027-01-05T12:00:00Z"))).loaded).toEqual([])
    expect(await catalogs()).toHaveLength(1)
  })

  it("lo que no se puede leer no se publica: avisa una vez y se resuelve cargándolo a mano", async () => {
    publish("2026/01")
    await watch.checkTariffs(new Date("2026-12-23T12:00:00Z"))
    const now = new Date("2027-01-04T12:00:00Z")
    publish("2027/01", (text, account) => (account === "ruta_nahuelbuta_chome" && text === "Buses 2 ejes" ? "Vehículos nuevos" : raise(text, account)))
    const { state, loaded } = await watch.checkTariffs(now)
    expect(loaded).toHaveLength(5)
    expect(watch.tariffProblems(state)).toEqual([expect.stringContaining("Ruta Nahuelbuta: ")])
    expect((await lastRate("COIHUE")).to).toBe("2026-12-31")
    expect((await alertTolls(now)).tariffs).toBe(1)
    expect(notify).toHaveBeenCalledWith(["admin"], expect.objectContaining({ entityHref: "/admin/peajes#tarifas", body: expect.stringContaining("Ruta Nahuelbuta") }))

    const { catalog } = await currentCatalog()
    const fixed = structuredClone(catalog)
    const coihue = fixed.points.find((p) => p.id === "COIHUE")!
    coihue.rates.push({ ...coihue.rates[0]!, from: "2027-01-01", to: "2027-12-31" })
    await watch.settleTariffs(catalog, fixed)
    expect(watch.tariffProblems(await watch.tariffState())).toEqual([])
    // El mismo documento ilegible no vuelve a molestar.
    expect(watch.tariffProblems((await watch.checkTariffs(new Date("2027-01-05T12:00:00Z"))).state)).toEqual([])
  })

  it("si el sitio falla deja todo como estaba y avisa sólo a la semana", async () => {
    publish("2026/01")
    const before = (await watch.checkTariffs(new Date("2026-12-23T12:00:00Z"))).state
    publish("2026/01", undefined, ["NAHUELBUTA"])
    const partial = (await watch.checkTariffs(new Date("2026-12-24T12:00:00Z"))).state
    expect(partial).toMatchObject({ accounts: before.accounts, failedSince: "2026-12-24T12:00:00.000Z" })
    publish("2026/01", undefined, ["mop.gob.cl"])
    const down = (await watch.checkTariffs(new Date("2026-12-25T12:00:00Z"))).state
    expect(down).toMatchObject({ accounts: before.accounts, failedSince: "2026-12-24T12:00:00.000Z" })
    expect((await alertTolls(new Date("2026-12-26T12:00:00Z"))).tariffs).toBe(0)
    expect((await alertTolls(new Date("2027-01-02T12:00:00Z"))).tariffs).toBe(1)
    publish("2026/01")
    expect((await watch.checkTariffs(new Date("2027-01-02T12:00:00Z"))).state.failedSince).toBeUndefined()
  })
})
