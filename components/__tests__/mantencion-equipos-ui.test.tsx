// @vitest-environment jsdom
import * as React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

/*
 * Humo de las pantallas de equipos de jefatura en jsdom: lo que ni el tipado ni la base de datos detectan
 * (hooks mal usados, estados controlados que no responden, nombres accesibles que las E2E buscan). Las acciones
 * de servidor están simuladas: aquí se prueba la interfaz, no el servicio.
 * Dividido de mantencion-jefatura-ui.test.tsx (P1c, 2026-11-29): las aserciones no cambian.
 */

// La consulta de calce de «Nuevo equipo» (UI-EQ-1) es una acción de servidor: aquí se simula la respuesta de la flota.
const calce = vi.hoisted(() => ({ fleetCalceAction: vi.fn() }))
vi.mock("@/app/(app)/mantencion/equipos/actions", () => calce)
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
// «Crear OT» de la fila monta el formulario de nueva OT: su acción de servidor y el router se simulan.
vi.mock("@/app/(app)/mantencion/ot/actions", () => ({ createWorkOrderAction: vi.fn() }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
}))
// Radix Select (tipo y faena del formulario) necesita estas funciones, que jsdom no trae.
Element.prototype.scrollIntoView = function scrollIntoView() {}
Element.prototype.hasPointerCapture = () => false
Element.prototype.releasePointerCapture = () => {}

const { EquipmentTable } = await import("@/components/mantencion/jefatura/equipos/equipment-table")
const { ShellHeaderProvider, useSafeShellHeader } = await import("@/components/layout/header-context")

import type { EquipmentListRow } from "@/lib/services/mantencion/equipment-list"
import type { EquipmentOrderActions } from "@/components/mantencion/jefatura/equipos/equipment-table"

beforeEach(() => { vi.clearAllMocks() })

function Search({ query }: { query: string }) {
  const { setSearchQuery } = useSafeShellHeader()
  React.useEffect(() => setSearchQuery(query), [query, setSearchQuery])
  return null
}

function equipmentRow(index: number, overrides: Partial<EquipmentListRow> = {}): EquipmentListRow {
  return {
    id: `v${index}`, code: `KA-${String(index).padStart(3, "0")}`, plate: `PL-${index}`, showPlate: true, noPlate: false,
    typeName: "Camión", brandName: "Scania", model: "R450", year: 2021, worksiteName: index % 2 ? "Arauco" : "Teno",
    scheduleName: "Camiones y tractos", hasSchedule: true, unit: "km", state: "al_dia", stateOrder: 2, reading: 12000, readingDate: "2026-10-01",
    nextReading: 20000, remaining: 8000, urgency: 0.8, nextIntervalValue: 20000, inWorkshop: false, workshopDays: null, workshopStale: false,
    gpsState: null, gpsReading: null, gpsReadingDate: null, gpsNextReading: null, gpsRemaining: null,
    ...overrides,
  }
}

describe("EquipmentTable", () => {
  const rows = Array.from({ length: 120 }, (_, index) => equipmentRow(index + 1))

  it("muestra 50, y «Mostrar 50 más» agranda la ventana sobre la lista", () => {
    render(<EquipmentTable rows={rows} canManage filtered={false} />)
    expect(screen.getByText("Mostrando 50 de 120 equipos")).toBeDefined()
    fireEvent.click(screen.getByRole("button", { name: "Mostrar 50 más" }))
    expect(screen.getByText("Mostrando 100 de 120 equipos")).toBeDefined()
    fireEvent.click(screen.getByRole("button", { name: "Mostrar 20 más" }))
    expect(screen.queryByRole("button", { name: /Mostrar .* más/ })).toBeNull()
  })

  it("los encabezados ordenables anuncian su orden y el tercer clic vuelve al orden por estado", () => {
    render(<EquipmentTable rows={rows.slice(0, 5)} canManage filtered={false} />)
    const header = screen.getByRole("columnheader", { name: /Faena/ })
    const button = () => within(header).getByRole("button")
    fireEvent.click(button())
    expect(header.getAttribute("aria-sort")).toBe("ascending")
    fireEvent.click(button())
    expect(header.getAttribute("aria-sort")).toBe("descending")
    fireEvent.click(button())
    expect(header.getAttribute("aria-sort")).toBeNull()
  })

  it("la búsqueda de la cabecera ya no filtra la lista: Equipos busca en la página con `?q=` (2026-12-01)", async () => {
    render(
      <ShellHeaderProvider>
        <Search query="ka-007" />
        <EquipmentTable rows={rows} canManage filtered={false} />
      </ShellHeaderProvider>,
    )
    // El servidor filtra por `?q=`; la tabla muestra lo que recibe, sin volver a filtrar por la cabecera.
    await waitFor(() => expect(screen.getByRole("link", { name: "KA-007" })).toBeDefined())
    expect(screen.getAllByRole("link", { name: /^KA-0/ }).length).toBeGreaterThan(1)
  })

  it("el estado va con texto y el equipo sin patente lo dice", () => {
    render(<EquipmentTable rows={[equipmentRow(1, { state: "vencida", stateOrder: 0, noPlate: true, showPlate: false })]} canManage filtered={false} />)
    const row = screen.getByRole("row", { name: /KA-001/ })
    expect(within(row).getByText("Vencida")).toBeDefined()
    expect(within(row).getByText(/Sin patente/)).toBeDefined()
    expect(within(row).queryByText(/En taller/)).toBeNull()
  })

  it("un equipo en taller lleva «En taller · N días» junto a su estado de pauta, y «Sin actualizar» sólo si lo está", () => {
    render(<EquipmentTable rows={[
      equipmentRow(1, { state: "al_dia", inWorkshop: true, workshopDays: 15, workshopStale: true }),
      equipmentRow(2, { state: "proxima", stateOrder: 1, inWorkshop: true, workshopDays: 1, workshopStale: false }),
    ]} canManage filtered={false} />)
    const stale = screen.getByRole("row", { name: /KA-001/ })
    expect(within(stale).getByText("En taller · 15 días")).toBeDefined()
    expect(within(stale).getByText("Al día")).toBeDefined()
    expect(within(stale).getByText("Sin actualizar").className).toContain("signal-ink")
    const fresh = screen.getByRole("row", { name: /KA-002/ })
    expect(within(fresh).getByText("En taller · 1 día")).toBeDefined()
    expect(within(fresh).queryByText("Sin actualizar")).toBeNull()
  })

  it("el equipo se nombra como en el resto del área: código y, debajo, «Tipo · patente»", () => {
    render(<EquipmentTable rows={[equipmentRow(1)]} canManage filtered={false} />)
    const row = screen.getByRole("row", { name: /KA-001/ })
    expect(within(row).getByRole("link", { name: "KA-001" }).getAttribute("href")).toBe("/flota/v1/mantencion")
    expect(within(row).getByText("Camión · PL-1")).toBeDefined()
  })

  it("la columna de la pauta se llama «Estado de mantención» (el mismo rótulo que el filtro y el Excel) y «Estimación GPS» explica de dónde sale", () => {
    render(<EquipmentTable rows={[equipmentRow(1, { gpsState: "proxima", gpsRemaining: 300 })]} canManage filtered={false} />)
    expect(screen.getByRole("columnheader", { name: "Estado de mantención" })).toBeDefined()
    expect(screen.queryByRole("columnheader", { name: /^Estado$/ })).toBeNull()
    expect(screen.getByRole("columnheader", { name: "Estimación GPS" })).toBeDefined()
  })

  it("con el dato GPS en menos de una de cada cinco filas la columna no se dibuja y la estimación va junto al estado (UIUX-108)", () => {
    const many = Array.from({ length: 50 }, (_, index) => equipmentRow(index + 1, index < 2 ? { gpsState: "proxima" } : {}))
    const { unmount } = render(<EquipmentTable rows={many} canManage filtered={false} />)
    expect(screen.queryByRole("columnheader", { name: "Estimación GPS" })).toBeNull()
    const table = screen.getByRole("table")
    expect(within(table).getAllByText(/^GPS: /).length).toBe(2)
    unmount()
    const half = [equipmentRow(1, { gpsState: "proxima" }), equipmentRow(2), equipmentRow(3), equipmentRow(4)]
    render(<EquipmentTable rows={half} canManage filtered={false} />)
    expect(screen.getByRole("columnheader", { name: "Estimación GPS" })).toBeDefined()
  })

  it("«Estimación GPS» no se dibuja cuando ninguna fila de la lista tiene el dato (una columna de «—» no informa)", () => {
    const { unmount } = render(<EquipmentTable rows={[equipmentRow(1), equipmentRow(2)]} canManage filtered={false} />)
    expect(screen.queryByRole("columnheader", { name: "Estimación GPS" })).toBeNull()
    unmount()
    render(<EquipmentTable rows={[equipmentRow(1, { gpsState: "proxima" })]} canManage canViewGps={false} filtered={false} />)
    expect(screen.queryByRole("columnheader", { name: "Estimación GPS" })).toBeNull()
  })
})

describe("EquipmentTable: la OT desde la fila (crítica de UI 2026-12-01, P1)", () => {
  const option = (index: number) => ({
    id: `v${index}`, code: `KA-${String(index).padStart(3, "0")}`, plate: `PL-${index}`, typeName: "Camión", worksiteId: "w1", worksiteName: "Arauco", unit: "km" as const,
    drawingKey: null, tracked: false,
  })
  const orderActions: EquipmentOrderActions = {
    // KA-004 no está entre los equipos que admiten una OT (inactivo o fuera del alcance de quien crea).
    newOrder: { equipment: [option(1), option(2), option(3)], mechanics: [], worksites: [], today: "2026-12-01", defaultRequesterName: "Jefa de prueba" },
    openByVehicle: { v2: { id: "ot-9", folio: "OT-CHO-0015", count: 2 } },
  }
  const rows = [
    equipmentRow(1, { state: "vencida", stateOrder: 0 }),
    equipmentRow(2, { state: "proxima", stateOrder: 1 }),
    equipmentRow(3, { state: "al_dia", stateOrder: 2 }),
    equipmentRow(4, { state: "vencida", stateOrder: 0 }),
  ]
  const rowOf = (code: string) => screen.getByRole("row", { name: new RegExp(code) })

  it("vencida o próxima: «Crear OT», o «Ver OT-XXX» si ya tiene una abierta; al día o sin OT posible, nada", () => {
    render(<EquipmentTable rows={rows} canManage filtered={false} orderActions={orderActions} />)
    expect(screen.getByRole("columnheader", { name: "Acciones" })).toBeDefined()
    expect(within(rowOf("KA-001")).getByRole("button", { name: /Crear OT/ })).toBeDefined()
    const open = within(rowOf("KA-002")).getByRole("link", { name: /Ver OT-CHO-0015/ })
    expect(open.getAttribute("href")).toBe("/mantencion/ot/ot-9")
    expect(within(rowOf("KA-002")).queryByRole("button", { name: /Crear OT/ })).toBeNull()
    expect(within(rowOf("KA-003")).queryByRole("button", { name: /Crear OT/ })).toBeNull()
    expect(within(rowOf("KA-004")).queryByRole("button", { name: /Crear OT/ })).toBeNull()
  })

  it("sin permiso de crear (sin `orderActions`) no hay acción ni columna", () => {
    render(<EquipmentTable rows={rows} canManage filtered={false} />)
    expect(screen.queryByRole("columnheader", { name: "Acciones" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Crear OT/ })).toBeNull()
    expect(screen.queryByRole("link", { name: /Ver OT/ })).toBeNull()
  })

  it("«Crear OT» abre el formulario de nueva orden con el equipo de la fila ya elegido", async () => {
    render(<EquipmentTable rows={rows} canManage filtered={false} orderActions={orderActions} />)
    await act(async () => { fireEvent.click(within(rowOf("KA-001")).getByRole("button", { name: /Crear OT/ })) })
    const dialog = await screen.findByRole("dialog", { name: "Nueva orden de trabajo" })
    expect((within(dialog).getByLabelText(/^Equipo/) as HTMLInputElement).value).toContain("KA-001")
  })

  it("sin equipos pero con vehículos en la flota, el llamado principal es incorporarlos", () => {
    render(<EquipmentTable rows={[]} canManage filtered={false} pendingFleet={89} />)
    expect(screen.getByRole("link", { name: "Incorporar los 89 vehículos de la flota" }).getAttribute("href")).toBe("/mantencion/equipos/incorporar")
    expect(screen.getByRole("link", { name: "Nuevo equipo" })).toBeDefined()
    expect(screen.getByRole("link", { name: "Importar desde Excel" })).toBeDefined()
  })

  it("la marca no se repite cuando el modelo ya la trae", () => {
    render(<EquipmentTable rows={[
      equipmentRow(1, { brandName: "Ford Cargo", model: "Ford Cargo 5032 E", year: 2011 }),
      equipmentRow(2, { brandName: "Scania", model: "R450", year: 2021 }),
    ]} canManage filtered={false} />)
    expect(screen.getByText("Ford Cargo 5032 E · 2011")).toBeDefined()
    expect(screen.getByText("Scania R450 · 2021")).toBeDefined()
  })

  it("sin equipos ofrece cómo llenar la lista; con filtros ofrece quitarlos", () => {
    const { unmount } = render(<EquipmentTable rows={[]} canManage filtered={false} />)
    expect(screen.getByRole("link", { name: "Nuevo equipo" }).getAttribute("href")).toBe("/mantencion/equipos/nuevo")
    expect(screen.getByRole("link", { name: "Importar desde Excel" }).getAttribute("href")).toBe("/mantencion/equipos/importar")
    unmount()
    render(<EquipmentTable rows={[]} canManage filtered />)
    expect(screen.getByRole("link", { name: "Quitar los filtros" }).getAttribute("href")).toBe("/mantencion/equipos")
  })
})

const { EquipmentForm } = await import("@/components/mantencion/jefatura/equipos/equipment-form")
import { EMPTY_EQUIPMENT_VALUES, type EquipmentFormCatalogs, type EquipmentFormValues } from "@/components/mantencion/jefatura/equipos/equipment-form-types"

const CATALOGS: EquipmentFormCatalogs = {
  types: [{ id: "t-km", name: "Camión", unit: "km" }, { id: "t-h", name: "Excavadora", unit: "h" }],
  brands: [{ id: "b1", name: "Scania" }],
  worksites: [{ id: "w1", name: "Arauco" }],
  schedules: [{ id: "s-km", name: "Camiones y tractos", unit: "km", intervalCount: 5 }, { id: "s-h", name: "Maquinaria", unit: "h", intervalCount: 4 }],
}

describe("EquipmentForm", () => {
  const values = (overrides: Partial<EquipmentFormValues> = {}): EquipmentFormValues => ({ ...EMPTY_EQUIPMENT_VALUES, ...overrides })
  const renderForm = (overrides: Partial<EquipmentFormValues> = {}, props: Partial<React.ComponentProps<typeof EquipmentForm>> = {}) => {
    const action = vi.fn(async () => ({ ok: false } as { ok: boolean }))
    render(<EquipmentForm action={action} catalogs={CATALOGS} initial={values(overrides)} submitLabel="Crear equipo" cancelHref="/mantencion/equipos" {...props} />)
    return action
  }

  it("expone cada campo con su nombre accesible y las listas cerradas", () => {
    renderForm()
    for (const label of ["Código interno", "Patente", "Modelo", "Año"]) expect(screen.getByLabelText(new RegExp(`^${label}`))).toBeDefined()
    for (const label of ["Tipo de equipo", "Marca", "Faena", "Pauta de mantención"]) expect(screen.getByRole("combobox", { name: new RegExp(`^${label}`) })).toBeDefined()
    expect(screen.getByRole("button", { name: "Crear equipo" })).toBeDefined()
    expect(screen.getByRole("link", { name: "Cancelar" }).getAttribute("href")).toBe("/mantencion/equipos")
    // En el alta no hay estado del equipo.
    expect(screen.queryByRole("radio", { name: "Dado de baja" })).toBeNull()
  })

  it("«Sin patente» deshabilita la patente y envía la marca", () => {
    const { container } = render(<EquipmentForm action={vi.fn(async () => ({ ok: false }))} catalogs={CATALOGS} initial={values({ code: "TO-37", noPlate: true })} submitLabel="Crear equipo" />)
    expect((screen.getByLabelText("Patente", { exact: true }) as HTMLInputElement).disabled).toBe(true)
    expect(container.querySelector('input[name="noPlate"]')?.getAttribute("value")).toBe("1")
    expect((screen.getByLabelText("Sin patente", { exact: true }) as HTMLInputElement).checked).toBe(true)
  })

  it("no ofrece «Nueva faena…» ni el campo del nombre, y la pauta sólo se ofrece del mismo tipo de unidad", () => {
    renderForm({ equipmentTypeId: "t-h" })
    expect(screen.queryByLabelText("Nombre de la faena nueva", { exact: true })).toBeNull()
    expect(screen.queryByText("Nueva faena…")).toBeNull()
    expect(screen.getByText(/Sólo aparecen pautas en horas/)).toBeDefined()
  })

  it("una pauta elegida de otra unidad se suelta cuando el tipo ya no la admite", async () => {
    const { container } = render(<EquipmentForm action={vi.fn(async () => ({ ok: false }))} catalogs={CATALOGS} initial={values({ equipmentTypeId: "t-h", scheduleId: "s-km" })} submitLabel="Crear equipo" />)
    await waitFor(() => expect(container.querySelector('input[name="scheduleId"]')?.getAttribute("value")).toBe(""))
  })

  it("envía los campos con los nombres que lee la acción", async () => {
    const action = renderForm({ code: "KA-1", plate: "BCDF-12", equipmentTypeId: "t-km", brandId: "b1", worksiteId: "w1", model: "R450" })
    await act(async () => { fireEvent.submit(screen.getByRole("button", { name: "Crear equipo" }).closest("form")!) })
    expect(action).toHaveBeenCalledTimes(1)
    const data = (action.mock.calls[0] as unknown as [unknown, FormData])[1]
    const sent = Object.fromEntries([...data.entries()].filter(([, value]) => typeof value === "string"))
    expect(sent).toMatchObject({ code: "KA-1", plate: "BCDF-12", equipmentTypeId: "t-km", brandId: "b1", worksiteId: "w1", model: "R450", scheduleId: "" })
    // Es sólo el alta: un equipo que ya existe se edita en «Editar vehículo» y «Editar mantención».
    expect(sent).not.toHaveProperty("vehicleId")
    expect(sent).not.toHaveProperty("status")
  })
})

describe("UI-EQ-1: el aviso de calce y los campos de la flota bloqueados en «Nuevo equipo»", () => {
  const blank = (): EquipmentFormValues => ({ ...EMPTY_EQUIPMENT_VALUES })
  const renderCalce = () => {
    const action = vi.fn(async () => ({ ok: false } as { ok: boolean }))
    render(<EquipmentForm action={action} catalogs={CATALOGS} initial={blank()} submitLabel="Crear equipo" cancelHref="/mantencion/equipos" />)
    return action
  }
  const match = (overrides: Partial<{ conflicts: string[]; canTransfer: boolean }> = {}) => ({
    kind: "match" as const,
    canTransfer: overrides.canTransfer ?? true,
    match: {
      vehicleId: "veh-115", code: "KA-115", plate: "BCDF-12", noPlate: false, equipmentTypeId: "t-km", typeName: "Camión",
      worksiteId: "w1", worksiteName: "Arauco", model: "FH 460", year: 2019, conflicts: overrides.conflicts ?? [],
    },
  })
  /** Escribe el código y sale del campo: es lo que dispara la consulta. */
  async function typeCodeAndLeave(code: string) {
    fireEvent.change(screen.getByLabelText(/^Código interno/), { target: { value: code } })
    await act(async () => { fireEvent.blur(screen.getByLabelText(/^Código interno/)) })
  }

  it("un código que calza en todo muestra el aviso, bloquea identidad y faena con los datos de la flota, y envía esos datos", async () => {
    calce.fleetCalceAction.mockResolvedValue(match())
    const action = renderCalce()
    await typeCodeAndLeave("KA-115")
    expect(await screen.findByText("KA-115 ya está en la flota (Arauco · Camión · BCDF-12). Se incorporará a Mantención; sus datos de flota no cambian.")).toBeDefined()
    expect((screen.getByRole("link", { name: "Trasladar equipos" }) as HTMLAnchorElement).getAttribute("href")).toBe("/flota/traslados")
    // Identidad (código, patente, tipo, modelo y año) y faena: de sólo lectura o deshabilitadas.
    expect((screen.getByLabelText(/^Código interno/) as HTMLInputElement).readOnly).toBe(true)
    expect((screen.getByLabelText(/^Patente/) as HTMLInputElement).readOnly).toBe(true)
    expect((screen.getByLabelText("Sin patente", { exact: true }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole("combobox", { name: /^Tipo de equipo/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole("combobox", { name: /^Faena/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByLabelText(/^Modelo/) as HTMLInputElement).readOnly).toBe(true)
    expect((screen.getByLabelText(/^Año/) as HTMLInputElement).readOnly).toBe(true)
    // La marca es de Mantención (la lista de la pauta): sigue eligiéndose.
    expect((screen.getByRole("combobox", { name: /^Marca/ }) as HTMLButtonElement).disabled).toBe(false)
    // Salir de un campo ya bloqueado no vuelve a consultar la flota.
    await act(async () => { fireEvent.blur(screen.getByLabelText(/^Código interno/)) })
    expect(calce.fleetCalceAction).toHaveBeenCalledTimes(1)
    // Los campos bloqueados viajan igual: el alta recibe los datos de la flota, no lo que hubiera en pantalla antes.
    await act(async () => { fireEvent.submit(screen.getByRole("button", { name: "Crear equipo" }).closest("form")!) })
    const data = (action.mock.calls[0] as unknown as [unknown, FormData])[1]
    expect(Object.fromEntries([...data.entries()].filter(([, value]) => typeof value === "string"))).toMatchObject({
      code: "KA-115", plate: "BCDF-12", equipmentTypeId: "t-km", worksiteId: "w1", model: "FH 460", year: "2019",
    })
  })

  it("con diferencias con la flota avisa qué no calza y no bloquea nada", async () => {
    calce.fleetCalceAction.mockResolvedValue(match({ conflicts: ["La faena de KA-115 es Arauco. Para cambiar de faena usa «Trasladar equipos»."] }))
    renderCalce()
    await typeCodeAndLeave("KA-115")
    expect(await screen.findByText("KA-115 ya está en la flota (Arauco · Camión · BCDF-12), pero lo que escribiste no coincide: La faena de KA-115 es Arauco. Para cambiar de faena usa «Trasladar equipos».")).toBeDefined()
    expect((screen.getByLabelText(/^Código interno/) as HTMLInputElement).readOnly).toBe(false)
    expect((screen.getByRole("combobox", { name: /^Faena/ }) as HTMLButtonElement).disabled).toBe(false)
    // Con diferencias no se ofrece «Usar otro código»: el aviso no bloqueó nada que haya que soltar.
    expect(screen.queryByRole("button", { name: "Usar otro código" })).toBeNull()
  })

  it("con un vehículo fuera de las faenas de quien escribe muestra sólo el mensaje genérico y no bloquea", async () => {
    const message = "Ese código o patente ya está en la flota de una faena que no administras: no puedes usarlo para incorporar un equipo."
    calce.fleetCalceAction.mockResolvedValue({ kind: "outside", message })
    renderCalce()
    await typeCodeAndLeave("KA-120")
    expect(await screen.findByText(message)).toBeDefined()
    expect(screen.queryByRole("link", { name: "Trasladar equipos" })).toBeNull()
    expect((screen.getByLabelText(/^Código interno/) as HTMLInputElement).readOnly).toBe(false)
  })

  it("un código que no está en la flota no muestra aviso", async () => {
    calce.fleetCalceAction.mockResolvedValue({ kind: "none" })
    renderCalce()
    await typeCodeAndLeave("KA-999")
    await waitFor(() => expect(calce.fleetCalceAction).toHaveBeenCalledTimes(1))
    expect(screen.queryByText(/ya está en la flota/)).toBeNull()
  })

  it("sin «Trasladar equipos» para quien no puede trasladar, el aviso no ofrece el enlace", async () => {
    calce.fleetCalceAction.mockResolvedValue(match({ canTransfer: false }))
    renderCalce()
    await typeCodeAndLeave("KA-115")
    expect(await screen.findByText("KA-115 ya está en la flota (Arauco · Camión · BCDF-12). Se incorporará a Mantención; sus datos de flota no cambian.")).toBeDefined()
    expect(screen.queryByRole("link", { name: "Trasladar equipos" })).toBeNull()
  })

  /** El valor que envía el formulario en un campo oculto (las listas cerradas se muestran como botones). */
  const hiddenValue = (container: HTMLElement, name: string) => container.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`)?.value
  async function pick(control: HTMLElement, option: string) {
    fireEvent.click(control)
    await act(async () => { fireEvent.click(await screen.findByRole("option", { name: option })) })
  }

  it("el aviso de calce limpio ofrece «Usar otro código»: lo quita, deja la identidad editable y lleva el foco al código", async () => {
    calce.fleetCalceAction.mockResolvedValue(match())
    renderCalce()
    await typeCodeAndLeave("KA-115")
    await screen.findByText("KA-115 ya está en la flota (Arauco · Camión · BCDF-12). Se incorporará a Mantención; sus datos de flota no cambian.")
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Usar otro código" })) })
    expect(screen.queryByText(/ya está en la flota/)).toBeNull()
    expect((screen.getByLabelText(/^Código interno/) as HTMLInputElement).readOnly).toBe(false)
    expect((screen.getByLabelText(/^Patente/) as HTMLInputElement).readOnly).toBe(false)
    expect((screen.getByLabelText("Sin patente", { exact: true }) as HTMLInputElement).disabled).toBe(false)
    expect((screen.getByRole("combobox", { name: /^Tipo de equipo/ }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole("combobox", { name: /^Faena/ }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByLabelText(/^Modelo/) as HTMLInputElement).readOnly).toBe(false)
    expect((screen.getByLabelText(/^Año/) as HTMLInputElement).readOnly).toBe(false)
    expect(document.activeElement).toBe(screen.getByLabelText(/^Código interno/))
  })

  it("lo escrito antes del calce no se reemplaza, lo vacío lo completa la flota, y «Usar otro código» devuelve lo completado a vacío", async () => {
    calce.fleetCalceAction.mockResolvedValue(match())
    const { container } = render(<EquipmentForm action={vi.fn(async () => ({ ok: false } as { ok: boolean }))} catalogs={CATALOGS} initial={blank()} submitLabel="Crear equipo" cancelHref="/mantencion/equipos" />)
    await pick(screen.getByRole("combobox", { name: /^Tipo de equipo/ }), "Camión")
    fireEvent.change(screen.getByLabelText(/^Modelo/), { target: { value: "fh460" } })
    await typeCodeAndLeave("KA-115")
    await screen.findByText("KA-115 ya está en la flota (Arauco · Camión · BCDF-12). Se incorporará a Mantención; sus datos de flota no cambian.")
    // Lo vacío se completó con lo de la flota; el tipo y el modelo que escribió la persona se quedaron como los escribió.
    expect(hiddenValue(container, "equipmentTypeId")).toBe("t-km")
    expect(hiddenValue(container, "worksiteId")).toBe("w1")
    expect((screen.getByLabelText(/^Modelo/) as HTMLInputElement).value).toBe("fh460")
    expect((screen.getByLabelText(/^Año/) as HTMLInputElement).value).toBe("2019")
    expect((screen.getByLabelText(/^Patente/) as HTMLInputElement).value).toBe("BCDF-12")
    // «Usar otro código» devuelve a vacío lo que la flota completó, y deja lo que escribió la persona.
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Usar otro código" })) })
    expect(hiddenValue(container, "equipmentTypeId")).toBe("t-km")
    expect(hiddenValue(container, "worksiteId")).toBe("")
    expect((screen.getByLabelText(/^Modelo/) as HTMLInputElement).value).toBe("fh460")
    expect((screen.getByLabelText(/^Año/) as HTMLInputElement).value).toBe("")
    expect((screen.getByLabelText(/^Patente/) as HTMLInputElement).value).toBe("")
  })
})

const { EquipmentPlanForm } = await import("@/components/mantencion/jefatura/equipos/equipment-plan-form")

describe("EquipmentPlanForm («Editar mantención», crítica 2026-11-15, paso 4b)", () => {
  const INITIAL = { scheduleId: "s-km", initialReading: "", initialReadingDate: "", retired: false, retiredReason: "" }
  const renderPlan = (overrides: Partial<typeof INITIAL> = {}, readingLocked = false) => {
    const action = vi.fn(async () => ({ ok: false } as { ok: boolean }))
    const view = render(
      <EquipmentPlanForm action={action} vehicleId="veh-9" unit="km" schedules={CATALOGS.schedules} initial={{ ...INITIAL, ...overrides }} readingLocked={readingLocked} onCancel={vi.fn()} onSaved={vi.fn()} />,
    )
    return { action, ...view }
  }

  it("sólo pauta, lectura y estado: la identidad no está y dice dónde se edita", () => {
    renderPlan()
    expect(screen.getByRole("combobox", { name: /^Pauta de mantención/ })).toBeDefined()
    expect(screen.getByLabelText(/^Lectura inicial/)).toBeDefined()
    expect(screen.getByRole("radio", { name: "Activo" })).toBeDefined()
    for (const label of ["Código interno", "Patente", "Modelo", "Año"]) expect(screen.queryByLabelText(new RegExp(`^${label}`))).toBeNull()
    for (const label of ["Tipo de equipo", "Marca", "Faena"]) expect(screen.queryByRole("combobox", { name: new RegExp(`^${label}`) })).toBeNull()
    // El formulario ya no repite el «se cambia en Editar vehículo»: esa acción vive en «Más acciones» de la ficha.
    expect(screen.queryByText(/se cambian en «Editar vehículo»/)).toBeNull()
    expect(screen.getByText(/Sólo aparecen pautas en kilómetros/)).toBeDefined()
  })

  it("«Dado de baja» pide el motivo y con registros la lectura queda fija", () => {
    renderPlan({ retired: true, initialReading: "12.345" }, true)
    expect((screen.getByRole("radio", { name: "Dado de baja" }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByLabelText(/^Motivo de la baja/)).toBeDefined()
    const reading = screen.getByLabelText(/^Lectura inicial/) as HTMLInputElement
    expect(reading.readOnly).toBe(true)
    expect(reading.value).toBe("12.345")
    expect(screen.getByText(/ya tiene registros/)).toBeDefined()
  })

  it("envía lo que lee la acción, y nada de la identidad", async () => {
    const { action } = renderPlan({ initialReading: "40.312" })
    await act(async () => { fireEvent.submit(screen.getByRole("button", { name: "Guardar cambios" }).closest("form")!) })
    const data = (action.mock.calls[0] as unknown as [unknown, FormData])[1]
    const sent = Object.fromEntries([...data.entries()].filter(([, value]) => typeof value === "string"))
    expect(sent).toMatchObject({ vehicleId: "veh-9", scheduleId: "s-km", initialReading: "40.312", status: "activo" })
    for (const key of ["code", "plate", "equipmentTypeId", "brandId", "worksiteId", "model", "year"]) expect(sent).not.toHaveProperty(key)
  })
})

describe("EquipmentPlanForm: baja, descarte y foco (UI-FIC-1, UI-FIC-5, UI-PAU-6)", () => {
  const PLAN = { scheduleId: "s-km", initialReading: "90.000", initialReadingDate: "2026-09-01", retired: false, retiredReason: "" }
  const renderForm = (onCancel = vi.fn()) => {
    const action = vi.fn(async () => ({ ok: false }) as { ok: boolean })
    render(<EquipmentPlanForm action={action} vehicleId="veh-9" code="KA-115" unit="km" schedules={CATALOGS.schedules} initial={PLAN} readingLocked={false} onCancel={onCancel} onSaved={vi.fn()} />)
    return { action, onCancel }
  }

  it("al abrirse, el foco va al formulario (no se queda en la cabecera)", () => {
    renderForm()
    expect(document.activeElement).toBe(screen.getByRole("form", { name: "Editar plan de mantención" }))
  })

  it("dar de baja pide confirmación con el código y el motivo a la vista, y no guarda hasta confirmar", async () => {
    const { action } = renderForm()
    fireEvent.click(screen.getByRole("radio", { name: "Dado de baja" }))
    fireEvent.change(screen.getByLabelText(/^Motivo de la baja/), { target: { value: "Pasa a Operaciones" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
    expect(screen.getByText("¿Dar de baja KA-115?")).toBeDefined()
    expect(screen.getByText(/deja inactivo|queda inactivo en toda la plataforma/)).toBeDefined()
    // El motivo va dentro del diálogo; el textarea también lo lleva como texto, por eso se busca dentro del diálogo.
    expect(within(screen.getByRole("dialog")).getByText("Pasa a Operaciones")).toBeDefined()
    expect(action).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Dar de baja" }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
  })

  it("cancelar con cambios sin guardar pide confirmación y dice cuántos se pierden", () => {
    const onCancel = vi.fn()
    renderForm(onCancel)
    fireEvent.change(screen.getByLabelText(/^Lectura inicial/), { target: { value: "91.000" } })
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByText("¿Descartar los cambios?")).toBeDefined()
    expect(screen.getByText("Se pierden 1 cambio sin guardar.")).toBeDefined()
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it("cancelar sin cambios cierra de inmediato", () => {
    const onCancel = vi.fn()
    renderForm(onCancel)
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(screen.queryByText("¿Descartar los cambios?")).toBeNull()
  })
})

describe("Importar equipos: una sola tarjeta con los tres pasos (UI-EQ-9)", () => {
  it("la importación es una tarjeta con sus pasos en línea, no tres tarjetas; el paso 3 sólo aparece con una vista previa", async () => {
    const { EquipmentImportPanel } = await import("@/components/mantencion/jefatura/equipos/equipment-import-panel")
    render(<EquipmentImportPanel />)
    expect(screen.getByRole("heading", { level: 2, name: "Importar equipos" })).toBeDefined()
    expect(screen.getByRole("heading", { level: 3, name: "1. Descarga la plantilla" })).toBeDefined()
    expect(screen.getByRole("heading", { level: 3, name: "2. Sube la planilla" })).toBeDefined()
    expect(screen.queryByRole("heading", { name: "3. Revisa y confirma" })).toBeNull()
    expect(screen.getAllByRole("heading", { level: 2 }).filter((heading) => heading.textContent?.startsWith("1. ") || heading.textContent?.startsWith("2. "))).toHaveLength(0)
  })
})

