import "fake-indexeddb/auto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getAccount, saveAccount } from "../accounts"
import { postVoidOwnNote } from "../api"
import { loadStoredCatalog } from "../catalog-sync"
import { STORE, idbPut } from "../db"
import { VOID_NOTE_OFFLINE_MESSAGE, voidOwnNote } from "../note-void"
import { isOnline, reportReachable } from "../signal"
import { account, freshDb, json, storedCatalog } from "./fixtures"

/*
 * Anular el propio pedido de repuestos (MEC-COR-4): una acción inmediata contra el servidor, no una operación de la cola. Lo que se prueba
 * es que habla con la ruta correcta con la credencial de quien pide, que cada respuesta se traduce a lo que el mecánico lee, y que sin
 * señal NO deja nada pendiente (anular depende del estado de la nota en el momento).
 */

const asFetch = (fn: unknown) => fn as typeof fetch
const INPUT = { noteId: "np-1", reason: "La pedí dos veces por error" }
const request = (fetchImpl: ReturnType<typeof vi.fn>, index = 0) => ({ url: String(fetchImpl.mock.calls[index]?.[0]), init: fetchImpl.mock.calls[index]?.[1] as RequestInit })

beforeEach(async () => {
  await freshDb()
  await saveAccount(account("u-1"))
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true })
})
afterEach(() => { vi.restoreAllMocks() })

describe("voidOwnNote", () => {
  it("manda el motivo a la ruta de anular con la credencial de la cuenta, y con el 200 baja el catálogo ya", async () => {
    await idbPut(STORE.catalogs, storedCatalog("u-1"))
    const server = vi.fn(async (url: RequestInfo | URL) => String(url).includes("/notas-pedido/anular")
      ? json(200, { ok: true, message: "Anulaste el pedido NP-2026-0003.", receivedAt: "2026-12-14T15:00:00.000Z" })
      : json(200, { ...storedCatalog("u-1").catalog, version: "v2" }, { etag: '"v2"' }))
    expect(await voidOwnNote("u-1", INPUT, asFetch(server))).toEqual({ ok: true })

    const first = request(server)
    expect(first.url).toBe("/api/mantencion/sync/notas-pedido/anular")
    expect(first.init.method).toBe("POST")
    expect((first.init.headers as Record<string, string>).Authorization).toBe("Bearer token-u-1")
    expect(JSON.parse(String(first.init.body))).toEqual(INPUT)
    // «Mis notas» la pasa a «Anulada» con el catálogo nuevo: se pide sin esperar el ciclo de 10 minutos.
    await vi.waitFor(async () => expect((await loadStoredCatalog("u-1"))?.etag).toBe('"v2"'))
  })

  it("un rechazo del servidor (ya no está «Enviada», no es suya, motivo corto) se dice tal cual y no reintenta nada", async () => {
    const message = "El pedido NP-2026-0003 ya está «Aceptada»: sólo se anula mientras está «Enviada». Pide la corrección a tu jefatura."
    const server = vi.fn(async () => json(409, { ok: false, code: "rejected", message }))
    expect(await voidOwnNote("u-1", INPUT, asFetch(server))).toEqual({ ok: false, message })
    expect(server).toHaveBeenCalledTimes(1)
    const short = vi.fn(async () => json(422, { ok: false, code: "invalid", field: "reason", message: "Cuenta por qué lo anulas (al menos 10 letras)." }))
    expect(await voidOwnNote("u-1", { ...INPUT, reason: "error" }, asFetch(short))).toEqual({ ok: false, message: "Cuenta por qué lo anulas (al menos 10 letras)." })
  })

  it("sin señal no hace nada ni guarda nada pendiente: lo dice, antes de llamar a la red", async () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true })
    reportReachable(false)
    expect(isOnline()).toBe(false)
    const server = vi.fn(async () => json(200, { ok: true, message: "x", receivedAt: "2026-12-14T15:00:00.000Z" }))
    expect(await voidOwnNote("u-1", INPUT, asFetch(server))).toEqual({ ok: false, message: VOID_NOTE_OFFLINE_MESSAGE })
    expect(server).not.toHaveBeenCalled()
  })

  it("una caída de la red en el camino se dice igual que sin señal; una falla de la plataforma, como tal", async () => {
    const down = vi.fn(async () => { throw new TypeError("Failed to fetch") })
    expect(await voidOwnNote("u-1", INPUT, asFetch(down))).toEqual({ ok: false, message: VOID_NOTE_OFFLINE_MESSAGE })
    reportReachable(true)
    const broken = vi.fn(async () => json(503, { message: "boom" }))
    expect(await voidOwnNote("u-1", INPUT, asFetch(broken))).toEqual({ ok: false, message: "La plataforma no respondió. Intenta de nuevo en un momento." })
  })

  it("con la sesión vencida pide entrar de nuevo (y marca la cuenta), con la cuenta que no existe también", async () => {
    const expired = vi.fn(async () => json(401, { ok: false, code: "session_expired", message: "Tu sesión venció." }))
    expect(await voidOwnNote("u-1", INPUT, asFetch(expired))).toEqual({ ok: false, message: "Tu sesión venció. Entra de nuevo para anular el pedido." })
    expect((await getAccount("u-1"))?.status).toBe("needs_login")
    const server = vi.fn()
    expect(await voidOwnNote("u-9", INPUT, asFetch(server))).toEqual({ ok: false, message: "Tu sesión venció. Entra de nuevo para anular el pedido." })
    expect(server).not.toHaveBeenCalled()
  })

  it("`postVoidOwnNote` es una petición simple a la ruta de anular: un 200 sin `ok: true` no se da por anulado", async () => {
    const proxy = vi.fn(async () => json(200, { page: "mantenimiento" }))
    expect(await postVoidOwnNote("t", INPUT, asFetch(proxy))).toMatchObject({ kind: "retry" })
    expect(await postVoidOwnNote("t", INPUT, asFetch(vi.fn(async () => json(200, { ok: true, message: "ok", receivedAt: "2026-12-14T15:00:00.000Z" }))))).toMatchObject({ kind: "ok", receivedAt: "2026-12-14T15:00:00.000Z" })
  })
})
