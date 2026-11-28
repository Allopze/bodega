import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { getAccount, saveAccount } from "../accounts"
import { postWorkshopUpdate } from "../api"
import { quantityOf } from "@/components/mantencion/app/parts-note-form"
import { dropMissingPhotos } from "../flow-record"
import { newDraft } from "../flow-types"
import { parseQuantity } from "../flow-validate"
import { putPhoto } from "../photo-store"
import { enqueueSimple, getQueueItem } from "../queue"
import { resetNetworkBackoff, runSync } from "../sync-engine"
import { UUID, account, freshDb, json, otOpItem, photo } from "./fixtures"

/**
 * Regresiones del cliente del mecánico (informe de auditoría del 26-11 y del 28-11, línea L5):
 * el motor de sincronización, la cola, la lectura de las respuestas, el borrador que corrige un
 * rechazo y el parser numérico del teléfono. Se prueban con una OT como elemento de cola
 * (el camino más simple: un POST sin fotos).
 */

const FINISH_BODY = { action: "finish", exitAt: "2026-10-29T12:00:00.000Z", note: null } as const

async function seedOt(n = 1) {
  await saveAccount(account("u-1"))
  const item = otOpItem(n, FINISH_BODY)
  await enqueueSimple(item)
  return item
}

const sync = (fetchImpl: unknown, now?: number) => runSync({
  fetchImpl: fetchImpl as typeof fetch,
  skipCatalogRefresh: true,
  now: now === undefined ? undefined : () => now,
})

describe("motor de sync: fallos de red (APP4-3)", () => {
  beforeEach(freshDb)

  const down = () => vi.fn(async () => { throw new TypeError("sin red") })
  const sent = (id: string) => vi.fn(async () => json(200, { ok: true, id, status: "terminada", receivedAt: "2026-10-29T12:00:00.000Z", duplicate: false, warnings: [] }))

  it("un fallo de red no cuenta como intento y la espera crece: 5 s, 15 s, 1 min, 5 min y tope de 15 min", async () => {
    const item = await seedOt(1)
    let at = Date.now()
    for (const wait of [5_000, 15_000, 60_000, 5 * 60_000, 15 * 60_000, 15 * 60_000]) {
      await sync(down(), at)
      expect(await getQueueItem(item.id)).toMatchObject({ status: "pending", attempts: 0, nextAttemptAt: at + wait })
      at += wait
    }
    // Al volver la señal sale en cuanto vence la última espera, sin haber contado ningún intento.
    expect((await sync(sent(item.id), at)).sent).toBe(1)
  })

  it("el evento «online» devuelve la espera a 5 s: la falla siguiente no hereda la escala", async () => {
    const item = await seedOt(1)
    let at = Date.now()
    await sync(down(), at)
    at += 5_000
    await sync(down(), at)
    at += 15_000
    resetNetworkBackoff()
    await sync(down(), at)
    expect(await getQueueItem(item.id)).toMatchObject({ attempts: 0, nextAttemptAt: at + 5_000 })
  })

  it("una respuesta del servidor, aunque sea un 500, reinicia la escala: la siguiente falla de red vuelve a 5 s", async () => {
    const item = await seedOt(1)
    const at = Date.now()
    await sync(down(), at)
    await sync(down(), at + 5_000)
    await sync(vi.fn(async () => json(500, { ok: false, code: "server", message: "Error del servidor." })), at + 20_000)
    await sync(down(), at + 25_000)
    // El 500 cuenta como intento del envío (attempts 1); la falla de red siguiente no suma y espera 5 s.
    expect(await getQueueItem(item.id)).toMatchObject({ attempts: 1, nextAttemptAt: at + 30_000 })
  })
})

describe("motor de sync: credencial reemplazada durante la pasada (APPN-7)", () => {
  beforeEach(freshDb)

  it("un 401 de la credencial vieja no marca vencida la nueva que otra pestaña ya guardó", async () => {
    const item = await seedOt(1)
    const fetchImpl = vi.fn(async () => {
      // Mientras el envío va, la renovación guarda una credencial nueva para el mismo autor.
      await saveAccount(account("u-1", { token: "token-nuevo" }))
      return json(401, { ok: false, code: "unauthorized", message: "La credencial venció." })
    })
    const report = await sync(fetchImpl)
    expect(report.needsLogin).toEqual([])
    expect(await getAccount("u-1")).toMatchObject({ status: "ok", token: "token-nuevo" })
    expect(await getQueueItem(item.id)).toMatchObject({ status: "pending" })
  })

  it("un 401 de la credencial vigente sí deja la cuenta pidiendo entrar de nuevo", async () => {
    const item = await seedOt(1)
    const report = await sync(vi.fn(async () => json(401, { ok: false, code: "unauthorized", message: "venció" })))
    expect(report.needsLogin).toEqual(["u-1"])
    expect(await getAccount("u-1")).toMatchObject({ status: "needs_login" })
    expect(await getQueueItem(item.id)).toMatchObject({ status: "needs_login" })
  })
})

describe("motor de sync: permiso que falta (APP-4, informe 26-11)", () => {
  beforeEach(freshDb)

  it("un 403 de una OT se rechaza a la vista con el motivo del servidor; no queda esperando a «entrar de nuevo»", async () => {
    const item = await seedOt(1)
    const report = await sync(vi.fn(async () => json(403, { ok: false, code: "forbidden", message: "Tu cuenta no tiene permiso para usar la app del mecánico." })))
    expect(report.rejected).toBe(1)
    expect(report.needsLogin).toEqual([])
    expect(await getQueueItem(item.id)).toMatchObject({ status: "rejected", lastError: "Tu cuenta no tiene permiso para usar la app del mecánico." })
    expect(await getAccount("u-1")).toMatchObject({ status: "ok" })
  })
})

describe("motor de sync: una pasada que revienta (APP-10)", () => {
  beforeEach(freshDb)

  it("un error local en la pasada se reporta y se reprograma; no devuelve un informe vacío", async () => {
    await seedOt(1)
    const report = await runSync({
      fetchImpl: vi.fn(async () => json(200, { ok: true })) as unknown as typeof fetch,
      skipCatalogRefresh: true,
      now: () => { throw new Error("reloj roto") },
    })
    expect(report.error).toBe("reloj roto")
    expect(report.nextAttemptAt).not.toBeNull()
    expect(report.nextAttemptAt ?? 0).toBeGreaterThan(Date.now())
  })
})

describe("respuesta 2xx del servidor (APP-6, informe 26-11)", () => {
  it("un 200 con la confirmación del servidor (ok: true) es envío aceptado", async () => {
    const result = await postWorkshopUpdate("t", {} as never, vi.fn(async () => json(200, { ok: true, id: "x", duplicate: false })) as unknown as typeof fetch)
    expect(result).toEqual({ kind: "ok", value: null })
  })

  it("un 200 que no es JSON (proxy, página de error) no se da por enviado: se reintenta", async () => {
    const result = await postWorkshopUpdate("t", {} as never, vi.fn(async () => new Response("<html>error</html>", { status: 200 })) as unknown as typeof fetch)
    expect(result).toMatchObject({ kind: "retry", network: false })
  })

  it("un 200 con cuerpo sin confirmación (sin ok: true) se reintenta", async () => {
    const result = await postWorkshopUpdate("t", {} as never, vi.fn(async () => json(200, { message: "algo" })) as unknown as typeof fetch)
    expect(result).toMatchObject({ kind: "retry", network: false })
  })

  it("un 200 con el rechazo del servidor (ok: false, code conocido) es un rechazo con su motivo", async () => {
    const result = await postWorkshopUpdate("t", {} as never, vi.fn(async () => json(200, { ok: false, code: "rejected", message: "La OT ya está cerrada." })) as unknown as typeof fetch)
    expect(result).toMatchObject({ kind: "reject", code: "rejected", message: "La OT ya está cerrada." })
  })
})

describe("borrador que corrige un rechazo (APP4-7)", () => {
  beforeEach(freshDb)

  it("quita las fotos cuyo blob ya no está en el teléfono, para que el paso diga «Falta» y no «Lista»", async () => {
    await putPhoto(photo(UUID(11)))
    const draft = {
      ...newDraft({ userId: "u-1", kind: "P", vehicleId: "v-1", schedule: null, now: new Date("2026-10-28T12:00:00.000Z") }),
      photos: { filtros: UUID(11), sticker: UUID(12), correctiva: [UUID(13)] },
    }
    const fixed = await dropMissingPhotos(draft)
    expect(fixed.photos).toEqual({ filtros: UUID(11), sticker: null, correctiva: [] })
  })

  it("sin fotos faltantes devuelve el mismo borrador", async () => {
    await putPhoto(photo(UUID(11)))
    const draft = { ...newDraft({ userId: "u-1", kind: "P", vehicleId: "v-1", schedule: null, now: new Date() }), photos: { filtros: UUID(11), sticker: null, correctiva: [] } }
    expect(await dropMissingPhotos(draft)).toBe(draft)
  })
})

describe("cantidades de repuestos en el teléfono (NP-1)", () => {
  it("«8.100» es 8100 (punto de miles), no 8,1", () => {
    expect(parseQuantity("8.100")).toBe(8100)
  })

  it("la nota de pedido del teléfono lee «8.100» pegado como 8100, y lo vacío como 0", () => {
    expect(quantityOf({ quantity: "8.100" } as never)).toBe(8100)
    expect(quantityOf({ quantity: "3" } as never)).toBe(3)
    expect(quantityOf({ quantity: "" } as never)).toBe(0)
  })

  it("«1,5» y «1.5» son 1,5; lo ilegible o vacío vale 0 y no pasa la validación", () => {
    expect(parseQuantity("1,5")).toBe(1.5)
    expect(parseQuantity("1.5")).toBe(1.5)
    expect(parseQuantity("")).toBe(0)
    expect(parseQuantity("abc")).toBe(0)
    expect(parseQuantity("5400,5,5")).toBe(0)
  })
})

describe("«Mi faena» por defecto", () => {
  it("un borrador nuevo arranca con el alcance «mine» en el buscador de equipos", () => {
    expect(newDraft({ userId: "u-1", kind: "C", vehicleId: null, schedule: null, now: new Date() }).scope).toBe("mine")
  })
})
