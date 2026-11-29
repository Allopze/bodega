import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it } from "vitest"
import { postWorkshopUpdate } from "../api"
import { CLOCK_AHEAD_WARN_MS, clockAheadWarning, measureClockAheadMs } from "../freshness"
import { isRetrying, RECENT_STATE_LABEL, retryingCount } from "../home-model"
import { appliesOver } from "../ot-model"
import { enqueueSimple, getQueueItem, markSimpleSent, newWorkshopItem } from "../queue"
import { isSyncAuthCode, SYNC_AUTH_CODES } from "../../contracts"
import { SYNC_LABEL } from "../sync-labels"
import type { QueueItem } from "../types"
import { freshDb, json } from "./fixtures"

/** Pruebas de UI-APP-5 (vocabulario de envío), UI-APP-6 (reintentando) y UI-APP-28 (reloj del teléfono adelantado). */

const pending = (over: Partial<{ status: string; attempts: number; lastError: string | null; authorUserId: string }>) =>
  ({ id: "q", type: "workshop", status: "pending", attempts: 0, lastError: null, authorUserId: "u-1", ...over }) as unknown as QueueItem

describe("vocabulario del envío (UI-APP-5)", () => {
  it("lo pendiente es «Por enviar» y el rechazo del envío es «Rechazado», en el inicio y en las notas", () => {
    expect(SYNC_LABEL.pending).toBe("Por enviar")
    expect(RECENT_STATE_LABEL.pending).toBe("Por enviar")
    expect(RECENT_STATE_LABEL.rejected).toBe("Rechazado")
    expect(RECENT_STATE_LABEL.needs_login).toBe("Falta entrar")
    expect(RECENT_STATE_LABEL.sending).toBe("Enviando…")
    expect(RECENT_STATE_LABEL.sent).toBe("Enviado")
  })
})

describe("reintentando (UI-APP-6)", () => {
  it("es pendiente que ya falló: tiene intentos y un motivo guardado", () => {
    expect(isRetrying(pending({ attempts: 2, lastError: "La plataforma no respondió bien." }))).toBe(true)
    expect(isRetrying(pending({ attempts: 0, lastError: null }))).toBe(false)
    expect(isRetrying(pending({ status: "sending", attempts: 1, lastError: "x" }))).toBe(false)
    expect(RECENT_STATE_LABEL.retrying).toBe("Reintentando")
  })

  it("la línea de señal cuenta sólo los envíos de quien usa el teléfono", () => {
    const queue = [
      pending({ attempts: 1, lastError: "x", authorUserId: "u-1" }),
      pending({ attempts: 3, lastError: "y", authorUserId: "u-1" }),
      pending({ attempts: 1, lastError: "z", authorUserId: "u-2" }),
      pending({ attempts: 0, lastError: null, authorUserId: "u-1" }),
    ]
    expect(retryingCount(queue, "u-1")).toBe(2)
    expect(SYNC_LABEL.retrying).toBe("Reintentando")
  })
})

describe("reloj del teléfono adelantado (UI-APP-28)", () => {
  it("avisa sólo desde el umbral que el servidor tolera, y dice cuántos minutos", () => {
    expect(clockAheadWarning(null)).toBeNull()
    expect(clockAheadWarning(CLOCK_AHEAD_WARN_MS - 1)).toBeNull()
    expect(clockAheadWarning(-30 * 60_000)).toBeNull()
    expect(clockAheadWarning(12 * 60_000)).toBe("La hora de tu teléfono va 12 minutos adelantada. Corrígela antes de firmar: si no, el envío se rechaza.")
  })

  it("mide el adelanto contra la cabecera Date del servidor; sin respuesta no hay medida", async () => {
    const serverTenMinutesAgo = new Date(Date.now() - 10 * 60_000).toUTCString()
    const ahead = await measureClockAheadMs({ fetchImpl: async () => new Response(null, { status: 204, headers: { date: serverTenMinutesAgo } }) })
    expect(ahead).not.toBeNull()
    expect(ahead!).toBeGreaterThan(9 * 60_000)
    expect(ahead!).toBeLessThan(11 * 60_000)

    expect(await measureClockAheadMs({ fetchImpl: async () => new Response(null, { status: 503 }) })).toBeNull()
    expect(await measureClockAheadMs({ fetchImpl: async () => new Response(null, { status: 204 }) })).toBeNull()
  })
})

/** UI-APP-13: lo enviado se compara con la hora del SERVIDOR; el teléfono sólo sirve de respaldo. */
describe("envío con el reloj del teléfono adelantado (UI-APP-13)", () => {
  const CATALOG = "2026-11-29T12:00:00.000Z"

  it("un envío que el catálogo ya trae deja de contar aunque el teléfono vaya 30 minutos adelantado", () => {
    const phoneSent = "2026-11-29T12:30:00.000Z"
    const serverReceived = "2026-11-29T11:59:00.000Z"
    expect(appliesOver({ status: "sent", sentAt: phoneSent, receivedAt: serverReceived }, CATALOG)).toBe(false)
    // Sin la hora del servidor, el teléfono adelantado sigue dándolo por no reflejado: por eso el servidor manda cuando la trae.
    expect(appliesOver({ status: "sent", sentAt: phoneSent, receivedAt: null }, CATALOG)).toBe(true)
  })

  it("un teléfono atrasado: un envío recibido después del catálogo sigue contando", () => {
    expect(appliesOver({ status: "sent", sentAt: "2026-11-29T11:00:00.000Z", receivedAt: "2026-11-29T12:05:00.000Z" }, CATALOG)).toBe(true)
    expect(appliesOver({ status: "sent", sentAt: "2026-11-29T11:00:00.000Z", receivedAt: null }, CATALOG)).toBe(false)
  })

  it("markSimpleSent guarda la hora del servidor en receivedAt y deja `sentAt` con la del teléfono", async () => {
    await freshDb()
    const item = newWorkshopItem({ payload: { id: "w-1" } as never, summary: {} as never, authorUserId: "u-1" }, "2026-11-29T10:00:00.000Z")
    await enqueueSimple(item)
    await markSimpleSent(item.id, "2026-11-29T11:59:00.000Z")
    const stored = await getQueueItem(item.id)
    expect(stored?.status).toBe("sent")
    expect(stored?.receivedAt).toBe("2026-11-29T11:59:00.000Z")
    expect(stored?.sentAt).not.toBe("2026-11-29T11:59:00.000Z")
  })

  it("postWorkshopUpdate devuelve la hora de recepción si el servidor la trae, y no la inventa si no", async () => {
    const withTime = await postWorkshopUpdate("t", {} as never, async () => json(200, { ok: true, id: "w-1", receivedAt: "2026-11-29T11:59:00.000Z", duplicate: false }))
    expect(withTime).toEqual({ kind: "ok", value: null, receivedAt: "2026-11-29T11:59:00.000Z" })
    const withoutTime = await postWorkshopUpdate("t", {} as never, async () => json(200, { ok: true }))
    expect(withoutTime).toEqual({ kind: "ok", value: null })
    expect(withoutTime.kind === "ok" && "receivedAt" in withoutTime).toBe(false)
  })
})

/** El 401 de sincronización: `device_revoked` y `session_expired` llegan al teléfono; cualquier otro código es sesión vencida. */
describe("código del 401 de sincronización (UI-APP-34)", () => {
  it("la unión acepta exactamente los dos códigos que distingue el teléfono", () => {
    expect([...SYNC_AUTH_CODES]).toEqual(["device_revoked", "session_expired"])
    expect(isSyncAuthCode("device_revoked")).toBe(true)
    expect(isSyncAuthCode("session_expired")).toBe(true)
    expect(isSyncAuthCode("unauthorized")).toBe(false)
    expect(isSyncAuthCode(undefined)).toBe(false)
  })

  it("el fallo de autenticación conserva device_revoked y session_expired", async () => {
    for (const code of ["device_revoked", "session_expired"] as const) {
      const result = await postWorkshopUpdate("t", {} as never, async () => json(401, { ok: false, code, message: "x" }))
      expect(result).toMatchObject({ kind: "auth", status: 401, code })
    }
  })

  it("un 401 con el código que hoy emite el servidor (unauthorized) o sin código no inventa uno", async () => {
    const unauthorized = await postWorkshopUpdate("t", {} as never, async () => json(401, { ok: false, code: "unauthorized", message: "x" }))
    expect(unauthorized).toMatchObject({ kind: "auth", status: 401, code: null })
    const bare = await postWorkshopUpdate("t", {} as never, async () => json(401, { message: "vencida" }))
    expect(bare).toMatchObject({ kind: "auth", status: 401, code: null })
  })
})
