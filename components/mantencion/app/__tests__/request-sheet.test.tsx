// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { STORE, idbGetAll } from "@/lib/mantencion/client/db"
import { catalog, equipment, workOrder, ENTRY } from "@/lib/mantencion/client/__tests__/fixtures"
import { ownRequest } from "@/lib/mantencion/client/__tests__/request-fixtures"
import type { QueueRequestItem } from "@/lib/mantencion/client/types"
import { calls, click, installServer, openAndDefinePin, setupMantAppSuite } from "./mant-app-support"

vi.mock("next-auth/react", () => ({ signOut: vi.fn(), getSession: vi.fn(async () => null) }))

const commitGate = vi.hoisted(() => ({ hold: null as Promise<void> | null }))

/** El servidor simulado de la suite no conoce `/sync/solicitudes`: se le suma, y todo lo demás sigue igual. */
function installRequestEndpoint(respond: (body: { id: string }) => Response | Promise<Response>) {
  const base = globalThis.fetch
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST" && String(url).endsWith("/sync/solicitudes")) {
      calls.push({ method: "POST", url: String(url), auth: (init.headers as Record<string, string> | undefined)?.Authorization ?? null, body: JSON.parse(String(init.body)) })
      return respond(JSON.parse(String(init.body)) as { id: string })
    }
    return base(url, init)
  }))
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const accepted = (id: string) => json({ ok: true, id, kind: "work_order", receivedAt: new Date().toISOString(), duplicate: false, workOrderId: "ot-req-1", workOrderFolio: "OT-BIO-0010" })

const noOt = () => catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })])
const withOt = () => ({ ...noOt(), workOrders: [workOrder({ status: "en_ejecucion", entry: ENTRY })] })

describe("«Avisar a mi jefatura»: pedir una OT desde la app (MEC-OT-REQ)", () => {
  setupMantAppSuite(commitGate)

  it("sin OT abiertas, el aviso «necesitas una OT» trae el botón; se elige el equipo, se escribe una línea y el pedido se guarda y se envía", async () => {
    installServer({ online: true, catalog: { ...noOt(), workOrders: [] } })
    await openAndDefinePin()
    installRequestEndpoint((body) => accepted(body.id))

    const nuevo = screen.getByRole("region", { name: "Nuevo registro" })
    // El texto de siempre sigue; ahora trae el camino para conseguir la OT.
    expect(within(nuevo).getByText("Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura.")).toBeTruthy()
    fireEvent.click(within(nuevo).getByRole("button", { name: "Avisar a mi jefatura" }))

    const sheet = await screen.findByRole("dialog", { name: "Avisar a mi jefatura" })
    // Un pedido sin equipo ni texto no se guarda: dice qué falta, en palabras.
    fireEvent.click(within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }))
    expect(await within(sheet).findByText("Elige el equipo.")).toBeTruthy()

    fireEvent.click(within(sheet).getByRole("button", { name: /KA-140/ }))
    expect(within(sheet).getByText("Cambiar equipo")).toBeTruthy()
    fireEvent.click(within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }))
    expect(await within(sheet).findByText("Cuenta qué necesitas (al menos 10 letras).")).toBeTruthy()

    fireEvent.change(within(sheet).getByLabelText("¿Qué necesitas?"), { target: { value: "Se cortó una manguera del turbo" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }))

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Avisar a mi jefatura" })).toBeNull())
    expect(await screen.findByText(/Aviso guardado/)).toBeTruthy()

    // Queda en la cola con el id del pedido y se envía con la credencial de su autor.
    await waitFor(async () => expect((await idbGetAll<QueueRequestItem>(STORE.queue)).filter((item) => item.type === "request")).toHaveLength(1))
    const [queued] = (await idbGetAll<QueueRequestItem>(STORE.queue)).filter((item) => item.type === "request")
    expect(queued).toMatchObject({
      authorUserId: "u-1", id: queued!.payload.id,
      payload: { kind: "work_order", vehicleId: "veh-1", text: "Se cortó una manguera del turbo" },
      summary: { equipmentCode: "KA-140", equipmentPlate: "SGCP-84", text: "Se cortó una manguera del turbo" },
    })
    await waitFor(() => expect(calls.some((call) => call.method === "POST" && call.url.endsWith("/sync/solicitudes"))).toBe(true))
    const sent = calls.find((call) => call.url.endsWith("/sync/solicitudes"))!
    expect(sent.auth).toBe("Bearer token-u-1")
    expect(sent.body).toMatchObject({ kind: "work_order", id: queued!.payload.id, vehicleId: "veh-1" })
  })

  it("sin señal: el pedido queda en el teléfono, «Por enviar» y a la vista en el inicio; no se pierde ni se envía hasta que haya señal", async () => {
    // La primera vez que entra a este teléfono hace falta señal: se abre con señal y se pierde después.
    installServer({ online: true, catalog: { ...noOt(), workOrders: [] } })
    await openAndDefinePin()
    installRequestEndpoint(() => { throw new TypeError("Failed to fetch") })
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true })
    window.dispatchEvent(new Event("offline"))

    fireEvent.click(screen.getByRole("button", { name: "Avisar a mi jefatura" }))
    const sheet = await screen.findByRole("dialog", { name: "Avisar a mi jefatura" })
    fireEvent.click(within(sheet).getByRole("button", { name: /KA-140/ }))
    fireEvent.change(within(sheet).getByLabelText("¿Qué necesitas?"), { target: { value: "La grúa pierde presión de aceite" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }))

    expect(await screen.findByText("Aviso guardado en el teléfono. Se envía cuando haya señal.")).toBeTruthy()
    // Lo pedido se ve en el inicio, dicho en palabras (nunca sólo en color).
    const pedidas = await screen.findByRole("region", { name: "OT pedida" })
    expect(within(pedidas).getByText("«La grúa pierde presión de aceite»")).toBeTruthy()
    expect(within(pedidas).getByText("Por enviar")).toBeTruthy()
    expect(within(pedidas).getByText(/Se envía solo cuando haya señal/)).toBeTruthy()
    const queued = (await idbGetAll<QueueRequestItem>(STORE.queue)).filter((item) => item.type === "request")
    expect(queued).toHaveLength(1)
    expect(queued[0]!.status).not.toBe("sent")
  })

  it("lo que la plataforma ya tiene aparece como «Esperando OT», con su folio y su línea", async () => {
    installServer({ online: true, catalog: { ...noOt(), workOrders: [], ownRequests: [ownRequest()] } })
    await openAndDefinePin()
    const pedidas = await screen.findByRole("region", { name: "OT pedida" })
    expect(within(pedidas).getByText("Esperando OT")).toBeTruthy()
    expect(within(pedidas).getByText("OT-BIO-0010")).toBeTruthy()
    expect(within(pedidas).getByText("«Se cortó una manguera del turbo»")).toBeTruthy()
  })

  it("con OT abiertas, pedir otra sigue a un toque: un enlace bajo las OT, sin «Nuevo registro» ni botones sueltos", async () => {
    installServer({ online: true, catalog: withOt() })
    await openAndDefinePin()
    expect(screen.queryByRole("region", { name: "Nuevo registro" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "¿Falta una OT? Avisar a mi jefatura" }))
    expect(await screen.findByRole("dialog", { name: "Avisar a mi jefatura" })).toBeTruthy()
  })

  it("quien no ejecuta OT (el catálogo no trae las OT) no ve el botón", async () => {
    const plain = noOt()
    delete (plain as { workOrders?: unknown }).workOrders
    installServer({ online: true, catalog: plain })
    await openAndDefinePin()
    expect(screen.queryByRole("button", { name: /Avisar a mi jefatura/ })).toBeNull()
    click("Actualizar")
  })

  it("un rechazo del servidor queda a la vista con su motivo hasta «Entendido»", async () => {
    installServer({ online: true, catalog: { ...noOt(), workOrders: [] } })
    await openAndDefinePin()
    installRequestEndpoint(() => json({ ok: false, code: "invalid", field: "vehicleId", message: "El equipo KA-140 está dado de baja: no admite órdenes de trabajo." }, 422))

    fireEvent.click(screen.getByRole("button", { name: "Avisar a mi jefatura" }))
    const sheet = await screen.findByRole("dialog", { name: "Avisar a mi jefatura" })
    fireEvent.click(within(sheet).getByRole("button", { name: /KA-140/ }))
    fireEvent.change(within(sheet).getByLabelText("¿Qué necesitas?"), { target: { value: "Se cortó una manguera del turbo" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }))

    const rechazos = await screen.findByRole("region", { name: "Rechazados" })
    expect(within(rechazos).getByText("KA-140 · Pedido de orden de trabajo")).toBeTruthy()
    expect(within(rechazos).getByText("El equipo KA-140 está dado de baja: no admite órdenes de trabajo.")).toBeTruthy()
    fireEvent.click(within(rechazos).getByRole("button", { name: /^Entendido/ }))
    await waitFor(() => expect(screen.queryByRole("region", { name: "Rechazados" })).toBeNull())
  })
})
