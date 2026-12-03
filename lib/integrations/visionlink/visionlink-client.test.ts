import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  fetchVisionLinkAssetSummaries,
  fetchVisionLinkFaults,
  fetchVisionLinkSegments,
  fetchVisionLinkUtilization,
  resetVisionLinkTokenCache,
  verifyVisionLinkCredentials,
  VisionLinkClientError,
} from "./visionlink-client"

const credentials = { clientId: "client-id", clientSecret: "client-secret" }
const range = { startDate: "2026-10-16", endDate: "2026-10-29" }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

function token() {
  return json({ access_token: "token-1", expires_in: 3599 })
}

const day = (assetLocalDate: string, runtimeHours: number) => ({ assetLocalDate, runtimeHours, idleHours: 1 })

describe("fetchVisionLinkUtilization", () => {
  beforeEach(() => resetVisionLinkTokenCache())

  it("pide el token con el scope por defecto y recorre el cursor", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({
        utilizations: [{ equipmentHeader: { make: "CAT", serialNumber: "DKJ30153" }, dailyUtilizations: [day("2026-10-23", 10)] }],
        responseMetadata: { nextCursor: "abc" },
      }))
      .mockResolvedValueOnce(json({
        utilizations: [{ equipmentHeader: { make: "CAT", serialNumber: "DKJ30153" }, dailyUtilizations: [day("2026-10-24", 7)] }],
        responseMetadata: { nextCursor: null },
      }))

    const result = await fetchVisionLinkUtilization(credentials, range, { fetchImpl })

    const tokenBody = fetchImpl.mock.calls[0]![1]!.body as URLSearchParams
    expect(tokenBody.get("scope")).toBe("client-id/.default")
    expect(tokenBody.get("grant_type")).toBe("client_credentials")
    const firstPage = new URL(String(fetchImpl.mock.calls[1]![0]))
    expect(firstPage.searchParams.get("startDate")).toBe("2026-10-16")
    expect(firstPage.searchParams.get("endDate")).toBe("2026-10-29")
    expect(new URL(String(fetchImpl.mock.calls[2]![0])).searchParams.get("cursor")).toBe("abc")
    expect(result).toHaveLength(1)
    expect(result[0]!.dailyUtilizations!.map((d) => d.assetLocalDate)).toEqual(["2026-10-23", "2026-10-24"])
  })

  it("deduplica un día repetido entre páginas quedándose con el último", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({
        utilizations: [{ equipmentHeader: { make: "CAT", serialNumber: "DKJ30153" }, dailyUtilizations: [day("2026-10-23", 9)] }],
        responseMetadata: { nextCursor: "abc" },
      }))
      .mockResolvedValueOnce(json({
        utilizations: [{ equipmentHeader: { make: "CAT", serialNumber: "dkj30153" }, dailyUtilizations: [day("2026-10-23", 10)] }],
        responseMetadata: {},
      }))

    const result = await fetchVisionLinkUtilization(credentials, range, { fetchImpl })
    expect(result).toHaveLength(1)
    expect(result[0]!.dailyUtilizations).toEqual([day("2026-10-23", 10)])
  })

  it("reutiliza el token mientras no esté por vencer", async () => {
    const empty = () => json({ utilizations: [], responseMetadata: { nextCursor: null } })
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockImplementation(async () => empty())
    let clock = 0
    await fetchVisionLinkUtilization(credentials, range, { fetchImpl, now: () => clock })
    clock = 50 * 60_000
    await fetchVisionLinkUtilization(credentials, range, { fetchImpl, now: () => clock })
    expect(fetchImpl).toHaveBeenCalledTimes(3)

    clock = 56 * 60_000
    fetchImpl.mockResolvedValueOnce(token())
    await fetchVisionLinkUtilization(credentials, range, { fetchImpl, now: () => clock })
    expect(String(fetchImpl.mock.calls[3]![0])).toContain("login.microsoftonline.com")
  })

  it("no expone el cuerpo del error de autenticación", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ error: "invalid_client", error_description: "client-id trace" }, 401))
    const error = await fetchVisionLinkUtilization(credentials, range, { fetchImpl }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(VisionLinkClientError)
    expect((error as VisionLinkClientError).code).toBe("VISIONLINK_AUTH_FAILED")
    expect((error as Error).message).not.toContain("client-id")
  })

  it("distingue cuota excedida y respuesta inesperada", async () => {
    const limited = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ code: "429.002" }, 429))
    await expect(fetchVisionLinkUtilization(credentials, range, { fetchImpl: limited })).rejects.toMatchObject({ code: "VISIONLINK_RATE_LIMITED" })

    resetVisionLinkTokenCache()
    const odd = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ items: [] }))
    await expect(fetchVisionLinkUtilization(credentials, range, { fetchImpl: odd })).rejects.toMatchObject({ code: "VISIONLINK_BAD_RESPONSE" })
  })
})

describe("verifyVisionLinkCredentials", () => {
  beforeEach(() => resetVisionLinkTokenCache())

  it("pide sólo el token: no consulta ningún endpoint de datos", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(token())
    await verifyVisionLinkCredentials({ ...credentials, scope: "api://x/.default" }, { fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(String(url)).toContain("login.microsoftonline.com")
    expect((init!.body as URLSearchParams).get("scope")).toBe("api://x/.default")
  })

  it("no lee ni escribe la caché: un secreto rotado no se da por bueno con un token viejo", async () => {
    const first = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ utilizations: [], responseMetadata: {} }))
    await fetchVisionLinkUtilization(credentials, range, { fetchImpl: first })

    // Con un token vigente en caché, probar igual va al proveedor y se entera del rechazo.
    const rejected = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ error: "invalid_client", trace_id: "t" }, 401))
    await expect(verifyVisionLinkCredentials(credentials, { fetchImpl: rejected })).rejects.toMatchObject({ code: "VISIONLINK_AUTH_FAILED" })
    expect(rejected).toHaveBeenCalledTimes(1)

    // …y probar con éxito no deja un token que el cron reutilice sin pedirlo.
    resetVisionLinkTokenCache()
    await verifyVisionLinkCredentials(credentials, { fetchImpl: vi.fn<typeof fetch>().mockResolvedValueOnce(token()) })
    const afterProbe = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ utilizations: [], responseMetadata: {} }))
    await fetchVisionLinkUtilization(credentials, range, { fetchImpl: afterProbe })
    expect(afterProbe).toHaveBeenCalledTimes(2)
  })

  it("el error trae sólo un código: ni el cuerpo del proveedor ni las credenciales", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ error_description: "AADSTS7000215 client-secret client-id" }, 401))
    let error: unknown
    try {
      await verifyVisionLinkCredentials(credentials, { fetchImpl })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(VisionLinkClientError)
    const { message } = error as VisionLinkClientError
    expect(message).toBe("VISIONLINK_AUTH_FAILED (HTTP 401)")
    expect(message).not.toContain("client-secret")
  })
})

const seg = (startStateUtc: string, segmentType: string, durationSeconds = 600) => ({
  startStateUtc, endStateUtc: startStateUtc.replace(/:\d\d$/, ":59"), durationSeconds, segmentType,
})

describe("fetchVisionLinkSegments", () => {
  beforeEach(() => resetVisionLinkTokenCache())
  const query = { serialNumber: "DKJ30153", startDate: "2026-11-18", endDate: "2026-11-18" }
  const NEXT = "https://services.cat.com/catDigital/assetOperationHistory/v2/assetOperations/segments?id=xyz&startDate=2026-11-18&endDate=2026-11-18"

  it("arma makeSerialNumbers con CAT por defecto y sigue nextSegmentUrl y el cursor", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({
        assetOperations: [{ equipmentHeader: { serialNumber: "DKJ30153" }, assetOperationDateInfo: [seg("2026-11-18T08:00:00", "idle")], nextSegmentUrl: NEXT }],
        responseMetadata: {},
      }))
      .mockResolvedValueOnce(json({ assetOperationDateInfo: [seg("2026-11-18T09:00:00", "working")], responseMetadata: { nextCursor: "abc" } }))
      .mockResolvedValueOnce(json({ assetOperationDateInfo: [seg("2026-11-18T10:00:00", "running")], responseMetadata: {} }))

    const result = await fetchVisionLinkSegments(credentials, query, { fetchImpl })

    const first = new URL(String(fetchImpl.mock.calls[1]![0]))
    expect(first.pathname).toBe("/catDigital/assetOperationHistory/v2/assetOperations")
    expect(first.searchParams.get("makeSerialNumbers")).toBe("CAT|DKJ30153")
    expect(first.searchParams.get("startDate")).toBe("2026-11-18")
    expect(first.searchParams.get("endDate")).toBe("2026-11-18")
    expect(String(fetchImpl.mock.calls[2]![0])).toBe(NEXT)
    const third = new URL(String(fetchImpl.mock.calls[3]![0]))
    expect(third.searchParams.get("cursor")).toBe("abc")
    expect(third.searchParams.get("id")).toBe("xyz")
    expect(result.map((s) => s.segmentType)).toEqual(["idle", "working", "running"])
    expect(result[0]).toEqual({ startStateUtc: "2026-11-18T08:00:00", endStateUtc: "2026-11-18T08:00:59", durationSeconds: 600, segmentType: "idle" })
  })

  it("usa la marca indicada", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ assetOperations: [] }))
    await fetchVisionLinkSegments(credentials, { ...query, make: "KOM" }, { fetchImpl })
    expect(new URL(String(fetchImpl.mock.calls[1]![0])).searchParams.get("makeSerialNumbers")).toBe("KOM|DKJ30153")
  })

  it("deduplica un tramo repetido entre páginas", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({
        assetOperations: [{ assetOperationDateInfo: [seg("2026-11-18T08:00:00", "idle")], nextSegmentUrl: NEXT }],
        responseMetadata: {},
      }))
      .mockResolvedValueOnce(json({
        assetOperationDateInfo: [seg("2026-11-18T08:00:00", "idle"), seg("2026-11-18T08:00:00", "working")],
        responseMetadata: {},
      }))
    const result = await fetchVisionLinkSegments(credentials, query, { fetchImpl })
    expect(result.map((s) => s.segmentType)).toEqual(["idle", "working"])
  })

  it("un equipo sin tramos devuelve []", async () => {
    const withEmptyList = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ assetOperations: [], responseMetadata: {} }))
    expect(await fetchVisionLinkSegments(credentials, query, { fetchImpl: withEmptyList })).toEqual([])
    resetVisionLinkTokenCache()
    const withoutSegments = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ assetOperations: [{ equipmentHeader: {} }] }))
    expect(await fetchVisionLinkSegments(credentials, query, { fetchImpl: withoutSegments })).toEqual([])
  })

  it("un 429 lanza VISIONLINK_RATE_LIMITED", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({}, 429))
    const error = await fetchVisionLinkSegments(credentials, query, { fetchImpl }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(VisionLinkClientError)
    expect((error as VisionLinkClientError).code).toBe("VISIONLINK_RATE_LIMITED")
  })

  it("no sigue una nextSegmentUrl hacia otro servidor (el token no sale de Cat)", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ assetOperations: [{ assetOperationDateInfo: [], nextSegmentUrl: "https://evil.example.com/x" }] }))
    const error = await fetchVisionLinkSegments(credentials, query, { fetchImpl }).catch((caught: unknown) => caught)
    expect((error as VisionLinkClientError).code).toBe("VISIONLINK_BAD_RESPONSE")
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it("si la paginación no termina en el tope, lanza TRUNCATED en vez de devolver datos incompletos", async () => {
    let page = 0
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockImplementation(async () => {
      page += 1
      return json({ assetOperationDateInfo: [], responseMetadata: { nextCursor: `c${page}` } })
    })
    const error = await fetchVisionLinkSegments(credentials, query, { fetchImpl }).catch((caught: unknown) => caught)
    expect((error as VisionLinkClientError).code).toBe("VISIONLINK_TRUNCATED")
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(50 + 1)
  })

  it("si una URL se repite (nextSegmentUrl en cada página), lanza TRUNCATED", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockImplementation(async () =>
      json({ assetOperations: [{ assetOperationDateInfo: [], nextSegmentUrl: NEXT }] }))
    const error = await fetchVisionLinkSegments(credentials, query, { fetchImpl }).catch((caught: unknown) => caught)
    expect((error as VisionLinkClientError).code).toBe("VISIONLINK_TRUNCATED")
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it("una respuesta sin forma de tramos es BAD_RESPONSE", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ foo: 1 }))
    const error = await fetchVisionLinkSegments(credentials, query, { fetchImpl }).catch((caught: unknown) => caught)
    expect((error as VisionLinkClientError).code).toBe("VISIONLINK_BAD_RESPONSE")
  })
})

describe("fetchVisionLinkAssetSummaries", () => {
  beforeEach(() => resetVisionLinkTokenCache())

  it("sigue nextCursor y junta las dos páginas", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({
        assetSummaries: [{ equipmentHeader: { make: "CAT", serialNumber: "M5K05234" }, deviceStatus: "Reporting" }],
        responseMetadata: { nextCursor: "abc" },
      }))
      .mockResolvedValueOnce(json({
        assetSummaries: [{ equipmentHeader: { make: "CAT", serialNumber: "W8K01206" }, deviceStatus: "Not Reporting" }],
        responseMetadata: { nextCursor: null },
      }))

    const result = await fetchVisionLinkAssetSummaries(credentials, { fetchImpl })

    const first = new URL(String(fetchImpl.mock.calls[1]![0]))
    expect(first.pathname).toBe("/catDigital/assetSummary/v1/assets")
    expect(first.searchParams.get("cursor")).toBeNull()
    expect((fetchImpl.mock.calls[1]![1]!.headers as Record<string, string>).Authorization).toBe("Bearer token-1")
    expect(new URL(String(fetchImpl.mock.calls[2]![0])).searchParams.get("cursor")).toBe("abc")
    expect(result).toHaveLength(2)
    expect(result.map((s) => s.equipmentHeader?.serialNumber)).toEqual(["M5K05234", "W8K01206"])
    expect(result[1]!.deviceStatus).toBe("Not Reporting")
  })

  it("rechaza un cuerpo sin assetSummaries", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ items: [] }))
    const error = await fetchVisionLinkAssetSummaries(credentials, { fetchImpl }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(VisionLinkClientError)
    expect((error as VisionLinkClientError).code).toBe("VISIONLINK_BAD_RESPONSE")
  })
})

describe("fetchVisionLinkFaults", () => {
  beforeEach(() => resetVisionLinkTokenCache())
  const faultRange = { startTime: "2026-09-04T00:00:00.000Z", endTime: "2026-12-03T12:00:00.000Z" }

  it("manda startTime y endTime y no manda language", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({
        faults: [{ equipmentHeader: { serialNumber: "M5K05234" }, faultBlock: { severity: "High", fmi: 2 } }],
        responseMetadata: {},
      }))

    const result = await fetchVisionLinkFaults(credentials, faultRange, { fetchImpl })

    const url = new URL(String(fetchImpl.mock.calls[1]![0]))
    expect(url.pathname).toBe("/catDigital/faultsHistory/v1/faults")
    // Cat rechaza con 400 («Invalid endTime value») una hora con milisegundos: se envía a segundos.
    expect(url.searchParams.get("startTime")).toBe("2026-09-04T00:00:00Z")
    expect(url.searchParams.get("endTime")).toBe("2026-12-03T12:00:00Z")
    // «language=es» responde 400: las descripciones llegan en inglés.
    expect(url.searchParams.get("language")).toBeNull()
    expect(result).toHaveLength(1)
    expect(result[0]!.faultBlock?.fmi).toBe(2)
  })

  it("un 401 limpia el token y lanza VISIONLINK_AUTH_FAILED", async () => {
    const rejected = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ code: "401" }, 401))
    const error = await fetchVisionLinkFaults(credentials, faultRange, { fetchImpl: rejected }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(VisionLinkClientError)
    expect((error as VisionLinkClientError).code).toBe("VISIONLINK_AUTH_FAILED")
    expect((error as Error).message).toBe("VISIONLINK_AUTH_FAILED (HTTP 401)")

    // El token en caché se descartó: la siguiente llamada vuelve a pedirlo.
    const next = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ faults: [], responseMetadata: {} }))
    await fetchVisionLinkFaults(credentials, faultRange, { fetchImpl: next })
    expect(next).toHaveBeenCalledTimes(2)
    expect(String(next.mock.calls[0]![0])).toContain("login.microsoftonline.com")
  })

  it("un cursor que no termina lanza VISIONLINK_TRUNCATED", async () => {
    let page = 0
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(token()).mockImplementation(async () => {
      page += 1
      return json({ faults: [], responseMetadata: { nextCursor: `c${page}` } })
    })
    const error = await fetchVisionLinkFaults(credentials, faultRange, { fetchImpl }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(VisionLinkClientError)
    expect((error as VisionLinkClientError).code).toBe("VISIONLINK_TRUNCATED")
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(50 + 1)
  })
})
