// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ENTRY, UUID, account, catalog, equipment, freshDb, otOpItem, workOrder } from "@/lib/mantencion/client/__tests__/fixtures"
import { buildRows } from "@/lib/mantencion/client/fleet-view"
import { buildOtViews, type OtView } from "@/lib/mantencion/client/ot-model"
import { listQueue } from "@/lib/mantencion/client/queue"
import type { QueueItem, QueueWorkOrderItem, StoredCatalog } from "@/lib/mantencion/client/types"
import type { CatalogWorkOrder } from "@/lib/mantencion/contracts"
import { OT_STATUSES, OT_STATUS_TONES } from "@/lib/mantencion/work-order-states"
import { AppActionsProvider, AppDataProvider, type AppActions, type AppData } from "../app-context"
import { OtSection } from "../ot-lists"
import { OtSheet } from "../ot-sheet"

const USER = { id: "u-1", name: "Javier Roa" }
const actions = (): AppActions => ({ syncNow: vi.fn(), refreshCatalog: vi.fn(async () => "unchanged" as const), toast: vi.fn() })

function stored(workOrders: CatalogWorkOrder[]): StoredCatalog {
  return {
    userId: "u-1", etag: '"v1"', fetchedAt: "2026-10-28T12:00:00.000Z",
    catalog: { ...catalog("u-1", [equipment()]), workOrders }, others: null,
  }
}

function dataFor(catalogStored: StoredCatalog, queue: QueueItem[] = []): AppData {
  return {
    deviceId: UUID(900), appVersion: "test", account: account("u-1"), accounts: [account("u-1")], stored: catalogStored,
    rows: buildRows(catalogStored, queue), queue, online: true, now: Date.now(),
  }
}

function views(catalogStored: StoredCatalog, queue: QueueItem[] = []) {
  return buildOtViews(catalogStored.catalog, queue, USER)
}

function renderSheet(view: OtView, catalogStored: StoredCatalog, onRegister = vi.fn(), queue: QueueItem[] = []) {
  const bag = actions()
  render(
    <AppDataProvider value={dataFor(catalogStored, queue)}>
      <AppActionsProvider value={bag}>
        <OtSheet view={view} onClose={() => {}} onRegister={onRegister} />
      </AppActionsProvider>
    </AppDataProvider>,
  )
  return { bag, onRegister }
}

const queued = async () => (await listQueue()).filter((item): item is QueueWorkOrderItem => item.type === "ot")
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))

beforeEach(async () => {
  await freshDb()
  document.body.innerHTML = '<div id="mant-content"></div><div id="mant-modals"></div>'
})
afterEach(cleanup)

describe("inicio: «Órdenes de trabajo»", () => {
  it("lista Mis OT con folio, equipo, estado, entrega estimada y la marca «Devuelta» con su motivo", () => {
    const returned = workOrder({ id: "a", folio: "OT-BIO-0007", status: "en_ejecucion", entry: ENTRY, lastRejection: { count: 1, reason: "Falta apretar la manguera", at: "2026-10-28T17:00:00.000Z" } })
    const plain = workOrder({ id: "b", folio: "OT-BIO-0008" })
    render(<OtSection views={views(stored([returned, plain]))} onOpen={() => {}} />)
    const section = screen.getByRole("region", { name: "Órdenes de trabajo" })
    const devuelta = within(section).getByRole("button", { name: /OT-BIO-0007/ })
    expect(devuelta.textContent).toContain("KA-140 · SGCP-84")
    expect(devuelta.textContent).toContain("En taller")
    expect(devuelta.textContent).toContain("Entrega estimada: 30-10-2026")
    expect(devuelta.textContent).toContain("Devuelta: Falta apretar la manguera")
    expect(within(section).getByRole("button", { name: /OT-BIO-0008/ }).textContent).toContain("Asignada")
  })

  it("cada estado lleva el tono de jefatura (OT_STATUS_TONES) como clase .dtag.t-<tono>", () => {
    const list = OT_STATUSES.map((status, index) => workOrder({ id: `tono-${index}`, folio: `OT-TONO-${index}`, status }))
    const { container } = render(<OtSection views={views(stored(list))} onOpen={() => {}} />)
    // Las cerradas (cerrada, anulada) van en un «Fold» que monta sus tarjetas sólo al abrirse.
    fireEvent.click(screen.getByRole("button", { name: /Cerradas recientes/ }))
    const cards = Array.from(container.querySelectorAll("button.duerow"))
    OT_STATUSES.forEach((status, index) => {
      const card = cards.find((element) => element.textContent?.includes(`OT-TONO-${index}`))
      expect(card?.querySelector(".dtag")?.className, status).toBe(`dtag t-${OT_STATUS_TONES[status]}`)
    })
  })

  it("sin «OT disponibles»: el mecánico no toma OT; una asignada de otra faena lleva un aviso suave", () => {
    const outside = workOrder({ id: "c", folio: "OT-CHO-0002", outOfWorksite: true, worksiteName: "Cholguan" })
    render(<OtSection views={views(stored([outside]))} onOpen={() => {}} />)
    expect(screen.queryByRole("button", { name: /OT disponibles/ })).toBeNull()
    expect(screen.getByRole("button", { name: /OT-CHO-0002/ }).textContent).toContain("Equipo de otra faena · Cholguan")
  })

  it("sin OT en el catálogo (o con un catálogo anterior a las OT) la sección no ocupa lugar", () => {
    const { container } = render(<OtSection views={views({ ...stored([]), catalog: catalog() })} onOpen={() => {}} />)
    expect(container.innerHTML).toBe("")
  })

  it("una operación guardada sin enviar se nota en la tarjeta", () => {
    const base = stored([workOrder()])
    render(<OtSection views={views(base, [otOpItem(1, { action: "start", entry: { ...ENTRY, workshopId: null, operatorDriverId: null } })])} onOpen={() => {}} />)
    const card = screen.getByRole("button", { name: /OT-BIO-0001/ })
    expect(card.textContent).toContain("En taller")
    expect(card.textContent).toContain("Por enviar")
  })
})

describe("hoja de la OT", () => {
  it("no ofrece «Tomar esta OT»: las OT las asigna la jefatura", () => {
    const base = stored([workOrder()])
    renderSheet(views(base).mine[0]!, base)
    expect(screen.queryByRole("button", { name: "Tomar esta OT" })).toBeNull()
  })

  it("registrar el ingreso: pide lo que falta con su motivo y luego guarda el ingreso completo", async () => {
    const base = stored([workOrder()])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar ingreso a taller")
    expect(screen.getByRole("heading", { name: "Ingreso a taller" })).toBeTruthy()

    click("Registrar ingreso")
    expect(await screen.findByText("Elige si es taller interno o externo.")).toBeTruthy()
    expect(screen.getByText("Ingresa la lectura del odómetro.")).toBeTruthy()
    expect(screen.getByText("Indica la entrega estimada.")).toBeTruthy()
    expect(await queued()).toHaveLength(0)

    click("Externo")
    expect(screen.getByLabelText("Taller externo")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Taller externo"), { target: { value: "w-1" } })
    fireEvent.change(screen.getByLabelText("Encargado del taller · si lo sabes"), { target: { value: "Pedro Silva" } })
    fireEvent.change(screen.getByLabelText("Operador · quien trae el equipo"), { target: { value: "d-1" } })
    // Una lectura menor que la última conocida (40.312 km) no pasa.
    fireEvent.change(screen.getByLabelText("Odómetro al ingresar"), { target: { value: "39000" } })
    fireEvent.change(screen.getByLabelText("Entrega estimada"), { target: { value: "2099-01-01" } })
    click("Registrar ingreso")
    expect(await screen.findByText(/Es menor que la lectura de 40\.312 km/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText("Odómetro al ingresar"), { target: { value: "40500" } })
    expect(screen.getByLabelText("Odómetro al ingresar")).toHaveProperty("value", "40.500")
    click("Registrar ingreso")
    await waitFor(async () => expect(await queued()).toHaveLength(1))
    const [op] = await queued()
    expect(op?.payload).toMatchObject({
      action: "start",
      entry: { workshopKind: "externo", workshopId: "w-1", workshopManagerName: "Pedro Silva", operatorDriverId: "d-1", operatorName: null, odometer: 40_500, hourmeter: null, estimatedDeliveryDate: "2099-01-01" },
    })
  })

  it("ítems: marca Sí/No, agrega uno del taller y guarda una sola operación", async () => {
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY })])
    renderSheet(views(base).mine[0]!, base)
    click(/Marcar ítems Sí \/ No \(2\)/)
    const first = screen.getByRole("group", { name: "Cambiar manguera de freno" })
    fireEvent.click(within(first).getByRole("button", { name: "Sí" }))
    const second = screen.getByRole("group", { name: "Cambio de aceite" })
    fireEvent.click(within(second).getByRole("button", { name: "No" }))
    fireEvent.change(screen.getByLabelText("Motivo de «Cambio de aceite» (opcional)"), { target: { value: "no había aceite" } })
    fireEvent.change(screen.getByLabelText("Agregar ítem a «Mantenciones solicitadas o asignadas en taller»"), { target: { value: "Revisar luces" } })
    click("Agregar a «Mantenciones solicitadas o asignadas en taller»")
    expect(screen.getByText("Revisar luces")).toBeTruthy()
    click("Guardar marcas")
    await waitFor(async () => expect(await queued()).toHaveLength(1))
    const [op] = await queued()
    expect(op?.payload).toMatchObject({
      action: "items",
      marks: [{ itemId: "it-1", done: "si", note: null }, { itemId: "it-2", done: "no", note: "no había aceite" }],
      added: [{ kind: "mantencion", description: "Revisar luces" }],
    })
  })

  it("el tope de 12 ítems por lista se respeta al agregar", () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, kind: "mantencion" as const, origin: "solicitud" as const, description: `Ítem ${i + 1}`, done: null, note: null }))
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY, items })])
    renderSheet(views(base).mine[0]!, base)
    click(/Marcar ítems Sí \/ No/)
    expect(screen.getByText("Llegaste al máximo de 12 ítems en esta lista.")).toBeTruthy()
  })

  it("cambiar la entrega estimada exige un motivo y una fecha distinta", async () => {
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY })])
    renderSheet(views(base).mine[0]!, base)
    click("Cambiar entrega estimada")
    click("Guardar fecha")
    expect(await screen.findByText("Elige una fecha distinta a la actual.")).toBeTruthy()
    expect(screen.getByText("Cuenta por qué cambia la fecha (al menos 10 caracteres).")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Nueva entrega estimada"), { target: { value: "2026-11-05" } })
    // Mismo umbral que el servidor y la web (REASON_MIN_LENGTH): ocho caracteres no alcanzan.
    fireEvent.change(screen.getByLabelText("Motivo del cambio"), { target: { value: "Repuesto" } })
    click("Guardar fecha")
    expect(await screen.findByText("Cuenta por qué cambia la fecha (al menos 10 caracteres).")).toBeTruthy()
    expect(await queued()).toHaveLength(0)
    fireEvent.change(screen.getByLabelText("Motivo del cambio"), { target: { value: "Espera un repuesto" } })
    click("Guardar fecha")
    await waitFor(async () => expect(await queued()).toHaveLength(1))
    expect((await queued())[0]?.payload).toMatchObject({ action: "estimate", estimatedDeliveryDate: "2026-11-05", reason: "Espera un repuesto" })
  })

  it("registrar la salida dice qué falta; con todo listo la guarda con fecha y hora", async () => {
    const blocked = stored([workOrder({ status: "en_ejecucion", entry: ENTRY })])
    const first = renderSheet(views(blocked).mine[0]!, blocked)
    click("Registrar salida de taller")
    expect(screen.getByText("Faltan 2 ítems por marcar con Sí o No")).toBeTruthy()
    expect(screen.getByText("Registra al menos una correctiva o preventiva de esta OT")).toBeTruthy()
    click("Registrar salida y avisar")
    expect(await screen.findByText(/Todavía no puedes registrar la salida: faltan 2 ítems por marcar/)).toBeTruthy()
    expect(await queued()).toHaveLength(0)
    expect(first.bag.syncNow).not.toHaveBeenCalled()
    cleanup()

    const ready = stored([workOrder({
      status: "en_ejecucion", entry: ENTRY, items: workOrder().items.map((item) => ({ ...item, done: "si" as const })),
      linkedRecords: [{ id: UUID(9), folio: "MC-BIO-0003", kind: "C", signedAt: "2026-10-28T16:00:00.000Z" }],
    })])
    renderSheet(views(ready).mine[0]!, ready)
    expect(screen.getByText("MC-BIO-0003", { exact: false })).toBeTruthy()
    click("Registrar salida de taller")
    expect(screen.getByText("Todo listo: ítems marcados y trabajo registrado.")).toBeTruthy()
    click("Registrar salida y avisar")
    await waitFor(async () => expect(await queued()).toHaveLength(1))
    expect((await queued())[0]?.payload).toMatchObject({ action: "finish", note: null })
  })

  it("«Registrar correctiva» y «Registrar preventiva» arrancan el flujo desde la OT", () => {
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY })])
    const view = views(base).mine[0]!
    const { onRegister } = renderSheet(view, base)
    click("Registrar correctiva")
    expect(onRegister).toHaveBeenLastCalledWith("C", view)
    click("Registrar preventiva")
    expect(onRegister).toHaveBeenLastCalledWith("P", view)
  })

  it("una OT devuelta muestra el motivo; una operación rechazada se explica y se puede descartar", async () => {
    const returned = workOrder({ status: "en_ejecucion", entry: ENTRY, lastRejection: { count: 1, reason: "Falta apretar la manguera", at: "2026-10-28T17:00:00.000Z" } })
    const base = stored([returned])
    const rejected = { ...otOpItem(1, { action: "items", marks: [{ itemId: "it-1", done: "si", note: null }], added: [] }), status: "rejected" as const, lastError: "La OT ya no está en ejecución." }
    renderSheet(views(base, [rejected]).mine[0]!, base, vi.fn(), [rejected])
    expect(screen.getByText("Devuelta: Falta apretar la manguera")).toBeTruthy()
    expect(screen.getByText("Rechazado: Marcas de ítems")).toBeTruthy()
    expect(screen.getByText("La OT ya no está en ejecución.")).toBeTruthy()
  })

  it("una OT por recibir no ofrece acciones de trabajo, sólo cerrar", () => {
    const base = stored([workOrder({ status: "trabajo_terminado", entry: ENTRY, exitAt: "2026-10-29T12:00:00.000Z" })])
    renderSheet(views(base).mine[0]!, base)
    expect(screen.queryByRole("button", { name: "Registrar correctiva" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Registrar salida/ })).toBeNull()
    expect(screen.getAllByRole("button", { name: "Cerrar" }).length).toBeGreaterThan(0)
    expect(screen.getByText("Salida de taller")).toBeTruthy()
  })
})
