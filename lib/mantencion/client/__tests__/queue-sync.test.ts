import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { saveAccount } from "../accounts"
import { STORE, idbGetAll } from "../db"
import { saveDraft } from "../drafts"
import { newDraft } from "../flow-types"
import { getPhoto, putPhoto } from "../photo-store"
import {
  backoffMs, BACKOFF_CAP_MS, claimForSending, commitRecord, discardRejectedRecord, enqueueSimple, getQueueItem, listQueue, markRecordSent,
  markRetry, networkBackoffMs, newWorkshopItem, queueStats, resetInterruptedSending,
} from "../queue"
import { runSync } from "../sync-engine"
import type { QueueRecordItem } from "../types"
import { UUID, account, freshDb, json, photo, recordItem } from "./fixtures"

const R1 = UUID(1)
const PHOTOS: [string, string] = [UUID(11), UUID(12)]

async function seed(options: { accountOverrides?: Parameters<typeof account>[1]; id?: string } = {}): Promise<QueueRecordItem> {
  await saveAccount(account("u-1", options.accountOverrides))
  await putPhoto(photo(PHOTOS[0]))
  await putPhoto(photo(PHOTOS[1], "u-1", { kind: "sticker" }))
  const item = recordItem(options.id ?? R1, "u-1", PHOTOS)
  await commitRecord(item, { draftKey: "u-1:P" })
  return item
}

const ACCEPTED = { ok: true, id: R1, folio: "MP-BIO-0007", receivedAt: "2026-10-28T15:01:00.000Z", duplicate: false, warnings: [] }

/** Responde según método y ruta; lo no previsto es un fallo de red. */
function routes(handlers: { photo?: () => Response; record?: () => Response }) {
  return vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url)
    if (init?.method === "PUT" && path.includes("/sync/fotos/")) return handlers.photo?.() ?? new Response(null, { status: 200 })
    if (init?.method === "POST" && path.endsWith("/sync/registros")) return handlers.record?.() ?? json(200, ACCEPTED)
    throw new TypeError("sin red")
  })
}

const sync = (fetchImpl: ReturnType<typeof routes>, now?: number) => runSync({ fetchImpl: fetchImpl as unknown as typeof fetch, skipCatalogRefresh: true, now: now ? () => now : undefined })

describe("cola de envío", () => {
  beforeEach(freshDb)

  it("pending → sending → sent: sube las fotos, envía el registro y guarda el folio", async () => {
    await seed()
    const fetchImpl = routes({})
    const report = await sync(fetchImpl)
    expect(report.sent).toBe(1)
    const item = (await getQueueItem(R1)) as QueueRecordItem
    expect(item.status).toBe("sent")
    expect(item.folio).toBe("MP-BIO-0007")
    expect(item.attempts).toBe(1)
    const puts = fetchImpl.mock.calls.filter(([, init]) => init?.method === "PUT")
    expect(puts).toHaveLength(2)
    const post = fetchImpl.mock.calls.find(([, init]) => init?.method === "POST")
    expect((post?.[1]?.headers as Record<string, string>).Authorization).toBe("Bearer token-u-1")
  })

  it("claimForSending pasa a sending y cuenta el intento", async () => {
    await seed()
    const claimed = await claimForSending(R1)
    expect(claimed?.status).toBe("sending")
    expect(claimed?.attempts).toBe(1)
    expect(await claimForSending(R1)).toBeNull()
  })

  it("la foto local se borra SÓLO cuando el servidor confirmó el registro completo", async () => {
    await seed()
    // El registro falla por red tras subir las fotos: las fotos siguen en el teléfono.
    const failing = routes({ record: () => json(503, { message: "caído" }) })
    await sync(failing, Date.now())
    expect(await getPhoto(PHOTOS[0])).not.toBeNull()
    expect(await getPhoto(PHOTOS[1])).not.toBeNull()
    expect((await getQueueItem(R1))?.status).toBe("pending")

    // Confirmado: recién ahora se liberan.
    await sync(routes({}), Date.now() + BACKOFF_CAP_MS + 1_000)
    expect((await getQueueItem(R1))?.status).toBe("sent")
    expect(await getPhoto(PHOTOS[0])).toBeNull()
    expect(await getPhoto(PHOTOS[1])).toBeNull()
  })

  it("una foto ya subida no se vuelve a subir en el siguiente intento", async () => {
    await seed()
    await sync(routes({ record: () => json(500, { message: "x" }) }), Date.now())
    const second = routes({})
    await sync(second, Date.now() + BACKOFF_CAP_MS + 1_000)
    expect(second.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(0)
  })

  it("un rechazo 422 deja el registro «rejected» con su motivo y conserva datos y fotos", async () => {
    await seed()
    const fetchImpl = routes({ record: () => json(422, { ok: false, code: "invalid", message: "La lectura es menor que la anterior.", field: "reading" }) })
    const report = await sync(fetchImpl)
    expect(report.rejected).toBe(1)
    const item = (await getQueueItem(R1)) as QueueRecordItem
    expect(item.status).toBe("rejected")
    expect(item.rejection).toEqual({ message: "La lectura es menor que la anterior.", field: "reading" })
    expect(item.payload.reading).toBe(40_312)
    expect(await getPhoto(PHOTOS[0])).not.toBeNull()
    // Un rechazado no se reintenta solo.
    const again = routes({})
    expect((await sync(again, Date.now() + BACKOFF_CAP_MS + 1_000)).sent).toBe(0)
    expect(again).not.toHaveBeenCalled()
  })

  it("APPN-5: un 404 HTML al enviar (contenedor reemplazado) deja el registro pendiente con backoff, no «rejected»", async () => {
    await seed()
    const html404 = () => new Response("<html>Not Found</html>", { status: 404, headers: { "content-type": "text/html" } })
    const report = await sync(routes({ record: html404 }), Date.now())
    expect(report).toMatchObject({ rejected: 0, retried: 1, sent: 0 })
    const pending = (await getQueueItem(R1)) as QueueRecordItem
    expect(pending.status).toBe("pending")
    expect(pending.rejection ?? null).toBeNull()
    expect((await sync(routes({}), Date.now() + BACKOFF_CAP_MS + 1_000)).sent).toBe(1)
  })

  it("D3: una foto que llegó alterada (409 retry) deja el registro pendiente y se reenvía sola; no queda rechazado", async () => {
    await seed()
    const message = "La foto llegó alterada o incompleta (la huella no coincide). Se vuelve a enviar sola."
    const failing = routes({ photo: () => json(409, { ok: false, code: "retry", message }) })
    const report = await sync(failing, Date.now())
    expect(report).toMatchObject({ rejected: 0, retried: 1, sent: 0 })
    const pending = (await getQueueItem(R1)) as QueueRecordItem
    expect(pending.status).toBe("pending")
    expect(pending.lastError).toBe(message)
    expect(pending.rejection ?? null).toBeNull()
    expect(await getPhoto(PHOTOS[0])).not.toBeNull()
    // Esa foto no se dio por subida: el siguiente intento la vuelve a mandar y el registro sale.
    expect(failing.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false)
    expect((await sync(routes({}), Date.now() + BACKOFF_CAP_MS + 1_000)).sent).toBe(1)
    expect(((await getQueueItem(R1)) as QueueRecordItem).status).toBe("sent")
  })

  it("409 missing_photos: vuelve a subir las fotos y reintenta en la misma pasada", async () => {
    await seed()
    let posts = 0
    const fetchImpl = routes({
      record: () => (++posts === 1 ? json(409, { ok: false, code: "missing_photos", message: "Faltan fotos" }) : json(200, ACCEPTED)),
    })
    const report = await sync(fetchImpl)
    expect(report.sent).toBe(1)
    expect(posts).toBe(2)
    // 2 fotos la primera vez + 2 al re-subir.
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(4)
  })

  it("dos missing_photos seguidas dejan el registro rechazado, no reintentando para siempre", async () => {
    await seed()
    const fetchImpl = routes({ record: () => json(409, { ok: false, code: "missing_photos", message: "Faltan fotos" }) })
    const report = await sync(fetchImpl)
    expect(report.rejected).toBe(1)
    expect(report.retried).toBe(0)
    const item = (await getQueueItem(R1)) as QueueRecordItem
    expect(item.status).toBe("rejected")
    expect(item.rejection).toEqual({ message: "Faltan fotos", field: "photos" })
    // Ronda 0 reintenta una vez y la 1 rechaza: dos POST en la misma pasada.
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2)
  })

  it("descartar un rechazado lo borra con sus fotos y baja el contador, sin tocar las de un borrador vivo", async () => {
    await seed()
    await sync(routes({ record: () => json(422, { ok: false, code: "invalid", message: "El equipo está dado de baja.", field: "vehicleId" }) }))
    expect(queueStats(await listQueue()).rejected).toBe(1)
    // Un borrador sin terminar sigue usando la primera foto.
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), photos: { filtros: PHOTOS[0], sticker: null, correctiva: [] } })

    await discardRejectedRecord(R1)

    expect(await getQueueItem(R1)).toBeNull()
    expect(queueStats(await listQueue()).rejected).toBe(0)
    expect(await getPhoto(PHOTOS[0])).not.toBeNull()
    expect(await getPhoto(PHOTOS[1])).toBeNull()
  })

  it("401: la cuenta queda needs_login y sus elementos esperan; no se pierde nada", async () => {
    await seed()
    const report = await sync(routes({ record: () => json(401, { message: "vencida" }) }))
    expect(report.needsLogin).toEqual(["u-1"])
    const item = await getQueueItem(R1)
    expect(item?.status).toBe("needs_login")
    expect(await getPhoto(PHOTOS[0])).not.toBeNull()
    const accounts = await idbGetAll<{ userId: string; status: string }>(STORE.accounts)
    expect(accounts[0]?.status).toBe("needs_login")
    // Mientras no entre de nuevo, no se envía nada.
    const again = routes({})
    await sync(again)
    expect(again).not.toHaveBeenCalled()
  })

  it("credencial vencida: no se intenta enviar y queda needs_login", async () => {
    await seed({ accountOverrides: { expiresAt: new Date(Date.now() - 1000).toISOString() } })
    const fetchImpl = routes({})
    const report = await sync(fetchImpl)
    expect(report.needsLogin).toEqual(["u-1"])
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("red caída: vuelve a pending con backoff y no sigue con el resto", async () => {
    await seed()
    const now = Date.now()
    const report = await sync(vi.fn(async () => { throw new TypeError("sin red") }) as unknown as ReturnType<typeof routes>, now)
    expect(report.retried).toBe(1)
    const item = (await getQueueItem(R1)) as QueueRecordItem
    expect(item.status).toBe("pending")
    // La primera falla de red desde que hubo señal espera 5 s, y no cuenta como intento (APP4-3).
    expect(item.nextAttemptAt).toBe(now + networkBackoffMs(0))
    expect(item.attempts).toBe(0)
    expect(report.nextAttemptAt).toBe(item.nextAttemptAt)
  })

  it("no reintenta antes de la hora del backoff", async () => {
    await seed()
    const now = Date.now()
    await sync(routes({ record: () => json(503, {}) }), now)
    const early = routes({})
    await sync(early, now + 1_000)
    expect(early).not.toHaveBeenCalled()
    expect((await sync(routes({}), now + 6_000)).sent).toBe(1)
  })

  it("un solo sincronizador a la vez", async () => {
    await seed()
    const fetchImpl = routes({})
    const [a, b] = await Promise.all([sync(fetchImpl), sync(fetchImpl)])
    expect(a).toBe(b)
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1)
  })

  it("cada elemento se envía con la credencial de SU autor", async () => {
    await saveAccount(account("u-1"))
    await saveAccount(account("u-2"))
    for (const [id, author, base] of [[UUID(1), "u-1", 20], [UUID(2), "u-2", 30]] as const) {
      await putPhoto(photo(UUID(base), author))
      await putPhoto(photo(UUID(base + 1), author, { kind: "sticker" }))
      await commitRecord(recordItem(id, author, [UUID(base), UUID(base + 1)], `2026-10-28T15:0${base / 10}:00.000Z`), { draftKey: `${author}:P` })
    }
    const fetchImpl = routes({ record: () => json(200, { ...ACCEPTED, id: "x" }) })
    await sync(fetchImpl)
    const tokens = fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => (init?.headers as Record<string, string>).Authorization)
    expect(tokens).toEqual(["Bearer token-u-1", "Bearer token-u-2"])
  })

  it("una actualización de taller espera a que llegue su registro", async () => {
    const { newWorkshopItem, enqueueSimple } = await import("../queue")
    await seed()
    await enqueueSimple(newWorkshopItem({
      authorUserId: "u-1",
      payload: { id: UUID(50), recordId: R1, kind: "salio", exitDate: "2026-10-29", createdAt: "2026-10-29T10:00:00.000Z", deviceId: UUID(900) },
      summary: { vehicleId: "veh-1", equipmentCode: "KA-140", equipmentPlate: "SGCP-84" },
    }, "2026-10-29T10:00:00.000Z"))
    const calls: string[] = []
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method} ${String(url)}`)
      if (String(url).endsWith("/sync/registros")) return json(503, {})
      return new Response(null, { status: 200 })
    })
    await runSync({ fetchImpl: fetchImpl as unknown as typeof fetch, skipCatalogRefresh: true })
    expect(calls.some((call) => call.includes("/sync/taller"))).toBe(false)
  })

  it("un registro rechazado descarta su novedad de taller en vez de dejarla pendiente para siempre", async () => {
    await seed()
    await enqueueSimple(newWorkshopItem({
      authorUserId: "u-1",
      payload: { id: UUID(50), recordId: R1, kind: "sigue", note: "Esperando repuesto", createdAt: "2026-10-29T10:00:00.000Z", deviceId: UUID(900) },
      summary: { vehicleId: "veh-1", equipmentCode: "KA-140", equipmentPlate: "SGCP-84" },
    }, "2026-10-29T10:00:00.000Z"))
    const report = await sync(routes({ record: () => json(422, { ok: false, code: "invalid", message: "La lectura es menor que la anterior.", field: "reading" }) }))
    expect(report.rejected).toBe(1)

    const queue = await listQueue()
    expect(queue.filter((item) => item.type === "workshop")).toHaveLength(0)
    expect(queueStats(queue).pending).toBe(0)
    // El motivo del rechazo avisa que la novedad de taller no se enviará.
    const item = (await getQueueItem(R1)) as QueueRecordItem
    expect(item.rejection?.message).toContain("novedad de taller")
  })

  it("la novedad de taller de un registro ya enviado sí se envía", async () => {
    await seed()
    await sync(routes({}))
    expect((await getQueueItem(R1))?.status).toBe("sent")
    await enqueueSimple(newWorkshopItem({
      authorUserId: "u-1",
      payload: { id: UUID(51), recordId: R1, kind: "salio", exitDate: "2026-10-29", createdAt: "2026-10-29T10:00:00.000Z", deviceId: UUID(900) },
      summary: { vehicleId: "veh-1", equipmentCode: "KA-140", equipmentPlate: "SGCP-84" },
    }, "2026-10-29T10:00:00.000Z"))

    const calls: string[] = []
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method} ${String(url)}`)
      // El servidor confirma con su cuerpo (`ok: true`). Un 200 sin cuerpo ya no cuenta como envío (APP-6).
      return json(200, { ok: true, id: UUID(51), receivedAt: "2026-10-29T10:00:01.000Z", duplicate: false })
    })
    const report = await runSync({ fetchImpl: fetchImpl as unknown as typeof fetch, skipCatalogRefresh: true })
    expect(calls).toContain("POST /api/mantencion/sync/taller")
    expect(report.sent).toBe(1)
    expect((await getQueueItem(UUID(51)))?.status).toBe("sent")
  })
})

describe("backoff", () => {
  it("min(5 s × 2^n, 15 min)", () => {
    expect(backoffMs(0)).toBe(5_000)
    expect(backoffMs(1)).toBe(10_000)
    expect(backoffMs(3)).toBe(40_000)
    expect(backoffMs(7)).toBe(640_000)
    expect(backoffMs(8)).toBe(BACKOFF_CAP_MS)
    expect(backoffMs(50)).toBe(BACKOFF_CAP_MS)
  })
})

describe("estadísticas de la cola", () => {
  beforeEach(freshDb)

  it("cuenta pendientes, rechazados y la edad del más antiguo", async () => {
    await seed()
    await markRecordSent(R1, { id: R1, folio: "MP-BIO-0001", receivedAt: "x", duplicate: false, warnings: [] })
    const sent = await listQueue()
    expect(queueStats(sent).pending).toBe(0)
    const old = recordItem(UUID(3), "u-1", [UUID(31), UUID(32)], "2026-10-26T10:00:00.000Z")
    const stats = queueStats([old], "u-1", Date.parse("2026-10-28T10:00:00.000Z"))
    expect(stats.pending).toBe(1)
    expect(stats.oldestPendingMs).toBe(48 * 3600_000)
  })
})

describe("espacio del teléfono", () => {
  beforeEach(freshDb)

  it("sin espacio: guardar una foto lanza StorageFullError con un mensaje claro y no deja nada a medias", async () => {
    const { StorageFullError } = await import("../db")
    const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => { throw new DOMException("sin espacio", "QuotaExceededError") })
    await expect(putPhoto(photo(UUID(70)))).rejects.toBeInstanceOf(StorageFullError)
    await expect(putPhoto(photo(UUID(70)))).rejects.toThrow(/no tiene espacio/)
    spy.mockRestore()
    expect(await getPhoto(UUID(70))).toBeNull()
  })

  it("sin espacio al firmar: no entra a la cola y el borrador sigue", async () => {
    const { StorageFullError, idbPut } = await import("../db")
    await idbPut(STORE.drafts, { key: "u-1:P", userId: "u-1", kind: "P", updatedAt: "x", draft: { id: R1 } })
    const original = IDBObjectStore.prototype.put
    const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
      if (this.name === STORE.queue) throw new DOMException("sin espacio", "QuotaExceededError")
      return original.apply(this, args)
    })
    await expect(commitRecord(recordItem(R1, "u-1", PHOTOS), { draftKey: "u-1:P" })).rejects.toBeInstanceOf(StorageFullError)
    spy.mockRestore()
    expect(await getQueueItem(R1)).toBeNull()
    expect(await idbGetAll(STORE.drafts)).toHaveLength(1)
  })
})


describe("fallo inesperado al enviar", () => {
  beforeEach(freshDb)

  it("un error local no deja el registro «enviando» para siempre: vuelve a pendiente con espera y conserva las fotos", async () => {
    await seed()
    const now = Date.now()
    const fetchImpl = vi.fn(async () => { throw new Error("boom") })
    // Un error que NO es de red (p. ej. una excepción al armar el envío) sale del motor, no del servidor.
    const spy = vi.spyOn(FormData.prototype, "set").mockImplementation(() => { throw new Error("no se pudo armar el envío") })
    const report = await runSync({ fetchImpl: fetchImpl as unknown as typeof fetch, skipCatalogRefresh: true, now: () => now })
    spy.mockRestore()
    expect(report.retried).toBe(1)
    const item = (await getQueueItem(R1)) as QueueRecordItem
    expect(item.status).toBe("pending")
    expect(item.nextAttemptAt).toBe(now + backoffMs(0))
    expect(item.lastError).toMatch(/no se pudo armar/)
    expect(await getPhoto(PHOTOS[0])).not.toBeNull()
  })
})

describe("barrido de arranque (lo que quedó «enviando»)", () => {
  beforeEach(freshDb)

  it("dos barridos concurrentes van por el cerrojo `mant-sync` y dejan el ítem pendiente con los intentos a cero", async () => {
    await seed()
    await markRetry(R1, "se cortó la subida", 123)
    await claimForSending(R1)
    expect(await getQueueItem(R1)).toMatchObject({ status: "sending", attempts: 1, lastError: "se cortó la subida" })

    // Cerrojo falso: serializa como el del navegador y anota los nombres pedidos.
    const lockNames: string[] = []
    let tail: Promise<unknown> = Promise.resolve()
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request(name: string, callback: () => Promise<unknown>) {
          lockNames.push(name)
          const run = tail.then(callback)
          tail = run.then(() => undefined, () => undefined)
          return run
        },
      },
    })
    try {
      await Promise.all([resetInterruptedSending(), resetInterruptedSending()])
    } finally {
      delete (navigator as { locks?: unknown }).locks
    }

    expect(lockNames).toEqual(["mant-sync", "mant-sync"])
    expect(await getQueueItem(R1)).toMatchObject({ status: "pending", attempts: 0, nextAttemptAt: 0, lastError: null })
  })
})

/** UI-APP-34: la revocación es de la CUENTA que recibió el 401 `device_revoked`; las demás cuentas del teléfono no la heredan. */
describe("revocación por cuenta (UI-APP-34)", () => {
  beforeEach(freshDb)

  async function twoAccountsRecords() {
    await saveAccount(account("u-1"))
    await saveAccount(account("u-2"))
    for (const [id, author, base] of [[UUID(1), "u-1", 20], [UUID(2), "u-2", 30]] as const) {
      await putPhoto(photo(UUID(base), author))
      await putPhoto(photo(UUID(base + 1), author, { kind: "sticker" }))
      await commitRecord(recordItem(id, author, [UUID(base), UUID(base + 1)], `2026-10-28T15:0${base / 10}:00.000Z`), { draftKey: `${author}:P` })
    }
  }

  it("un 401 device_revoked marca revocada sólo la cuenta de ese envío; la otra sigue su camino", async () => {
    await twoAccountsRecords()
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (!String(url).endsWith("/sync/registros")) return new Response(null, { status: 200 })
      const auth = (init?.headers as Record<string, string>).Authorization
      return auth === "Bearer token-u-1" ? json(401, { code: "device_revoked", message: "Jefatura revocó el acceso." }) : json(200, { ...ACCEPTED, id: "x" })
    })
    const report = await runSync({ fetchImpl: fetchImpl as unknown as typeof fetch, skipCatalogRefresh: true })
    expect(report.revokedUserIds).toEqual(["u-1"])
    expect(report.needsLogin).toEqual(["u-1"])
    expect(report.sent).toBe(1)
  })

  it("un 401 sin el código de revocación es sesión vencida: no marca ninguna cuenta como revocada", async () => {
    await twoAccountsRecords()
    const fetchImpl = vi.fn(async () => json(401, { message: "vencida" }))
    const report = await runSync({ fetchImpl: fetchImpl as unknown as typeof fetch, skipCatalogRefresh: true })
    expect(report.revokedUserIds).toEqual([])
    expect(report.needsLogin.length).toBeGreaterThan(0)
  })
})
