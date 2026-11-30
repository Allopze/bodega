// @vitest-environment jsdom
import * as React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, within } from "@testing-library/react"

/*
 * Humo de las pantallas de pautas de jefatura en jsdom: lo que ni el tipado ni la base de datos detectan
 * (hooks mal usados, estados controlados que no responden, nombres accesibles que las E2E buscan). Las acciones
 * de servidor están simuladas: aquí se prueba la interfaz, no el servicio.
 * Dividido de mantencion-jefatura-ui.test.tsx (P1c, 2026-11-29): las aserciones no cambian.
 */

const actions = vi.hoisted(() => ({
  setScheduleCellAction: vi.fn(async () => ({ ok: true, version: 2, data: {} })),
  setScheduleItemActiveAction: vi.fn(async () => ({ ok: true, version: 3, data: {} })),
  addScheduleItemAction: vi.fn(async () => ({ ok: true, version: 4, message: "Ítem agregado", data: {} })),
  setBrandRuleAction: vi.fn(async () => ({ ok: true, version: 5, data: {} })),
}))
vi.mock("@/app/(app)/mantencion/pautas/[id]/actions", () => actions)
// «Nueva pauta» rechaza el nombre repetido: el error llega por fieldErrors, como en el servidor.
const pautasActions = vi.hoisted(() => ({
  createScheduleAction: vi.fn(async (_prev: unknown, _formData: FormData) => ({
    ok: false, message: "Ya existe una pauta con ese nombre.", fieldErrors: { name: ["Ya existe una pauta llamada «Camiones»."] },
  })),
}))
vi.mock("@/app/(app)/mantencion/pautas/actions", () => pautasActions)
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
// Radix Select (tipo y faena del formulario) necesita estas funciones, que jsdom no trae.
Element.prototype.scrollIntoView = function scrollIntoView() {}
Element.prototype.hasPointerCapture = () => false
Element.prototype.releasePointerCapture = () => {}

const { ScheduleMatrix } = await import("@/components/mantencion/jefatura/pautas/schedule-matrix")
const { ScheduleBrandRules } = await import("@/components/mantencion/jefatura/pautas/schedule-brand-rules")
const { ShellHeaderProvider, useSafeShellHeader } = await import("@/components/layout/header-context")
const { NewScheduleDialog } = await import("@/components/mantencion/jefatura/pautas/new-schedule-dialog")

import type { EditorGroup, EditorInterval } from "@/lib/services/mantencion/schedules"


const INTERVALS: EditorInterval[] = [
  { id: "i1", value: 10000, needsReview: false },
  { id: "i2", value: 30000, needsReview: true },
]
const GROUPS: EditorGroup[] = [
  {
    id: "g1", name: "Motor", items: [
      { id: "it1", key: "km1", name: "Inspección visual", note: null, applies: { i1: true, i2: false } },
      { id: "it2", key: "km2", name: "Escaneo electrónico", note: "Por confirmar", applies: { i1: true, i2: true } },
    ],
  },
  { id: "g2", name: "Frenos", items: [{ id: "it3", key: "km3", name: "Pastillas", note: null, applies: { i1: false, i2: false } }] },
]

beforeEach(() => { vi.clearAllMocks() })

function Search({ query }: { query: string }) {
  const { setSearchQuery } = useSafeShellHeader()
  React.useEffect(() => setSearchQuery(query), [query, setSearchQuery])
  return null
}

describe("ScheduleMatrix", () => {
  const renderMatrix = (query = "") => render(
    <ShellHeaderProvider>
      <Search query={query} />
      <ScheduleMatrix scheduleId="s1" unit="km" intervals={INTERVALS} groups={GROUPS} />
    </ShellHeaderProvider>,
  )

  it("pinta la matriz con sus casillas, la nota «Por confirmar» y el aviso de columna por revisar", () => {
    renderMatrix()
    const table = screen.getByRole("table", { name: "Ítems de la pauta por intervalo" })
    expect(within(table).getByRole("columnheader", { name: "Ítem" })).toBeDefined()
    expect(within(table).getByRole("columnheader", { name: /30\.000 km Por revisar/ })).toBeDefined()
    expect(screen.getByRole("button", { name: "Inspección visual en 10.000 km" }).getAttribute("aria-pressed")).toBe("true")
    // La columna por revisar sólo se distingue por el tinte: el nombre de sus casillas lo dice con texto.
    expect(screen.getByRole("button", { name: "Inspección visual en 30.000 km (columna por revisar)" }).getAttribute("aria-pressed")).toBe("false")
    expect(within(table).getByText("Por confirmar")).toBeDefined()
    // El pie cuenta las actividades de cada intervalo.
    const footer = within(table).getByRole("row", { name: /Ítems en el intervalo/ })
    expect(within(footer).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["2", "1", ""])
  })

  it("tocar una casilla la guarda con el valor contrario", async () => {
    renderMatrix()
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Pastillas en 10.000 km" })) })
    expect(actions.setScheduleCellAction).toHaveBeenCalledWith({ scheduleId: "s1", itemId: "it3", intervalId: "i1", applies: true })
  })

  it("los sistemas se pliegan con aria-expanded", () => {
    renderMatrix()
    const toggle = screen.getByRole("button", { name: /^Motor/ })
    expect(toggle.getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(toggle)
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    expect(screen.queryByRole("rowheader", { name: /Inspección visual/ })).toBeNull()
    expect(screen.getByRole("rowheader", { name: /Pastillas/ })).toBeDefined()
  })

  it("«Quitar» está en su propia columna y llama a inactivar el ítem", async () => {
    renderMatrix()
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Quitar Pastillas de la pauta" })) })
    expect(actions.setScheduleItemActiveAction).toHaveBeenCalledWith({ scheduleId: "s1", itemId: "it3", active: false })
  })

  it("«+ Agregar ítem en {sistema}» abre un campo dentro de ese sistema y lo envía con su id", async () => {
    renderMatrix()
    fireEvent.click(screen.getByRole("button", { name: "+ Agregar ítem en Frenos" }))
    fireEvent.change(screen.getByLabelText("Nuevo ítem en Frenos"), { target: { value: "Discos" } })
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Agregar" })) })
    expect(actions.addScheduleItemAction).toHaveBeenCalledWith({ scheduleId: "s1", groupId: "g2", name: "Discos" })
  })

  it("el filtro de la barra superior busca ítems por nombre y oculta el resto", () => {
    renderMatrix("escaneo")
    expect(screen.getByRole("rowheader", { name: /Escaneo electrónico/ })).toBeDefined()
    expect(screen.queryByRole("rowheader", { name: /Pastillas/ })).toBeNull()
    // Buscando no se ofrece agregar ítems: la lista está recortada.
    expect(screen.queryByRole("button", { name: /Agregar ítem en/ })).toBeNull()
  })
})

describe("ScheduleBrandRules", () => {
  it("cada celda lleva símbolo y texto, y rota A → W → X con un clic", async () => {
    render(
      <ScheduleBrandRules
        scheduleId="s1"
        brands={[{ id: "b1", name: "Scania" }, { id: "b2", name: "Volvo" }]}
        rows={[{ activity: "Escaneo electrónico", inSchedule: true, values: { b1: "A", b2: "X" } }]}
      />,
    )
    const scania = screen.getByRole("button", { name: /Escaneo electrónico, Scania: Aplica\. Tocar para cambiar a Revisar con pauta del fabricante/ })
    expect(screen.getByRole("button", { name: /Volvo: No aplica/ })).toBeDefined()
    await act(async () => { fireEvent.click(scania) })
    expect(actions.setBrandRuleAction).toHaveBeenCalledWith({ scheduleId: "s1", activity: "Escaneo electrónico", brandId: "b1", value: "W" })
    expect(screen.getByRole("list", { name: "Significado de los símbolos" }).textContent).toContain("Revisar con pauta del fabricante")
  })
})

describe("NewScheduleDialog: un rechazo no borra lo escrito (UI-PAU-1) y la unidad usa el selector compartido (UI-TRV-11)", () => {
  it("tras un rechazo del servidor, el nombre y los intervalos siguen escritos y el error sale bajo su campo", async () => {
    render(<NewScheduleDialog schedules={[]} />)
    fireEvent.click(screen.getByRole("button", { name: "Nueva pauta" }))
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: "Camiones" } })
    fireEvent.change(screen.getByLabelText(/^Intervalos/), { target: { value: "10000, 20000" } })
    fireEvent.click(screen.getByRole("button", { name: "Crear pauta" }))
    expect(await screen.findByText("Ya existe una pauta llamada «Camiones».")).toBeTruthy()
    expect((screen.getByLabelText(/^Nombre/) as HTMLInputElement).value).toBe("Camiones")
    expect((screen.getByLabelText(/^Intervalos/) as HTMLInputElement).value).toBe("10000, 20000")
  })

  it("la unidad es un selector como el del alta de equipos (sin radios) y envía su valor con el formulario", () => {
    render(<NewScheduleDialog schedules={[]} />)
    fireEvent.click(screen.getByRole("button", { name: "Nueva pauta" }))
    expect(document.querySelectorAll('input[type="radio"]')).toHaveLength(0)
    expect((document.querySelector('input[name="unit"]') as HTMLInputElement).value).toBe("km")
  })
})
