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
import { ownRequest, requestItem } from "@/lib/mantencion/client/__tests__/request-fixtures"
import { OT_STATUSES, OT_STATUS_TONES } from "@/lib/mantencion/work-order-states"
import { AppActionsProvider, AppDataProvider, type AppActions, type AppData } from "../app-context"
import { OT_HOME_LIMIT, OtSection } from "../ot-lists"
import { estimateDay } from "@/lib/mantencion/client/ot-time"
import { OtSheet, otNextStep } from "../ot-sheet"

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

  it("una entrega estimada ya pasada con la OT en taller dice «vencida» en el inicio y en la hoja; una futura no", () => {
    const late = workOrder({ id: "v1", folio: "OT-BIO-0009", status: "en_ejecucion", entry: { ...ENTRY, estimatedDeliveryDate: "2026-10-30" } })
    const future = workOrder({ id: "v2", folio: "OT-BIO-0010", status: "en_ejecucion", entry: { ...ENTRY, estimatedDeliveryDate: "2099-01-15" } })
    const catalogStored = stored([late, future])
    render(<OtSection views={views(catalogStored)} onOpen={() => {}} />)
    const section = screen.getByRole("region", { name: "Órdenes de trabajo" })
    expect(within(section).getByRole("button", { name: /OT-BIO-0009/ }).textContent).toContain("Entrega estimada: 30-10-2026 · vencida")
    expect(within(section).getByRole("button", { name: /OT-BIO-0010/ }).textContent).not.toContain("vencida")
    cleanup()
    renderSheet(views(catalogStored).mine.find((view) => view.ot.id === "v1") as OtView, catalogStored)
    expect(screen.getByRole("dialog").textContent).toContain("30-10-2026 · vencida")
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

  it("con muchas abiertas muestra las primeras (las más urgentes) y «Ver todas (N)» despliega el resto", () => {
    const list = Array.from({ length: 6 }, (_, i) => workOrder({ id: `m-${i}`, folio: `OT-BIO-001${i}` }))
    list[4] = workOrder({ id: "m-4", folio: "OT-BIO-0014", status: "en_ejecucion", entry: ENTRY })
    render(<OtSection views={views(stored(list))} onOpen={() => {}} limit={OT_HOME_LIMIT} />)
    const section = within(screen.getByRole("region", { name: "Órdenes de trabajo" }))
    const cards = () => section.getAllByRole("button", { name: /OT-BIO-/ })
    expect(cards()).toHaveLength(OT_HOME_LIMIT)
    // La que está en taller va primero: el orden de la lista ya es por urgencia.
    expect(cards()[0]!.textContent).toContain("OT-BIO-0014")
    const all = section.getByRole("button", { name: "Ver todas (6)" })
    expect(all.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(all)
    expect(cards()).toHaveLength(6)
    expect(section.getByRole("button", { name: "Ver menos" }).getAttribute("aria-expanded")).toBe("true")
  })

  it("si sobraría una sola, muestra todas sin «Ver todas»", () => {
    const list = Array.from({ length: OT_HOME_LIMIT + 1 }, (_, i) => workOrder({ id: `n-${i}`, folio: `OT-BIO-002${i}` }))
    render(<OtSection views={views(stored(list))} onOpen={() => {}} limit={OT_HOME_LIMIT} />)
    expect(screen.getAllByRole("button", { name: /OT-BIO-/ })).toHaveLength(OT_HOME_LIMIT + 1)
    expect(screen.queryByRole("button", { name: /Ver todas/ })).toBeNull()
  })

  it("una operación guardada sin enviar se nota en la tarjeta", () => {
    const base = stored([workOrder()])
    render(<OtSection views={views(base, [otOpItem(1, { action: "start", entry: { ...ENTRY, workshopId: null, operatorDriverId: null } })])} onOpen={() => {}} />)
    const card = screen.getByRole("button", { name: /OT-BIO-0001/ })
    expect(card.textContent).toContain("En taller")
    expect(card.textContent).toContain("Por enviar")
  })
})

describe("hoja de la OT: el paso que toca", () => {
  const done = (ot: CatalogWorkOrder) => ({ ...ot, items: ot.items.map((item) => ({ ...item, done: "si" as const })) })
  const linked = [{ id: UUID(9), folio: "MC-BIO-0003", kind: "C" as const, signedAt: "2026-10-28T16:00:00.000Z" }]
  const stepOf = (ot: CatalogWorkOrder) => otNextStep(views(stored([ot])).mine[0]!)
  const bar = () => document.querySelector(".sheet-foot")
  /** La acción principal de la barra (la `.btnp`); con el equipo en taller «Pedir repuestos» va debajo, aparte. */
  const primaryLabel = () => bar()?.querySelector(".btnp")?.textContent

  it("ingreso → trabajo → ítems → salida, con las mismas banderas que deciden qué se puede hacer", () => {
    expect(stepOf(workOrder())).toBe("start")
    expect(stepOf(workOrder({ status: "en_ejecucion", entry: ENTRY }))).toBe("record")
    expect(stepOf(workOrder({ status: "en_ejecucion", entry: ENTRY, linkedRecords: linked }))).toBe("items")
    expect(stepOf(done(workOrder({ status: "en_ejecucion", entry: ENTRY, linkedRecords: linked })))).toBe("finish")
    expect(stepOf(workOrder({ status: "trabajo_terminado", entry: ENTRY }))).toBeNull()
    expect(stepOf(workOrder({ status: "cerrada", entry: ENTRY }))).toBeNull()
  })

  it("una sola acción principal, fija al pie; el resto queda en «Más acciones» sin repetirla", () => {
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY, linkedRecords: linked })])
    renderSheet(views(base).mine[0]!, base)
    const foot = bar()
    // Con el equipo en taller, «Pedir repuestos» va a la vista, bajo la principal (F7): no se repite en «Más acciones».
    expect(Array.from(foot?.querySelectorAll("button") ?? []).map((button) => [button.textContent, button.className])).toEqual([
      ["Revisar trabajos realizados (2)", "btnp"], ["Pedir repuestos", "btns wide"],
    ])
    const more = within(screen.getByRole("region", { name: "Más acciones" }))
    expect(more.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Registrar correctiva", "Registrar preventiva", "Cambiar entrega estimada", "Registrar salida de taller", "Pedir corrección del ingreso",
    ])
    expect(screen.getAllByRole("button", { name: /^Revisar trabajos realizados/ })).toHaveLength(1)
    expect(screen.getAllByRole("button", { name: "Pedir repuestos" })).toHaveLength(1)
  })

  it("F7: con el equipo en taller «Pedir repuestos» queda bajo la acción principal en cada paso, y abre la hoja del pedido", () => {
    for (const ot of [
      workOrder({ status: "en_ejecucion", entry: ENTRY }),
      workOrder({ status: "en_ejecucion", entry: ENTRY, linkedRecords: linked }),
      workOrder({ status: "en_ejecucion", entry: ENTRY, linkedRecords: linked, items: workOrder().items.map((item) => ({ ...item, done: "si" as const })) }),
    ]) {
      const base = stored([ot])
      renderSheet(views(base).mine[0]!, base)
      const buttons = Array.from(bar()?.querySelectorAll("button") ?? [])
      expect(buttons).toHaveLength(2)
      expect(buttons[0]?.className).toBe("btnp")
      expect(buttons[1]?.textContent).toBe("Pedir repuestos")
      cleanup()
    }
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY })])
    renderSheet(views(base).mine[0]!, base)
    fireEvent.click(within(bar() as HTMLElement).getByRole("button", { name: "Pedir repuestos" }))
    expect(screen.getByRole("heading", { name: "Pedir repuestos" })).toBeTruthy()
  })

  it("F7: sin el equipo en taller la barra queda con una sola acción; asignada y de otro mecánico no cambian", () => {
    const assigned = stored([workOrder()])
    renderSheet(views(assigned).mine[0]!, assigned)
    expect(bar()?.querySelectorAll("button")).toHaveLength(1)
    cleanup()
    const other = stored([workOrder({ status: "en_ejecucion", entry: ENTRY, assignedToUserId: "u-2", assignedToName: "Luis Campos" })])
    renderSheet(views(other).mine[0]!, other)
    expect(screen.queryByRole("button", { name: "Pedir repuestos" })).toBeNull()
  })

  it("arriba lo pedido y la entrega; los demás datos van plegados en «Datos de la orden»", () => {
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY, observations: "Lo trajo el operador" })])
    renderSheet(views(base).mine[0]!, base)
    expect(screen.getByText("Reparación y mantención")).toBeTruthy()
    expect(screen.getByText("Fuga de aceite en el cárter")).toBeTruthy()
    expect(screen.getByText("30-10-2026")).toBeTruthy()
    expect(screen.queryByText("Solicitó")).toBeNull()
    expect(screen.queryByText("Lo trajo el operador")).toBeNull()
    const fold = screen.getByRole("button", { name: "Datos de la orden" })
    expect(fold.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(fold)
    expect(screen.getByText("Solicitó")).toBeTruthy()
    expect(screen.getByText("Lo trajo el operador")).toBeTruthy()
    expect(screen.getByText("Ingreso")).toBeTruthy()
  })

  it("una OT sólo de reparación ofrece sólo la correctiva, directo desde la barra", () => {
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY, maintenance: false })])
    const view = views(base).mine[0]!
    const { onRegister } = renderSheet(view, base)
    expect(primaryLabel()).toBe("Registrar correctiva")
    expect(screen.queryByRole("button", { name: "Registrar preventiva" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Registrar el trabajo" })).toBeNull()
    click("Registrar correctiva")
    expect(onRegister).toHaveBeenLastCalledWith("C", view)
  })

  it("si pide mantención y el equipo no tiene pauta, ofrece la correctiva y dice por qué no la preventiva", () => {
    const noSchedule: StoredCatalog = { ...stored([]), catalog: { ...catalog("u-1", [equipment({ scheduleId: null })]), workOrders: [workOrder({ status: "en_ejecucion", entry: ENTRY, repair: false })] } }
    renderSheet(views(noSchedule).mine[0]!, noSchedule)
    expect(primaryLabel()).toBe("Registrar correctiva")
    expect(screen.queryByRole("button", { name: "Registrar preventiva" })).toBeNull()
    expect(screen.getByText("La preventiva no está disponible: el equipo no tiene pauta.")).toBeTruthy()
  })

  it("asignada: la barra registra el ingreso y «Pedir repuestos» sigue a mano", () => {
    const base = stored([workOrder()])
    renderSheet(views(base).mine[0]!, base)
    expect(bar()?.textContent).toBe("Registrar ingreso a taller")
    expect(within(screen.getByRole("region", { name: "Más acciones" })).getByRole("button", { name: "Pedir repuestos" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Registrar salida/ })).toBeNull()
  })

  it("sin nada que hacer no hay barra y los datos de la orden se ven abiertos", () => {
    const base = stored([workOrder({ status: "trabajo_terminado", entry: ENTRY, exitAt: "2026-10-29T12:00:00.000Z" })])
    renderSheet(views(base).mine[0]!, base)
    expect(bar()).toBeNull()
    expect(screen.getByRole("button", { name: "Datos de la orden" }).getAttribute("aria-expanded")).toBe("true")
    expect(screen.queryByRole("region", { name: "Más acciones" })).toBeNull()
  })

  it("la barra sólo acompaña la vista principal: dentro de un formulario no está", () => {
    const base = stored([workOrder()])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar ingreso a taller")
    expect(bar()).toBeNull()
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

    // La entrega estimada llega con +3 días: sólo la borrada la reclama (D24).
    expect(screen.getByLabelText("Entrega estimada")).toHaveProperty("value", estimateDay(3))
    fireEvent.change(screen.getByLabelText("Entrega estimada"), { target: { value: "" } })

    click("Registrar ingreso")
    expect(await screen.findByText("Elige si es taller interno o externo.")).toBeTruthy()
    expect(screen.getByText("Ingresa la lectura del odómetro.")).toBeTruthy()
    expect(screen.getByText("Indica la entrega estimada.")).toBeTruthy()
    expect(await queued()).toHaveLength(0)

    click("Externo")
    expect(screen.getByLabelText("Taller externo")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Taller externo"), { target: { value: "w-1" } })
    // Encargado y operador son opcionales y van plegados en «Más datos».
    expect(screen.queryByLabelText("Encargado del taller · si lo sabes")).toBeNull()
    click(/^Más datos/)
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

  it("F6/D24: el ingreso se registra con la entrega estimada precargada a +3 días, sin tocar nada más que lo obligatorio", async () => {
    const base = stored([workOrder()])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar ingreso a taller")
    click("Interno")
    fireEvent.change(screen.getByLabelText("Odómetro al ingresar"), { target: { value: "40500" } })
    click("Registrar ingreso")
    await waitFor(async () => expect(await queued()).toHaveLength(1))
    expect((await queued())[0]?.payload).toMatchObject({
      action: "start", entry: { workshopKind: "interno", workshopManagerName: null, operatorDriverId: null, estimatedDeliveryDate: estimateDay(3) },
    })
  })

  it("F6/D24: «Hoy», «+3 días» y «+7 días» eligen la fecha; el elegido queda marcado y el campo sigue editable", async () => {
    const base = stored([workOrder()])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar ingreso a taller")
    const group = within(screen.getByRole("group", { name: "Atajos de plazo" }))
    const pressed = () => group.getAllByRole("button").filter((button) => button.getAttribute("aria-pressed") === "true").map((button) => button.textContent)
    expect(group.getAllByRole("button").map((button) => button.textContent)).toEqual(["Hoy", "+3 días", "+7 días"])
    expect(pressed()).toEqual(["+3 días"])
    fireEvent.click(group.getByRole("button", { name: "+7 días" }))
    expect(screen.getByLabelText("Entrega estimada")).toHaveProperty("value", estimateDay(7))
    expect(pressed()).toEqual(["+7 días"])
    fireEvent.click(group.getByRole("button", { name: "Hoy" }))
    expect(screen.getByLabelText("Entrega estimada")).toHaveProperty("value", estimateDay(0))
    expect(pressed()).toEqual(["Hoy"])
    // Una fecha escrita a mano no coincide con ningún atajo: ninguno queda marcado.
    fireEvent.change(screen.getByLabelText("Entrega estimada"), { target: { value: "2099-01-01" } })
    expect(pressed()).toEqual([])
  })

  it("F6/D24: la fecha precargada no cuenta como cambio sin guardar; elegir otra sí", () => {
    const base = stored([workOrder()])
    const onClose = vi.fn()
    const bag = actions()
    render(
      <AppDataProvider value={dataFor(base)}>
        <AppActionsProvider value={bag}>
          <OtSheet view={views(base).mine[0]!} onClose={onClose} onRegister={() => {}} />
        </AppActionsProvider>
      </AppDataProvider>,
    )
    click("Registrar ingreso a taller")
    fireEvent.click(document.querySelector(".sheetbg") as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("ítems: marca Sí/No, agrega uno del taller y guarda una sola operación", async () => {
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY })])
    renderSheet(views(base).mine[0]!, base)
    click(/Revisar trabajos realizados \(2\)/)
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
    click(/Revisar trabajos realizados/)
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
    expect(screen.getByText("Faltan revisar 2 trabajos: márcalos como hecho o no hecho")).toBeTruthy()
    expect(screen.getByText("Registra al menos una correctiva o preventiva de esta OT")).toBeTruthy()
    click("Registrar salida y avisar")
    expect(await screen.findByText(/Todavía no puedes registrar la salida: faltan revisar 2 trabajos/)).toBeTruthy()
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
    // Pide reparación y mantención, y el equipo tiene pauta: dos opciones, se elige en un paso.
    click("Registrar el trabajo")
    expect(screen.getByRole("heading", { name: "Registrar el trabajo" })).toBeTruthy()
    // Las dos opciones van al pie, con el mismo peso (ninguna es la principal).
    expect(Array.from(document.querySelectorAll(".sheet-foot button")).map((button) => [button.textContent, button.className])).toEqual([
      ["Registrar correctiva", "btns wide"], ["Registrar preventiva", "btns wide"],
    ])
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

describe("salida de taller: diagnóstico y trabajo realizado (Trinorma 2026-12)", () => {
  const linked = [{ id: UUID(9), folio: "MC-BIO-0003", kind: "C" as const, signedAt: "2026-10-28T16:00:00.000Z" }]
  /** Una correctiva de reglas v1 con los ítems ya marcados y un registro enlazado: lista para terminar. */
  const correctiva = (overrides: Partial<CatalogWorkOrder> = {}) => workOrder({
    status: "en_ejecucion", entry: ENTRY, actionType: "correctiva", closureRulesVersion: 1, maintenance: false,
    items: workOrder().items.map((item) => ({ ...item, done: "si" as const })), linkedRecords: linked, ...overrides,
  })
  const field = (label: string) => screen.getByLabelText(label) as HTMLTextAreaElement

  it("una correctiva de reglas v1 no registra la salida sin diagnóstico ni trabajo realizado, y lo dice en el formulario", async () => {
    const base = stored([correctiva()])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar salida de taller")
    expect(screen.getByText("Una correctiva no termina sin el diagnóstico y el trabajo realizado.")).toBeTruthy()
    expect(screen.getByLabelText("Diagnóstico · obligatorio")).toBeTruthy()
    expect(screen.getByLabelText("Trabajo realizado · obligatorio")).toBeTruthy()
    click("Registrar salida y avisar")
    expect(await screen.findByText("Falta el diagnóstico de la falla: escribe al menos 5 caracteres.")).toBeTruthy()
    expect(screen.getByText("Falta el trabajo realizado.")).toBeTruthy()
    expect(await queued()).toHaveLength(0)
  })

  it("con los dos escritos, la salida viaja en la cola con diagnóstico y trabajo recortados de espacios", async () => {
    const base = stored([correctiva()])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar salida de taller")
    fireEvent.change(field("Diagnóstico · obligatorio"), { target: { value: "  Manguera de aire rota  " } })
    fireEvent.change(field("Trabajo realizado · obligatorio"), { target: { value: "Cambio de manguera" } })
    click("Registrar salida y avisar")
    await waitFor(async () => expect(await queued()).toHaveLength(1))
    expect((await queued())[0]?.payload).toMatchObject({ action: "finish", diagnosis: "Manguera de aire rota", workPerformed: "Cambio de manguera" })
  })

  it("el diagnóstico con menos de 5 caracteres no pasa en una correctiva, y el trabajo vacío tampoco", async () => {
    const base = stored([correctiva()])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar salida de taller")
    fireEvent.change(field("Diagnóstico · obligatorio"), { target: { value: "abc" } })
    // Con el diagnóstico corto, la pista de arriba ya no dice «Todo listo».
    expect(screen.getByText("Una correctiva no termina sin el diagnóstico y el trabajo realizado.")).toBeTruthy()
    click("Registrar salida y avisar")
    expect(await screen.findByText("Falta el diagnóstico de la falla: escribe al menos 5 caracteres.")).toBeTruthy()
    expect(screen.getByText("Falta el trabajo realizado.")).toBeTruthy()
    expect(await queued()).toHaveLength(0)
  })

  it("prellena lo que la OT ya tiene (de una salida anterior o de la jefatura) y sólo pide lo que falta", async () => {
    const base = stored([correctiva({ diagnosis: "Fuga en el retén", lastRejection: { count: 1, reason: "Falta el trabajo", at: "2026-10-28T17:00:00.000Z" } })])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar salida de taller")
    expect(field("Diagnóstico · obligatorio").value).toBe("Fuga en el retén")
    expect(field("Trabajo realizado · obligatorio").value).toBe("")
    click("Registrar salida y avisar")
    expect(await screen.findByText("Falta el trabajo realizado.")).toBeTruthy()
    expect(screen.queryByText(/Falta el diagnóstico/)).toBeNull()
    expect(await queued()).toHaveLength(0)
  })

  it("una OT anterior a las reglas (sin versión) no exige nada: la salida va como antes, con diagnóstico y trabajo vacíos", async () => {
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY, items: correctiva().items, linkedRecords: linked })])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar salida de taller")
    expect(screen.queryByText("Una correctiva no termina sin el diagnóstico y el trabajo realizado.")).toBeNull()
    expect(screen.getByLabelText("Diagnóstico · opcional")).toBeTruthy()
    click("Registrar salida y avisar")
    await waitFor(async () => expect(await queued()).toHaveLength(1))
    expect((await queued())[0]?.payload).toMatchObject({ action: "finish", diagnosis: null, workPerformed: null })
  })

  it("en una OT de cualquier tipo, un diagnóstico escrito con menos de 5 caracteres no se guarda", async () => {
    const base = stored([workOrder({ status: "en_ejecucion", entry: ENTRY, items: correctiva().items, linkedRecords: linked })])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar salida de taller")
    fireEvent.change(field("Diagnóstico · opcional"), { target: { value: "ok" } })
    click("Registrar salida y avisar")
    expect(await screen.findByText("El diagnóstico necesita al menos 5 caracteres.")).toBeTruthy()
    expect(await queued()).toHaveLength(0)
  })

  it("si la OT no trae la falla reportada, la salida lo advierte sin bloquearse por eso", () => {
    const base = stored([correctiva({ repairDescription: null })])
    renderSheet(views(base).mine[0]!, base)
    click("Registrar salida de taller")
    expect(screen.getByText("La OT no tiene la falla reportada: jefatura la completa antes de cerrar.")).toBeTruthy()
  })
})

describe("hoja de la OT: pedir corrección del ingreso (MEC-COR-1)", () => {
  const inWorkshop = () => workOrder({ id: "ot-1", folio: "OT-BIO-0001", status: "en_ejecucion", entry: ENTRY })
  const queuedRequests = async () => (await listQueue()).filter((item) => item.type === "request")

  it("el mecánico asignado, con la OT en taller, lo pide con un motivo: se valida con el esquema del servidor y queda en la cola", async () => {
    const base = stored([inWorkshop()])
    const { bag } = renderSheet(views(base).mine[0]!, base)
    click("Pedir corrección del ingreso")
    expect(screen.getByText(/Tu jefatura corrige el ingreso a taller de la orden/)).toBeTruthy()
    // Sin motivo, o con uno demasiado corto, no se guarda y dice qué falta.
    click("Pedir corrección")
    expect(await screen.findByText("Cuenta qué hay que corregir (al menos 10 letras).")).toBeTruthy()
    expect(await queuedRequests()).toHaveLength(0)
    fireEvent.change(screen.getByLabelText("¿Qué hay que corregir?"), { target: { value: "El horómetro de ingreso era 8.120 y puse 8.210" } })
    click("Pedir corrección")
    await waitFor(async () => expect(await queuedRequests()).toHaveLength(1))
    const [item] = await queuedRequests()
    expect(item).toMatchObject({
      type: "request", authorUserId: "u-1", status: "pending", id: item!.id,
      payload: { kind: "correction", id: item!.id, target: { type: "entry", id: "ot-1" }, text: "El horómetro de ingreso era 8.120 y puse 8.210" },
      summary: { label: "OT-BIO-0001", equipmentCode: "KA-140", equipmentPlate: "SGCP-84", text: "El horómetro de ingreso era 8.120 y puse 8.210" },
    })
    expect(bag.syncNow).toHaveBeenCalled()
    expect(bag.toast).toHaveBeenCalledWith("Pedido guardado. Enviando a tu jefatura…")
  })

  it("lo que ya se pidió se dice en la hoja, en palabras, y el botón deja de ofrecerse", () => {
    const base = stored([inWorkshop()])
    const pending = requestItem(1, { vehicleId: "veh-1" })
    const correctionItem = { ...pending, payload: { kind: "correction" as const, id: pending.id, deviceId: UUID(900), appVersion: "test", createdAt: pending.createdAt, target: { type: "entry" as const, id: "ot-1" }, text: "El horómetro está mal" }, summary: { equipmentCode: "KA-140", equipmentPlate: "SGCP-84", text: "El horómetro está mal", label: "OT-BIO-0001" } }
    renderSheet(views(base, [correctionItem]).mine[0]!, base, vi.fn(), [correctionItem])
    expect(screen.getByText("Corrección pedida · Por enviar")).toBeTruthy()
    expect(screen.getByText(/Se envía solo cuando haya señal/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Pedir corrección del ingreso" })).toBeNull()
  })

  it("cuando la plataforma ya lo tiene dice «Corrección pedida» con la hora; resuelto por la jefatura vuelve a poder pedirse", () => {
    const base = stored([inWorkshop()])
    const asked = ownRequest({ id: UUID(1500), kind: "correction", createdAt: "2026-10-28T11:30:00.000Z", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0001", target: { type: "entry", id: "ot-1" } })
    const withRequest: StoredCatalog = { ...base, catalog: { ...base.catalog, ownRequests: [asked] } }
    renderSheet(views(withRequest).mine[0]!, withRequest)
    expect(screen.getByText(/^Corrección pedida · /)).toBeTruthy()
    expect(screen.getByText(/Tu jefatura ya lo sabe y lo revisa/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Pedir corrección del ingreso" })).toBeNull()
    cleanup()
    // La jefatura corrigió el ingreso: el catálogo ya no trae el pedido y se puede pedir otra corrección.
    renderSheet(views(base).mine[0]!, base)
    expect(screen.getByRole("button", { name: "Pedir corrección del ingreso" })).toBeTruthy()
  })

  it("no se ofrece antes del ingreso ni cuando la OT ya salió de taller", () => {
    for (const order of [workOrder({ status: "asignada" }), workOrder({ status: "trabajo_terminado", entry: ENTRY }), workOrder({ status: "cerrada", entry: ENTRY })]) {
      const base = stored([order])
      renderSheet(views(base).mine[0]!, base)
      expect(screen.queryByRole("button", { name: "Pedir corrección del ingreso" })).toBeNull()
      cleanup()
    }
  })
})
