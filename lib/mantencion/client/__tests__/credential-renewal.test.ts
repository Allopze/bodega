// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { RENEW_BEFORE_MS, getAccount, saveAccount } from "../accounts"
import { refreshCatalog } from "../catalog-sync"
import { renewCredentialIfDue } from "../credential-renewal"
import { account, catalog, freshDb, json } from "./fixtures"

const DAY = 24 * 3600_000
const NEW_EXPIRY = new Date(Date.now() + 30 * DAY).toISOString()
const soon = (days: number) => new Date(Date.now() + days * DAY).toISOString()
const asFetch = (fn: ReturnType<typeof vi.fn>) => fn as unknown as typeof fetch
const PIN = { hash: "hash-del-pin", salt: "sal", iterations: 1 }

beforeEach(async () => { await freshDb() })

describe("renovación deslizante de la credencial del teléfono (M11)", () => {
  it("con menos de 7 días de vida pide la renovación con su Bearer y guarda la fecha nueva, con el mismo token y el mismo PIN", async () => {
    await saveAccount(account("u-1", { token: "token-de-ana", expiresAt: soon(3), pin: PIN }))
    const fetchImpl = vi.fn(async () => json(200, { ok: true, expiresAt: NEW_EXPIRY, renewed: true }))
    expect(await renewCredentialIfDue("u-1", { fetchImpl: asFetch(fetchImpl) })).toBe("renewed")
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("/api/mantencion/sync/renovar")
    expect(init.method).toBe("POST")
    expect(init.headers).toMatchObject({ Authorization: "Bearer token-de-ana" })
    expect(init.credentials).toBe("omit")
    expect(await getAccount("u-1")).toMatchObject({ token: "token-de-ana", expiresAt: NEW_EXPIRY, pin: PIN, status: "ok" })
  })

  it("con 7 días o más de vida no pregunta nada", async () => {
    await saveAccount(account("u-1", { expiresAt: new Date(Date.now() + RENEW_BEFORE_MS + 60_000).toISOString() }))
    const fetchImpl = vi.fn(async () => json(200, { ok: true, expiresAt: NEW_EXPIRY, renewed: true }))
    expect(await renewCredentialIfDue("u-1", { fetchImpl: asFetch(fetchImpl) })).toBe("not_due")
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("una credencial ya vencida, de una cuenta que pide entrar de nuevo o que no existe, no se renueva", async () => {
    const fetchImpl = vi.fn(async () => json(200, { ok: true, expiresAt: NEW_EXPIRY, renewed: true }))
    expect(await renewCredentialIfDue("u-1", { fetchImpl: asFetch(fetchImpl) })).toBe("skipped")
    await saveAccount(account("u-1", { expiresAt: new Date(Date.now() - 60_000).toISOString() }))
    expect(await renewCredentialIfDue("u-1", { fetchImpl: asFetch(fetchImpl) })).toBe("skipped")
    await saveAccount(account("u-1", { expiresAt: soon(3), status: "needs_login" }))
    expect(await renewCredentialIfDue("u-1", { fetchImpl: asFetch(fetchImpl) })).toBe("skipped")
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("si el servidor dice que ya no vale (revocada, vencida) o falla, no toca la fecha guardada ni marca nada", async () => {
    const before = soon(3)
    await saveAccount(account("u-1", { expiresAt: before }))
    for (const response of [
      json(401, { ok: false, code: "device_revoked", message: "Jefatura desconectó este teléfono." }),
      json(401, { ok: false, code: "session_expired", message: "La sesión venció." }),
      json(503, { ok: false, code: "error", message: "Inactivo." }),
      json(200, { ok: true }),
    ]) {
      expect(await renewCredentialIfDue("u-1", { fetchImpl: asFetch(vi.fn(async () => response)) })).toBe("failed")
    }
    expect(await renewCredentialIfDue("u-1", { fetchImpl: asFetch(vi.fn(async () => { throw new TypeError("sin señal") })) })).toBe("failed")
    expect(await getAccount("u-1")).toMatchObject({ expiresAt: before, status: "ok" })
  })

  it("si entró de nuevo mientras tanto (otro token), no pisa la credencial nueva con la fecha de la anterior", async () => {
    await saveAccount(account("u-1", { token: "token-viejo", expiresAt: soon(3) }))
    const fetchImpl = vi.fn(async () => {
      await saveAccount(account("u-1", { token: "token-nuevo", expiresAt: NEW_EXPIRY }))
      return json(200, { ok: true, expiresAt: soon(30.5), renewed: true })
    })
    expect(await renewCredentialIfDue("u-1", { fetchImpl: asFetch(fetchImpl) })).toBe("skipped")
    expect(await getAccount("u-1")).toMatchObject({ token: "token-nuevo", expiresAt: NEW_EXPIRY })
  })

  it("dos pedidos seguidos comparten una sola petición", async () => {
    await saveAccount(account("u-1", { expiresAt: soon(3) }))
    const fetchImpl = vi.fn(async () => json(200, { ok: true, expiresAt: NEW_EXPIRY, renewed: true }))
    const outcomes = await Promise.all([renewCredentialIfDue("u-1", { fetchImpl: asFetch(fetchImpl) }), renewCredentialIfDue("u-1", { fetchImpl: asFetch(fetchImpl) })])
    expect(outcomes).toEqual(["renewed", "renewed"])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it("al refrescar el catálogo con señal, una credencial por vencer se renueva sola", async () => {
    await saveAccount(account("u-1", { expiresAt: soon(2) }))
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input)
      if (path.includes("/sync/renovar")) return json(200, { ok: true, expiresAt: NEW_EXPIRY, renewed: true })
      return json(200, catalog("u-1"), { etag: '"v1"' })
    })
    expect(await refreshCatalog("u-1", { fetchImpl: asFetch(fetchImpl), withOthers: false })).toBe("updated")
    await vi.waitFor(async () => expect((await getAccount("u-1"))?.expiresAt).toBe(NEW_EXPIRY))
    expect(fetchImpl.mock.calls.map((call) => String(call[0]))).toContain("/api/mantencion/sync/renovar")
  })

  it("al refrescar el catálogo con la credencial sana no se pide ninguna renovación", async () => {
    await saveAccount(account("u-1"))
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) => json(200, catalog("u-1"), { etag: '"v1"' }))
    await refreshCatalog("u-1", { fetchImpl: asFetch(fetchImpl), withOthers: false })
    expect(fetchImpl.mock.calls.map((call) => String(call[0]))).not.toContain("/api/mantencion/sync/renovar")
  })
})
