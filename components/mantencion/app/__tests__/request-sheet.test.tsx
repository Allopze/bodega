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
    // Sin un pedido esperando para el equipo, el pedido viaja como siempre: sin la marca de «Pedir otra igual».
    expect(queued!.payload).not.toHaveProperty("allowDuplicate")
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

  /** Abre la hoja desde «Nuevo registro» y elige KA-140. */
  async function openSheetAndPickEquipment() {
    fireEvent.click(within(screen.getByRole("region", { name: "Nuevo registro" })).getByRole("button", { name: "Avisar a mi jefatura" }))
    const sheet = await screen.findByRole("dialog", { name: "Avisar a mi jefatura" })
    fireEvent.click(within(sheet).getByRole("button", { name: /KA-140/ }))
    return sheet
  }

  it("F95: si la plataforma ya tiene un pedido esperando para el equipo, la hoja lo dice con su folio y no deja pedir otra hasta «Pedir otra igual», que viaja como `allowDuplicate`", async () => {
    installServer({ online: true, catalog: { ...noOt(), workOrders: [], ownRequests: [ownRequest()] } })
    await openAndDefinePin()
    installRequestEndpoint((body) => accepted(body.id))

    const sheet = await openSheetAndPickEquipment()
    expect(await within(sheet).findByText("Ya pediste una OT para KA-140 (OT-BIO-0010, esperando).")).toBeTruthy()
    expect(within(sheet).getByText("«Se cortó una manguera del turbo»")).toBeTruthy()
    expect(within(sheet).getByText(/Tu jefatura ya la tiene: no hace falta avisar de nuevo/)).toBeTruthy()
    // Mientras el aviso esté a la vista no se puede avisar de nuevo por descuido.
    const submit = within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)

    fireEvent.change(within(sheet).getByLabelText("¿Qué necesitas?"), { target: { value: "Ahora también pierde aceite por el retén" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "Pedir otra igual" }))
    expect(within(sheet).queryByText(/Ya pediste una OT/)).toBeNull()
    expect(within(sheet).getByText(/Vas a pedir otra OT para KA-140, además de la que ya espera \(OT-BIO-0010\)/)).toBeTruthy()
    expect((within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Avisar a mi jefatura" })).toBeNull())
    const [queued] = (await idbGetAll<QueueRequestItem>(STORE.queue)).filter((item) => item.type === "request")
    expect(queued!.payload).toMatchObject({ kind: "work_order", vehicleId: "veh-1", allowDuplicate: true })
  })

  it("F95: sin la salida «Pedir otra igual», «No pedir otra» cierra la hoja sin guardar nada", async () => {
    installServer({ online: true, catalog: { ...noOt(), workOrders: [], ownRequests: [ownRequest()] } })
    await openAndDefinePin()
    const sheet = await openSheetAndPickEquipment()
    await within(sheet).findByText(/Ya pediste una OT para KA-140/)
    fireEvent.click(within(sheet).getByRole("button", { name: "No pedir otra" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Avisar a mi jefatura" })).toBeNull())
    expect((await idbGetAll<QueueRequestItem>(STORE.queue)).filter((item) => item.type === "request")).toHaveLength(0)
  })

  it("F95: un pedido esperando de otro equipo no pone aviso en éste: se pide como siempre", async () => {
    installServer({ online: true, catalog: { ...noOt(), workOrders: [], ownRequests: [ownRequest({ vehicleId: "veh-otro", equipmentCode: "KA-999", equipmentPlate: "ZZZZ-99" })] } })
    await openAndDefinePin()
    const sheet = await openSheetAndPickEquipment()
    // El pedido esperando es de otro equipo: éste no lleva aviso.
    expect(within(sheet).queryByText(/Ya pediste una OT/)).toBeNull()
    expect((within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }) as HTMLButtonElement).disabled).toBe(false)
  })

  it("F95: un pedido que sigue en el teléfono también cuenta («por enviar»), aunque la plataforma aún no lo tenga", async () => {
    installServer({ online: true, catalog: { ...noOt(), workOrders: [] } })
    await openAndDefinePin()
    installRequestEndpoint(() => { throw new TypeError("Failed to fetch") })
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true })
    window.dispatchEvent(new Event("offline"))

    let sheet = await openSheetAndPickEquipment()
    fireEvent.change(within(sheet).getByLabelText("¿Qué necesitas?"), { target: { value: "La grúa pierde presión de aceite" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }))
    // Queda en el teléfono y a la vista en el inicio (no se espera el aviso breve: depende de la señal que mida la app en ese instante).
    await screen.findByRole("region", { name: "OT pedida" })

    sheet = await openSheetAndPickEquipment()
    expect(await within(sheet).findByText("Ya pediste una OT para KA-140 (por enviar).")).toBeTruthy()
    expect(within(sheet).getByText("«La grúa pierde presión de aceite»")).toBeTruthy()
    expect(within(sheet).getByText(/se envía sola cuando haya señal/)).toBeTruthy()
  })

  it("F95: si la plataforma contesta que ya estaba pedida, la app no crea otra fila: dice «Ya estaba pedida» con el folio de la OT", async () => {
    installServer({ online: true, catalog: { ...noOt(), workOrders: [] } })
    await openAndDefinePin()
    installRequestEndpoint((body) => json({
      ok: true, id: body.id, kind: "work_order", receivedAt: new Date(Date.now() + 60_000).toISOString(), duplicate: true, alreadyRequested: true,
      workOrderId: "ot-req-3", workOrderFolio: "OT-BIO-0003",
    }))

    const sheet = await openSheetAndPickEquipment()
    fireEvent.change(within(sheet).getByLabelText("¿Qué necesitas?"), { target: { value: "Se cortó una manguera del turbo" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "Avisar a mi jefatura" }))

    const pedidas = await screen.findByRole("region", { name: "OT pedida" })
    expect(await within(pedidas).findByText("Ya estaba pedida")).toBeTruthy()
    expect(within(pedidas).getByText("OT-BIO-0003")).toBeTruthy()
    expect(within(pedidas).getByText(/Ya habías pedido esta OT: no se creó otra/)).toBeTruthy()
    const [queued] = (await idbGetAll<QueueRequestItem>(STORE.queue)).filter((item) => item.type === "request")
    expect(queued).toMatchObject({ status: "sent", alreadyRequested: { workOrderFolio: "OT-BIO-0003" } })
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
