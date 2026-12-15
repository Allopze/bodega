import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { saveAccount } from "../accounts"
import { postMechanicRequest } from "../api"
import { rejectedNotes } from "../home-model"
import { discardRejectedNote, enqueueSimple, getQueueItem, listQueue } from "../queue"
import { waitsForDependency } from "../queue-order"
import { buildRequestedOrders, correctionStateFor, parseCorrectionRequest, parseWorkOrderRequest, waitingOrderFor } from "../requests-model"
import { runSync } from "../sync-engine"
import { BACKOFF_CAP_MS } from "../queue"
import type { MantCatalog } from "../../contracts"
import { UUID, account, catalog, freshDb, json, otOpItem, workOrder, ENTRY } from "./fixtures"
import { correctionItem, ownRequest, requestItem } from "./request-fixtures"

const ACCEPTED = (id: string, duplicate = false) => ({ ok: true, id, kind: "work_order", receivedAt: "2026-10-28T15:01:00.000Z", duplicate, workOrderId: "ot-req-1", workOrderFolio: "OT-BIO-0010" })

/** Anota el orden de llegada de cada POST; responde según lo que se le pida; sin handler, sin red. */
function server(handlers: { request?: (body: { id: string }) => Response; offline?: boolean } = {}) {
  const order: string[] = []
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url)
    if (handlers.offline) throw new TypeError("sin red")
    if (init?.method === "POST" && path.endsWith("/sync/solicitudes")) {
      const body = JSON.parse(String(init.body)) as { id: string }
      order.push("request")
      return handlers.request?.(body) ?? json(200, ACCEPTED(body.id))
    }
    throw new TypeError("sin red")
  })
  return { fetchImpl, order }
}

const sync = (s: ReturnType<typeof server>, now?: number) => runSync({ fetchImpl: s.fetchImpl as unknown as typeof fetch, skipCatalogRefresh: true, now: now ? () => now : undefined })

describe("cola de pedidos de OT («Avisar a mi jefatura»)", () => {
  beforeEach(freshDb)

  it("un pedido hecho sin señal queda en la cola y se envía al volver la señal, a /sync/solicitudes con la credencial de su autor", async () => {
    await saveAccount(account("u-1"))
    const item = requestItem(1)
    await enqueueSimple(item)
    const now = Date.now()
    const first = await sync(server({ offline: true }), now)
    expect(first).toMatchObject({ sent: 0, retried: 1 })
    // Un fallo de red no cuenta como intento (APP4-3): el servidor no vio nada.
    expect(await getQueueItem(item.id)).toMatchObject({ type: "request", status: "pending", attempts: 0 })

    const up = server()
    const second = await sync(up, now + BACKOFF_CAP_MS + 1_000)
    expect(second.sent).toBe(1)
    const [url, init] = up.fetchImpl.mock.calls[0]!
    expect(String(url)).toBe("/api/mantencion/sync/solicitudes")
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer token-u-1")
    expect(JSON.parse(String(init?.body))).toMatchObject({ kind: "work_order", id: item.id, vehicleId: "veh-1", text: "Se cortó una manguera del turbo" })
    expect(await getQueueItem(item.id)).toMatchObject({ status: "sent" })
  })

  it("el id de la cola es el del pedido: el mismo en cada reintento, así el servidor lo reconoce", async () => {
    const item = requestItem(1)
    expect(item.id).toBe(item.payload.id)
    await saveAccount(account("u-1"))
    await enqueueSimple(item)
    const bodies: string[] = []
    const s = server({ request: (body) => { bodies.push(body.id); return json(503, { message: "caído" }) } })
    const now = Date.now()
    await sync(s, now)
    await sync(s, now + BACKOFF_CAP_MS + 1_000)
    expect(bodies).toEqual([item.id, item.id])
  })

  it("un duplicado (200 con duplicate:true) también la saca de la cola", async () => {
    await saveAccount(account("u-1"))
    await enqueueSimple(requestItem(1))
    const s = server({ request: (body) => json(200, ACCEPTED(body.id, true)) })
    expect((await sync(s)).sent).toBe(1)
    expect((await getQueueItem(requestItem(1).id))?.status).toBe("sent")
  })

  it("F95: si el servidor no creó otra OT porque ya había una esperando (`alreadyRequested`), la saca de la cola y guarda el folio de la que estaba", async () => {
    await saveAccount(account("u-1"))
    await enqueueSimple(requestItem(1))
    const s = server({ request: (body) => json(200, { ...ACCEPTED(body.id, true), alreadyRequested: true, workOrderFolio: "OT-BIO-0003" }) })
    expect((await sync(s)).sent).toBe(1)
    expect(await getQueueItem(requestItem(1).id)).toMatchObject({ status: "sent", alreadyRequested: { workOrderFolio: "OT-BIO-0003" } })

    // Un pedido normal no deja la marca.
    await enqueueSimple(requestItem(2))
    expect((await sync(server())).sent).toBe(1)
    expect(await getQueueItem(requestItem(2).id)).not.toHaveProperty("alreadyRequested")
  })

  it("409 y 422 la dejan rechazada, con el motivo del servidor y a la vista hasta «Entendido»; un 403 también", async () => {
    await saveAccount(account("u-1"))
    await enqueueSimple(requestItem(1))
    const s409 = server({ request: () => json(409, { ok: false, code: "rejected", message: "Ese identificador de solicitud ya pertenece a otra persona." }) })
    expect((await sync(s409)).rejected).toBe(1)
    const rejected = await getQueueItem(requestItem(1).id)
    expect(rejected).toMatchObject({ status: "rejected", lastError: "Ese identificador de solicitud ya pertenece a otra persona." })
    const notes = rejectedNotes(await listQueue(), "u-1")
    expect(notes).toEqual([{ id: requestItem(1).id, type: "request", title: "KA-140 · Pedido de orden de trabajo", message: "Ese identificador de solicitud ya pertenece a otra persona." }])
    // Un rechazado no se reintenta solo.
    const again = server()
    expect((await sync(again, Date.now() + BACKOFF_CAP_MS + 1_000)).sent).toBe(0)
    expect(again.fetchImpl).not.toHaveBeenCalled()
    // «Entendido» lo quita de la cola.
    await discardRejectedNote(requestItem(1).id)
    expect(await getQueueItem(requestItem(1).id)).toBeNull()

    await enqueueSimple(requestItem(2))
    const s422 = server({ request: () => json(422, { ok: false, code: "invalid", message: "El equipo KA-140 está dado de baja: no admite órdenes de trabajo.", field: "vehicleId" }) })
    expect((await sync(s422)).rejected).toBe(1)
    expect(await getQueueItem(requestItem(2).id)).toMatchObject({ status: "rejected", lastError: "El equipo KA-140 está dado de baja: no admite órdenes de trabajo." })

    await enqueueSimple(requestItem(3))
    const s403 = server({ request: () => json(403, { message: "Tu cuenta no puede pedir órdenes de trabajo desde la app. Habla con tu jefatura." }) })
    expect((await sync(s403)).rejected).toBe(1)
    expect(await getQueueItem(requestItem(3).id)).toMatchObject({ status: "rejected", lastError: expect.stringContaining("Habla con tu jefatura") })
  })

  it("401 pide entrar de nuevo y 503 reintenta", async () => {
    await saveAccount(account("u-1"))
    await enqueueSimple(requestItem(1))
    const report = await sync(server({ request: () => json(401, { message: "vencida" }) }))
    expect(report.needsLogin).toEqual(["u-1"])
    expect((await getQueueItem(requestItem(1).id))?.status).toBe("needs_login")

    await freshDb()
    await saveAccount(account("u-1"))
    await enqueueSimple(requestItem(1))
    expect((await sync(server({ request: () => json(503, { message: "caído" }) }))).retried).toBe(1)
    expect((await getQueueItem(requestItem(1).id))?.status).toBe("pending")
  })

  it("postMechanicRequest clasifica el 409 como rechazo y la red caída como reintento", async () => {
    const payload = requestItem(1).payload
    expect((await postMechanicRequest("t", payload, (async () => json(409, { ok: false, code: "rejected", message: "x" })) as unknown as typeof fetch)).kind).toBe("reject")
    expect(await postMechanicRequest("t", payload, (async () => { throw new TypeError("net") }) as unknown as typeof fetch)).toMatchObject({ kind: "retry", network: true })
  })

  it("postMechanicRequest cuenta lo que el servidor ya tenía (`alreadyRequested`) y deja en `null` un pedido normal", async () => {
    const payload = requestItem(1).payload
    const reply = (extra: Record<string, unknown>) => (async () => json(200, { ...ACCEPTED("x"), ...extra })) as unknown as typeof fetch
    expect(await postMechanicRequest("t", payload, reply({ alreadyRequested: true, workOrderFolio: "OT-BIO-0003" }))).toMatchObject({
      kind: "ok", value: { alreadyRequested: { workOrderFolio: "OT-BIO-0003" } },
    })
    expect(await postMechanicRequest("t", payload, reply({}))).toMatchObject({ kind: "ok", value: { alreadyRequested: null } })
  })

  it("un pedido no espera a nada ni hace esperar a otros: no tiene dependencias en la cola", () => {
    const first = requestItem(1)
    const second = requestItem(2)
    expect(waitsForDependency(first, [first, second])).toBe(false)
    expect(waitsForDependency(second, [first, second])).toBe(false)
  })
})

describe("validación del pedido en el teléfono", () => {
  const input = { id: UUID(1), deviceId: UUID(9), appVersion: "test", createdAt: "2026-10-28T15:00:00.000Z", vehicleId: "veh-1" }

  it("pasa por el MISMO esquema del servidor: un texto corto no se encola, y el mensaje va en español", () => {
    expect(parseWorkOrderRequest({ ...input, text: "manguera" })).toEqual({ ok: false, field: "text", message: "Cuenta qué necesitas (al menos 10 letras)." })
    expect(parseWorkOrderRequest({ ...input, text: "Se cortó una manguera del turbo" })).toMatchObject({ ok: true, payload: { kind: "work_order", vehicleId: "veh-1" } })
  })

  it("F95: `allowDuplicate` («Pedir otra igual») viaja sólo cuando se eligió; un pedido normal queda sin la marca", () => {
    const text = "Se cortó una manguera del turbo"
    const plain = parseWorkOrderRequest({ ...input, text })
    const explicit = parseWorkOrderRequest({ ...input, text, allowDuplicate: true })
    const declined = parseWorkOrderRequest({ ...input, text, allowDuplicate: false })
    expect(explicit).toMatchObject({ ok: true, payload: { kind: "work_order", allowDuplicate: true } })
    for (const result of [plain, declined]) {
      expect(result.ok && "allowDuplicate" in result.payload).toBe(false)
    }
  })

  it("un equipo vacío se señala en el campo del equipo", () => {
    expect(parseWorkOrderRequest({ ...input, vehicleId: "", text: "Se cortó una manguera del turbo" })).toMatchObject({ ok: false, field: "vehicleId" })
  })
})

describe("«Esperando OT»: los pedidos del mecánico en el inicio", () => {
  const generatedAt = "2026-10-28T15:30:00.000Z"
  const withRequests = (ownRequests: MantCatalog["ownRequests"]): MantCatalog => ({ ...catalog("u-1"), generatedAt, workOrders: [], ownRequests })

  it("lo que sólo está en el teléfono es «Por enviar»; lo que el servidor ya tiene, «Esperando OT» con su folio", () => {
    const queued = requestItem(1)
    const orders = buildRequestedOrders(withRequests([ownRequest({ id: UUID(1002), createdAt: "2026-10-28T15:10:00.000Z", text: "La grúa pierde presión" })]), [queued], "u-1")
    expect(orders.map((order) => [order.state, order.label, order.folio])).toEqual([
      ["por_enviar", "Por enviar", null],
      ["esperando_ot", "Esperando OT", "OT-BIO-0010"],
    ])
    // El estado se dice en palabras: cada pedido trae su frase.
    expect(orders[0]!.detail).toContain("Se envía solo cuando haya señal")
    expect(orders[1]!.detail).toContain("Cuando te asigne la OT")
  })

  it("si el catálogo ya trae el pedido, manda el catálogo: no se lista dos veces", () => {
    const sent = { ...requestItem(1), status: "sent" as const, sentAt: "2026-10-28T15:05:00.000Z", receivedAt: "2026-10-28T15:05:00.000Z" }
    const orders = buildRequestedOrders(withRequests([ownRequest({ id: sent.id })]), [sent], "u-1")
    expect(orders).toHaveLength(1)
    expect(orders[0]).toMatchObject({ state: "esperando_ot", folio: "OT-BIO-0010" })
  })

  it("un pedido enviado que el catálogo guardado aún no refleja sigue «Esperando OT»; si el catálogo es posterior y no lo trae (ya se asignó), deja de listarse", () => {
    const sentLate = { ...requestItem(1), status: "sent" as const, sentAt: "2026-10-28T15:45:00.000Z", receivedAt: "2026-10-28T15:45:00.000Z" }
    expect(buildRequestedOrders(withRequests([]), [sentLate], "u-1").map((order) => order.state)).toEqual(["esperando_ot"])
    const sentBefore = { ...requestItem(2), status: "sent" as const, sentAt: "2026-10-28T15:10:00.000Z", receivedAt: "2026-10-28T15:10:00.000Z" }
    expect(buildRequestedOrders(withRequests([]), [sentBefore], "u-1")).toEqual([])
  })

  it("un pedido rechazado no se lista aquí (se lee como «Rechazado»), y el de otra cuenta tampoco", () => {
    const rejected = { ...requestItem(1), status: "rejected" as const }
    const other = requestItem(2, { authorUserId: "u-2" })
    expect(buildRequestedOrders(withRequests([]), [rejected, other], "u-1")).toEqual([])
  })

  it("F95: un pedido que el servidor ya tenía no suma otra fila si esa OT ya se lista: le pone su frase; si no se lista, sale solo «Ya estaba pedida»", () => {
    const already = { ...requestItem(2), status: "sent" as const, sentAt: "2026-10-28T15:45:00.000Z", receivedAt: "2026-10-28T15:45:00.000Z", alreadyRequested: { workOrderFolio: "OT-BIO-0010" } }
    const listed = buildRequestedOrders(withRequests([ownRequest()]), [already], "u-1")
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ state: "esperando_ot", folio: "OT-BIO-0010", detail: expect.stringContaining("no se creó otra") })

    const alone = buildRequestedOrders(withRequests([]), [already], "u-1")
    expect(alone).toHaveLength(1)
    expect(alone[0]).toMatchObject({ state: "ya_pedida", label: "Ya estaba pedida", folio: "OT-BIO-0010", vehicleId: "veh-1" })
    expect(alone[0]!.detail).toContain("Ya habías pedido esta OT: no se creó otra")

    // Varios avisos de lo mismo no repiten la fila.
    const again = { ...already, ...requestItem(3), status: "sent" as const, sentAt: "2026-10-28T15:46:00.000Z", receivedAt: "2026-10-28T15:46:00.000Z", alreadyRequested: { workOrderFolio: "OT-BIO-0010" } }
    expect(buildRequestedOrders(withRequests([]), [already, again], "u-1")).toHaveLength(1)
  })

  it("F95: `waitingOrderFor` dice si ya hay un pedido esperando para el equipo, venga del catálogo o de la cola del teléfono, y sólo del mismo equipo y de la misma cuenta", () => {
    expect(waitingOrderFor(withRequests([]), [], "u-1", "veh-1")).toBeNull()

    const fromCatalog = waitingOrderFor(withRequests([ownRequest()]), [], "u-1", "veh-1")
    expect(fromCatalog).toMatchObject({ state: "esperando_ot", folio: "OT-BIO-0010", vehicleId: "veh-1", text: "Se cortó una manguera del turbo" })

    const fromPhone = waitingOrderFor(withRequests([]), [requestItem(1)], "u-1", "veh-1")
    expect(fromPhone).toMatchObject({ state: "por_enviar", folio: null, vehicleId: "veh-1" })

    // Otro equipo, otra cuenta, rechazado o ya asignado (el catálogo posterior no lo trae): no hay nada esperando.
    expect(waitingOrderFor(withRequests([ownRequest()]), [], "u-1", "veh-2")).toBeNull()
    expect(waitingOrderFor(withRequests([]), [requestItem(1, { authorUserId: "u-2" })], "u-1", "veh-1")).toBeNull()
    expect(waitingOrderFor(withRequests([]), [{ ...requestItem(1), status: "rejected" as const }], "u-1", "veh-1")).toBeNull()
    const assigned = { ...requestItem(1), status: "sent" as const, sentAt: "2026-10-28T15:10:00.000Z", receivedAt: "2026-10-28T15:10:00.000Z" }
    expect(waitingOrderFor(withRequests([]), [assigned], "u-1", "veh-1")).toBeNull()
    // Una corrección sobre ese equipo no es un pedido de OT.
    expect(waitingOrderFor(withRequests([ownRequest({ kind: "correction", target: { type: "entry", id: "ot-1" } })]), [], "u-1", "veh-1")).toBeNull()
  })

  it("«Enviando…» y «Falta entrar» salen con su rótulo; un catálogo antiguo (sin `ownRequests`) se lee como vacío", () => {
    const sending = { ...requestItem(1), status: "sending" as const }
    const needsLogin = { ...requestItem(2), status: "needs_login" as const }
    expect(buildRequestedOrders(withRequests([]), [sending, needsLogin], "u-1").map((order) => order.label).sort()).toEqual(["Enviando…", "Falta entrar"])
    expect(buildRequestedOrders({ ...catalog("u-1"), workOrders: [workOrder()] }, [], "u-1")).toEqual([])
  })
})

describe("«Pedir corrección»: la cola y el estado de cada destino (MEC-COR-1)", () => {
  const generatedAt = "2026-10-28T15:30:00.000Z"
  const withRequests = (ownRequests: MantCatalog["ownRequests"]): MantCatalog => ({ ...catalog("u-1"), generatedAt, workOrders: [], ownRequests })
  const record = { type: "record" as const, id: UUID(77) }

  it("se envía por el mismo camino que los pedidos de OT, con su destino, y un rechazo se nombra por lo que se quería corregir", async () => {
    await saveAccount(account("u-1"))
    const item = correctionItem(1, { target: record, label: "MC-BIO-0007" })
    await enqueueSimple(item)
    const accepted = server({ request: (body) => json(200, { ok: true, id: body.id, kind: "correction", receivedAt: "2026-10-28T15:01:00.000Z", duplicate: false }) })
    expect((await sync(accepted)).sent).toBe(1)
    const [, init] = accepted.fetchImpl.mock.calls[0]!
    expect(JSON.parse(String(init?.body))).toMatchObject({ kind: "correction", id: item.id, target: { type: "record", id: UUID(77) }, text: "Puse el odómetro mal" })

    await enqueueSimple(correctionItem(2, { target: { type: "note", id: "np-1" }, label: "NP-2026-0003" }))
    const refused = server({ request: () => json(422, { ok: false, code: "invalid", field: "target", message: "La nota NP-2026-0003 ya está cerrada: pide con una nota nueva." }) })
    expect((await sync(refused)).rejected).toBe(1)
    expect(rejectedNotes(await listQueue(), "u-1")).toEqual([{
      id: correctionItem(2).id, type: "request", title: "NP-2026-0003 · Pedido de corrección", message: "La nota NP-2026-0003 ya está cerrada: pide con una nota nueva.",
    }])
  })

  it("pedir corregir un ingreso espera a las operaciones anteriores de esa OT (el ingreso puede ser el que aún está en la cola); lo demás no espera", () => {
    const start = otOpItem(1, { action: "start", entry: { ...ENTRY, workshopId: null, operatorDriverId: null } }, { workOrderId: "ot-1", createdAt: "2026-10-28T15:01:00.000Z" })
    const entryFix = correctionItem(2, { target: { type: "entry", id: "ot-1" }, label: "OT-BIO-0001" })
    const queue = [start, entryFix]
    expect(waitsForDependency(entryFix, queue)).toBe(true)
    expect(waitsForDependency(entryFix, [{ ...start, status: "sent" as const }, entryFix])).toBe(false)
    expect(waitsForDependency(entryFix, [{ ...start, status: "rejected" as const }, entryFix])).toBe(false)
    // Otra OT, un registro o una nota: lo que corrigen ya está en el servidor.
    expect(waitsForDependency(entryFix, [{ ...start, payload: { ...start.payload, workOrderId: "ot-2" } }, entryFix])).toBe(false)
    const recordFix = correctionItem(3, { target: record, label: "MC-BIO-0007" })
    expect(waitsForDependency(recordFix, [start, recordFix])).toBe(false)
    expect(waitsForDependency(correctionItem(4, { target: { type: "note", id: "np-1" }, label: "NP-1" }), [start])).toBe(false)
  })

  it("la corrección se valida con el esquema del servidor antes de encolarse", () => {
    const input = { id: UUID(1), deviceId: UUID(9), appVersion: "test", createdAt: "2026-10-28T15:00:00.000Z", target: record }
    expect(parseCorrectionRequest({ ...input, text: "mal" })).toEqual({ ok: false, message: "Cuenta qué hay que corregir (al menos 10 letras)." })
    expect(parseCorrectionRequest({ ...input, text: "Puse el odómetro mal: era 40.350" })).toMatchObject({ ok: true, payload: { kind: "correction", target: record } })
  })

  it("el estado de un destino: se puede pedir, está en el teléfono («Por enviar»), o la plataforma ya lo tiene («Corrección pedida»)", () => {
    expect(correctionStateFor(withRequests([]), [], "u-1", record)).toEqual({ kind: "available" })
    const queued = correctionItem(1, { target: record, label: "MC-BIO-0007" })
    expect(correctionStateFor(withRequests([]), [queued], "u-1", record)).toMatchObject({ kind: "pending", label: "Por enviar", detail: expect.stringContaining("Se envía solo") })
    expect(correctionStateFor(withRequests([]), [{ ...queued, status: "sending" as const }], "u-1", record)).toMatchObject({ kind: "pending", label: "Enviando…" })
    expect(correctionStateFor(withRequests([]), [{ ...queued, status: "needs_login" as const }], "u-1", record)).toMatchObject({ kind: "pending", label: "Falta entrar" })
    const asked = ownRequest({ id: UUID(1500), kind: "correction", createdAt: "2026-10-28T15:10:00.000Z", target: record, vehicleId: null, workOrderId: null, workOrderFolio: null })
    expect(correctionStateFor(withRequests([asked]), [], "u-1", record)).toEqual({ kind: "requested", createdAt: "2026-10-28T15:10:00.000Z" })
    // Si el catálogo ya trae el pedido que está en la cola, manda el catálogo.
    expect(correctionStateFor(withRequests([{ ...asked, id: queued.id }]), [{ ...queued, status: "sent" as const }], "u-1", record)).toMatchObject({ kind: "requested" })
  })

  it("lo enviado que el catálogo guardado aún no refleja sigue «pedido»; uno rechazado, de otro destino o de otra cuenta no cuenta", () => {
    const sentLate = { ...correctionItem(1, { target: record, label: "MC-BIO-0007" }), status: "sent" as const, sentAt: "2026-10-28T15:45:00.000Z", receivedAt: "2026-10-28T15:45:00.000Z" }
    expect(correctionStateFor(withRequests([]), [sentLate], "u-1", record)).toMatchObject({ kind: "requested", createdAt: sentLate.payload.createdAt })
    // El catálogo es posterior al envío y ya no lo trae: la jefatura lo resolvió y se puede volver a pedir.
    const sentBefore = { ...sentLate, sentAt: "2026-10-28T15:10:00.000Z", receivedAt: "2026-10-28T15:10:00.000Z" }
    expect(correctionStateFor(withRequests([]), [sentBefore], "u-1", record)).toEqual({ kind: "available" })
    const rejected = { ...correctionItem(2, { target: record, label: "MC-BIO-0007" }), status: "rejected" as const }
    const otherTarget = correctionItem(3, { target: { type: "record", id: UUID(78) }, label: "MC-BIO-0008" })
    const otherAccount = correctionItem(4, { target: record, label: "MC-BIO-0007", authorUserId: "u-2" })
    expect(correctionStateFor(withRequests([]), [rejected, otherTarget, otherAccount], "u-1", record)).toEqual({ kind: "available" })
    // Un pedido de OT con otro tipo de destino tampoco se confunde con un registro con el mismo id.
    const asEntry = ownRequest({ id: UUID(1501), kind: "correction", target: { type: "entry", id: UUID(77) } })
    expect(correctionStateFor(withRequests([asEntry]), [], "u-1", record)).toEqual({ kind: "available" })
  })
})
