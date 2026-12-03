import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { describe, it, expect, beforeEach, vi } from "vitest"
import path from "node:path"
import { asc, eq } from "drizzle-orm"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error — PGlite es estructuralmente compatible en runtime.
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { syncVisionLinkHealth } = await import("./visionlink-health-sync")
const { resetVisionLinkTokenCache } = await import("./visionlink-client")
const { addDaysToPlainDate } = await import("@/lib/utils")

const credentials = { clientId: "id", clientSecret: "secret" }
// 15:00 UTC = 12:00 en Chile: hoy es el 3 de diciembre en ambos relojes.
const NOW = new Date("2026-12-03T15:00:00Z")
const TODAY = "2026-12-03"
const DAY_MS = 86_400_000

interface FaultSpec {
  serial?: string
  occurredAt: string
  fmi?: number
  occurrences?: number | null
  receivedAt?: string | null
}

const fault = ({ serial = "M5K05234", occurredAt, fmi = 0, occurrences = 5, receivedAt = occurredAt }: FaultSpec) => ({
  equipmentHeader: { make: "CAT", model: "950GC", serialNumber: serial, equipmentId: "CR52 CH" },
  faultBlock: {
    severity: "Medium", faultType: "Event", faultDescription: "Low Intake Manifold Pressure", sourceDescription: "Engine",
    mid: 263, cid: 0, eid: 1045, fmi, spn: 0, faultOccurredTime: occurredAt, faultReceivedTime: receivedAt, occurrences,
  },
  hourMeter: 29165.6,
})

interface ApiConfig {
  summaries?: unknown[] | number
  faults?: ReturnType<typeof fault>[]
  /** Estado HTTP forzado para una consulta de fallas (por ejemplo 400 en la ventana más antigua). */
  faultsStatus?: (url: URL, calls: URL[]) => number | undefined
}

/** API simulada: token, Asset Summary y Faults History filtrando por el rango pedido. */
function api(config: ApiConfig = {}) {
  const calls = { summary: [] as URL[], faults: [] as URL[] }
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input))
    if (url.hostname === "login.microsoftonline.com") return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }), { status: 200 })
    if (url.pathname.includes("assetSummary")) {
      calls.summary.push(url)
      if (typeof config.summaries === "number") return new Response("{}", { status: config.summaries })
      return new Response(JSON.stringify({ assetSummaries: config.summaries ?? [], responseMetadata: {} }), { status: 200 })
    }
    if (url.pathname.includes("faultsHistory")) {
      calls.faults.push(url)
      const forced = config.faultsStatus?.(url, calls.faults)
      if (forced) return new Response("{}", { status: forced })
      const start = Date.parse(url.searchParams.get("startTime")!)
      const end = Date.parse(url.searchParams.get("endTime")!)
      const list = (config.faults ?? []).filter((item) => {
        const at = Date.parse(item.faultBlock.faultOccurredTime)
        return at >= start && at <= end
      })
      return new Response(JSON.stringify({ faults: list, responseMetadata: {} }), { status: 200 })
    }
    throw new Error(`URL inesperada: ${url}`)
  })
  return { fetchImpl, calls }
}

const summary = (overrides: Record<string, unknown> = {}) => ({
  equipmentHeader: { make: "CAT", model: "950GC", serialNumber: "M5K05234", equipmentId: "CR52 CH" },
  subscription: "Performance", assetStatus: "Asset Off", deviceStatus: "Reporting", deviceInfo: { deviceType: "PLE683" },
  hourMeter: { value: 100, lastReportedTime: "2026-12-03T13:54:16.000Z" },
  lastKnownLocation: { latitude: -37.2, longitude: -71.9, address: "Tucapel", lastReportedTimeUtc: "2026-12-03T13:54:16.000Z" },
  ...overrides,
})

const faultRows = () => inMemoryDb.select().from(schema.visionlinkFaults).orderBy(asc(schema.visionlinkFaults.occurredAt))
const statusRow = async (serial: string) => (await inMemoryDb.select().from(schema.visionlinkAssetStatus)
  .where(eq(schema.visionlinkAssetStatus.serialNumber, serial)))[0]

describe("syncVisionLinkHealth (PostgreSQL)", () => {
  beforeEach(async () => {
    resetVisionLinkTokenCache()
    await inMemoryDb.delete(schema.visionlinkFaults)
    await inMemoryDb.delete(schema.visionlinkAssetStatus)
  })

  it("la misma falla en dos corridas queda una sola fila y toma las occurrences nuevas", async () => {
    const occurredAt = "2026-12-03T10:00:00Z"
    const first = await syncVisionLinkHealth(credentials, {
      now: () => NOW, fetchImpl: api({ faults: [fault({ occurredAt, occurrences: 5 })] }).fetchImpl,
    })
    expect(first).toMatchObject({ faultsInserted: 1, faultsUpdated: 0, failedWindows: [] })
    const [created] = await faultRows()

    // Vuelve cada hora con otro conteo y otra hora de recepción: la fila se actualiza, no se duplica.
    const second = await syncVisionLinkHealth(credentials, {
      now: () => NOW,
      fetchImpl: api({ faults: [fault({ occurredAt, occurrences: 9, receivedAt: "2026-12-03T11:30:00.000Z" })] }).fetchImpl,
    })
    expect(second).toMatchObject({ faultsInserted: 0, faultsUpdated: 1 })
    const rows = await faultRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: created!.id, occurrences: 9, serialNumber: "M5K05234", description: "Low Intake Manifold Pressure" })
    expect(new Date(rows[0]!.receivedAt!).toISOString()).toBe("2026-12-03T11:30:00.000Z")
    expect(new Date(rows[0]!.firstSeenAt).getTime()).toBe(new Date(created!.firstSeenAt).getTime())

    // Una tercera igual no toca nada: ni cuenta como actualizada ni mueve updated_at.
    const third = await syncVisionLinkHealth(credentials, {
      now: () => NOW,
      fetchImpl: api({ faults: [fault({ occurredAt, occurrences: 9, receivedAt: "2026-12-03T11:30:00.000Z" })] }).fetchImpl,
    })
    expect(third).toMatchObject({ faultsInserted: 0, faultsUpdated: 0 })
    expect((await faultRows())[0]!.updatedAt).toBe(rows[0]!.updatedAt)
  })

  it("el mismo instante escrito de otra forma entre corridas no duplica la falla (la llave usa el instante normalizado)", async () => {
    await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl: api({ faults: [fault({ occurredAt: "2026-12-03T10:00:00Z" })] }).fetchImpl })
    const second = await syncVisionLinkHealth(credentials, {
      now: () => NOW, fetchImpl: api({ faults: [fault({ occurredAt: "2026-12-03T10:00:00.000Z" })] }).fetchImpl,
    })
    expect(second).toMatchObject({ faultsInserted: 0, faultsUpdated: 0 })
    const rows = await faultRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]!.faultKey).toBe("CAT|M5K05234|2026-12-03T10:00:00.000Z|Event|263|0|1045|0|0")
  })

  describe("occurrences y received_at nunca retroceden (B1)", () => {
    const occurredAt = "2026-12-03T10:00:00Z"
    const run = (spec: Partial<FaultSpec>) => syncVisionLinkHealth(credentials, {
      now: () => NOW, fetchImpl: api({ faults: [fault({ occurredAt, ...spec })] }).fetchImpl,
    })

    it("una página atrasada con menos occurrences y una recepción anterior no pisa lo ya guardado", async () => {
      await run({ occurrences: 9, receivedAt: "2026-12-03T11:30:00.000Z" })
      const result = await run({ occurrences: 5, receivedAt: "2026-12-03T10:30:00.000Z" })
      expect(result).toMatchObject({ faultsInserted: 0, faultsUpdated: 0 })
      const [row] = await faultRows()
      expect(row).toMatchObject({ occurrences: 9 })
      expect(new Date(row!.receivedAt!).toISOString()).toBe("2026-12-03T11:30:00.000Z")
    })

    it("sube cada campo por su cuenta: más occurrences con recepción anterior sólo cambia occurrences", async () => {
      await run({ occurrences: 5, receivedAt: "2026-12-03T11:30:00.000Z" })
      const result = await run({ occurrences: 12, receivedAt: "2026-12-03T10:30:00.000Z" })
      expect(result).toMatchObject({ faultsUpdated: 1 })
      const [row] = await faultRows()
      expect(row).toMatchObject({ occurrences: 12 })
      expect(new Date(row!.receivedAt!).toISOString()).toBe("2026-12-03T11:30:00.000Z")
    })

    it("un valor ausente en la corrida nueva no pisa el que había", async () => {
      await run({ occurrences: 9, receivedAt: "2026-12-03T11:30:00.000Z" })
      const result = await run({ occurrences: null, receivedAt: null })
      expect(result).toMatchObject({ faultsUpdated: 0 })
      const [row] = await faultRows()
      expect(row).toMatchObject({ occurrences: 9 })
      expect(new Date(row!.receivedAt!).toISOString()).toBe("2026-12-03T11:30:00.000Z")
    })

    it("la fila nueva con valores ausentes los completa en la siguiente corrida que sí los trae", async () => {
      await run({ occurrences: null, receivedAt: null })
      expect((await faultRows())[0]).toMatchObject({ occurrences: null, receivedAt: null })
      await run({ occurrences: 4, receivedAt: "2026-12-03T11:30:00.000Z" })
      expect((await faultRows())[0]).toMatchObject({ occurrences: 4 })
    })

    it("la misma falla repetida dentro de una respuesta se queda con el mayor, en cualquier orden", async () => {
      const first = fault({ occurredAt, occurrences: 3, receivedAt: "2026-12-03T10:10:00.000Z" })
      const second = fault({ occurredAt, occurrences: 9, receivedAt: "2026-12-03T10:05:00.000Z" })
      for (const faults of [[first, second], [second, first]]) {
        await inMemoryDb.delete(schema.visionlinkFaults)
        const result = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl: api({ faults }).fetchImpl })
        expect(result.faultsInserted).toBe(1)
        const [row] = await faultRows()
        expect(row).toMatchObject({ occurrences: 9 })
        expect(new Date(row!.receivedAt!).toISOString()).toBe("2026-12-03T10:10:00.000Z")
      }
    })

    it("dentro de una respuesta, un duplicado sin valores no borra los del otro", async () => {
      const full = fault({ occurredAt, occurrences: 7, receivedAt: "2026-12-03T10:10:00.000Z" })
      const bare = fault({ occurredAt, occurrences: null, receivedAt: null })
      await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl: api({ faults: [full, bare] }).fetchImpl })
      const [row] = await faultRows()
      expect(row).toMatchObject({ occurrences: 7 })
      expect(new Date(row!.receivedAt!).toISOString()).toBe("2026-12-03T10:10:00.000Z")
    })
  })

  it("distingue las fallas que sólo difieren en el código (fmi) y descarta las repetidas dentro de la respuesta", async () => {
    const occurredAt = "2026-12-03T10:00:00Z"
    const result = await syncVisionLinkHealth(credentials, {
      now: () => NOW,
      fetchImpl: api({ faults: [fault({ occurredAt, fmi: 0 }), fault({ occurredAt, fmi: 3 }), fault({ occurredAt, fmi: 3 })] }).fetchImpl,
    })
    expect(result.faultsInserted).toBe(2)
    expect((await faultRows()).map((row) => row.fmi).sort()).toEqual([0, 3])
  })

  it("tabla vacía pide 24 meses en ventanas de ≤ 89 días", async () => {
    const { fetchImpl, calls } = api()
    const result = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })

    const windows = calls.faults
      .map((url) => ({ start: Date.parse(url.searchParams.get("startTime")!), end: Date.parse(url.searchParams.get("endTime")!), url }))
      .sort((a, b) => a.start - b.start)
    expect(windows.length).toBeGreaterThan(1)
    // La primera (más antigua) no pasa de hoy − 729 días; la última termina ahora.
    expect(windows[0]!.start).toBeGreaterThanOrEqual(Date.parse(`${addDaysToPlainDate(TODAY, -729)}T00:00:00Z`))
    expect(windows.at(-1)!.end).toBe(NOW.getTime())
    for (const window of windows) {
      expect((window.end - window.start) / DAY_MS).toBeLessThanOrEqual(89)
      expect(window.url.searchParams.get("startTime")).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00Z$/)
      expect(window.url.searchParams.get("endTime")).toMatch(/Z$/)
      expect(window.url.searchParams.get("language")).toBeNull()
    }
    // Contiguas: cada una empieza donde termina la anterior (sin huecos entre una y otra).
    for (let index = 1; index < windows.length; index++) expect(windows[index]!.start).toBeLessThanOrEqual(windows[index - 1]!.end)
    // Se piden de la más nueva a la más antigua.
    expect(Date.parse(calls.faults[0]!.searchParams.get("startTime")!)).toBe(windows.at(-1)!.start)
    expect(result).toMatchObject({ faultsFrom: `${addDaysToPlainDate(TODAY, -729)}T00:00:00Z`, faultsTo: NOW.toISOString(), failedWindows: [] })
  })

  it("una ventana con 400 no tumba las otras", async () => {
    const oldest = `${addDaysToPlainDate(TODAY, -729)}T00:00:00Z`
    const recent = fault({ occurredAt: "2026-12-01T10:00:00Z", fmi: 1 })
    const older = fault({ occurredAt: "2026-02-10T10:00:00Z", fmi: 2 })
    const { fetchImpl } = api({
      faults: [recent, older],
      // La ventana más antigua queda fuera del tope de 24 meses: la API la rechaza.
      faultsStatus: (url) => (url.searchParams.get("startTime") === oldest ? 400 : undefined),
    })
    const result = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })

    expect(result.failedWindows).toHaveLength(1)
    // Es la más antigua de una carga histórica y la API dijo 400: pasó el tope de 24 meses, no es una falla.
    expect(result.failedWindows[0]).toMatchObject({ code: "VISIONLINK_HTTP_ERROR", status: 400, beyondRetention: true })
    expect(result.failedWindows[0]!.from).toBe(addDaysToPlainDate(TODAY, -729))
    expect(result.faultsInserted).toBe(2)
    expect((await faultRows()).map((row) => row.fmi)).toEqual([2, 1])
  })

  it("si fallan todas las ventanas, la corrida falla con el código del cliente", async () => {
    const { fetchImpl } = api({ faultsStatus: () => 400 })
    await expect(syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })).rejects.toMatchObject({ code: "VISIONLINK_HTTP_ERROR" })
  })

  it("con credenciales rechazadas en Faults no insiste ventana tras ventana", async () => {
    const { fetchImpl, calls } = api({ faultsStatus: () => 403 })
    await expect(syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })).rejects.toMatchObject({ code: "VISIONLINK_AUTH_FAILED" })
    expect(calls.faults).toHaveLength(1)
  })

  it("con fallas guardadas pide sólo los últimos 2 días", async () => {
    await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl: api({ faults: [fault({ occurredAt: "2026-12-02T10:00:00Z" })] }).fetchImpl })
    resetVisionLinkTokenCache()

    const { fetchImpl, calls } = api({ faults: [fault({ occurredAt: "2026-12-03T09:00:00Z", fmi: 7 })] })
    const result = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })

    expect(calls.faults).toHaveLength(1)
    expect(calls.faults[0]!.searchParams.get("startTime")).toBe(`${addDaysToPlainDate(TODAY, -2)}T00:00:00Z`)
    expect(calls.faults[0]!.searchParams.get("endTime")).toBe("2026-12-03T15:00:00Z") // a segundos: Cat rechaza milisegundos
    expect(result).toMatchObject({ faultsInserted: 1, faultsFrom: `${addDaysToPlainDate(TODAY, -2)}T00:00:00Z`, faultsTo: NOW.toISOString() })
    expect(await faultRows()).toHaveLength(2)
  })

  describe("huecos de fallas (M1)", () => {
    const seed = (key: string, firstSeenAt: string) => inMemoryDb.insert(schema.visionlinkFaults).values({
      id: `seed-${key}`, faultKey: `seed-${key}`, serialNumber: "M5K05234", make: "CAT",
      occurredAt: firstSeenAt, firstSeenAt, description: "Low Intake Manifold Pressure",
    })

    it("tras un corte de 10 días pide desde el día del último hallazgo menos 2 y se recupera solo", async () => {
      // Lo último que se vio fue el 23-11 a las 08:00 UTC: el cron estuvo caído 10 días.
      await seed("a", "2026-11-23T08:00:00Z")
      const missed = fault({ occurredAt: "2026-11-27T10:00:00Z", fmi: 9 })
      const { fetchImpl, calls } = api({ faults: [missed] })
      const result = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })

      expect(calls.faults).toHaveLength(1)
      expect(calls.faults[0]!.searchParams.get("startTime")).toBe("2026-11-21T00:00:00Z")
      expect(result).toMatchObject({ faultsInserted: 1, faultsFrom: "2026-11-21T00:00:00Z", failedWindows: [] })
      // La falla del hueco quedó guardada: con los 2 días de siempre jamás se habría pedido.
      expect((await faultRows()).map((row) => row.fmi)).toContain(9)
    })

    it("el día del último hallazgo se mide en UTC, no en la hora de Chile", async () => {
      // 23:30 UTC del 23-11 (20:30 en Chile): el día UTC es el 23.
      await seed("a", "2026-11-23T23:30:00Z")
      const { fetchImpl, calls } = api()
      await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })
      expect(calls.faults[0]!.searchParams.get("startTime")).toBe("2026-11-21T00:00:00Z")
    })

    it("con un hallazgo de hoy no pide más que los últimos 2 días", async () => {
      await seed("a", "2026-12-03T14:00:00Z")
      const { fetchImpl, calls } = api()
      await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })
      expect(calls.faults).toHaveLength(1)
      expect(calls.faults[0]!.searchParams.get("startTime")).toBe(`${addDaysToPlainDate(TODAY, -2)}T00:00:00Z`)
    })

    it("un corte más largo que el tope histórico no pide antes de hoy menos 729 días", async () => {
      await seed("a", "2023-01-01T00:00:00Z")
      const { fetchImpl, calls } = api()
      const result = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })
      const starts = calls.faults.map((url) => Date.parse(url.searchParams.get("startTime")!))
      expect(Math.min(...starts)).toBe(Date.parse(`${addDaysToPlainDate(TODAY, -729)}T00:00:00Z`))
      expect(result.faultsFrom).toBe(`${addDaysToPlainDate(TODAY, -729)}T00:00:00Z`)
    })

    it("un 400 en una corrida con hueco sí queda como ventana fallida, sin excusa de retención", async () => {
      // Último hallazgo hace ≈ 124 días: la corrida se parte en dos ventanas y la más nueva (la primera que se pide) se rechaza.
      await seed("a", "2026-08-01T00:00:00Z")
      const { fetchImpl } = api({ faultsStatus: (_url, calls) => (calls.length === 1 ? 400 : undefined) })
      const result = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })
      expect(result.failedWindows).toHaveLength(1)
      expect(result.failedWindows[0]).toMatchObject({ code: "VISIONLINK_HTTP_ERROR", status: 400, beyondRetention: false })
    })

    it("un 5xx en la ventana más antigua de la carga histórica tampoco es de retención", async () => {
      const oldest = `${addDaysToPlainDate(TODAY, -729)}T00:00:00Z`
      const { fetchImpl } = api({ faultsStatus: (url) => (url.searchParams.get("startTime") === oldest ? 502 : undefined) })
      const result = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })
      expect(result.failedWindows).toHaveLength(1)
      expect(result.failedWindows[0]).toMatchObject({ code: "VISIONLINK_HTTP_ERROR", status: 502, beyondRetention: false })
    })

    it("un 400 en una ventana de la carga histórica que no es la más antigua no es de retención", async () => {
      // La segunda que se pide es la segunda más nueva: ni la más antigua ni la última.
      const { fetchImpl } = api({ faultsStatus: (_url, calls) => (calls.length === 2 ? 400 : undefined) })
      const result = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })
      expect(result.failedWindows).toHaveLength(1)
      expect(result.failedWindows[0]).toMatchObject({ status: 400, beyondRetention: false })
    })
  })

  it("respeta un rango explícito", async () => {
    const { fetchImpl, calls } = api()
    await syncVisionLinkHealth(credentials, { from: "2026-11-01", to: "2026-11-10", now: () => NOW, fetchImpl })
    expect(calls.faults).toHaveLength(1)
    expect(calls.faults[0]!.searchParams.get("startTime")).toBe("2026-11-01T00:00:00Z")
    expect(calls.faults[0]!.searchParams.get("endTime")).toBe("2026-11-11T00:00:00Z")
  })

  it("guarda las fallas de una serie sin importar si hay vehículo, con la serie normalizada", async () => {
    const odd = fault({ occurredAt: "2026-12-03T10:00:00Z", serial: " m5k05234 " })
    await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl: api({ faults: [odd] }).fetchImpl })
    expect((await faultRows()).map((row) => row.serialNumber)).toEqual(["M5K05234"])
  })

  it("summary reescribe la fila del equipo por serie", async () => {
    const other = summary({ equipmentHeader: { make: "CAT", serialNumber: "DKJ30153", equipmentId: "GR-10 CH" } })
    const first = await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl: api({ summaries: [summary(), other] }).fetchImpl })
    expect(first.summaries).toBe(2)
    expect(await statusRow("M5K05234")).toMatchObject({ hourMeter: 100, address: "Tucapel", deviceStatus: "Reporting", equipmentName: "CR52 CH" })

    // Segunda foto: el horómetro avanzó y el equipo ya no informa ubicación ni dirección.
    const later = summary({ hourMeter: { value: 150, lastReportedTime: "2026-12-03T14:30:00.000Z" }, lastKnownLocation: {}, deviceStatus: "Not Reporting" })
    const second = await syncVisionLinkHealth(credentials, {
      now: () => new Date("2026-12-03T16:00:00Z"), fetchImpl: api({ summaries: [later] }).fetchImpl,
    })
    expect(second.summaries).toBe(1)
    const row = await statusRow("M5K05234")
    expect(row).toMatchObject({ hourMeter: 150, deviceStatus: "Not Reporting", address: null, latitude: null, locationAt: null })
    expect(new Date(row!.fetchedAt).toISOString()).toBe("2026-12-03T16:00:00.000Z")
    // La otra serie no se tocó.
    expect(await statusRow("DKJ30153")).toMatchObject({ equipmentName: "GR-10 CH", hourMeter: 100 })
    expect(await inMemoryDb.select().from(schema.visionlinkAssetStatus)).toHaveLength(2)
  })

  it("un campo ausente se guarda null, nunca 0", async () => {
    const bare = { equipmentHeader: { serialNumber: "W8K01206" }, deviceStatus: "Not Reporting", hourMeter: null, lastKnownLocation: {} }
    await syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl: api({ summaries: [bare] }).fetchImpl })
    expect(await statusRow("W8K01206")).toMatchObject({
      hourMeter: null, hourMeterAt: null, odometerKm: null, fuelLevelPct: null, lifetimeFuelLiters: null, batteryVolts: null, address: null,
    })
  })

  it("si Summary falla, las fallas igual se guardan y la corrida lanza", async () => {
    const { fetchImpl } = api({ summaries: 500, faults: [fault({ occurredAt: "2026-12-03T10:00:00Z" })] })
    await expect(syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })).rejects.toMatchObject({ code: "VISIONLINK_HTTP_ERROR" })
    expect(await faultRows()).toHaveLength(1)
  })

  it("si Faults falla del todo, Summary igual se guarda y la corrida lanza", async () => {
    const { fetchImpl } = api({ summaries: [summary()], faultsStatus: () => 400 })
    await expect(syncVisionLinkHealth(credentials, { now: () => NOW, fetchImpl })).rejects.toMatchObject({ code: "VISIONLINK_HTTP_ERROR" })
    expect(await statusRow("M5K05234")).toMatchObject({ hourMeter: 100 })
  })
})
