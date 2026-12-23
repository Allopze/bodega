// @vitest-environment jsdom
import * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { currentAnnouncement } from "@/lib/a11y/announce"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

/*
 * Editor de pautas (jefatura), parte de interacción: la matriz es UNA parada de
 * Tab con flechas (tabindex itinerante), quitar un intervalo pide confirmar y dice
 * el impacto, y el nombre avisa «Guardado» en línea. Las acciones de servidor
 * están simuladas: aquí se prueba la interfaz, no el servicio.
 */

const actions = vi.hoisted(() => ({
  setScheduleCellAction: vi.fn(async () => ({ ok: true, version: 2, data: {} })),
  setScheduleItemActiveAction: vi.fn(async () => ({ ok: true, version: 3, data: {} })),
  addScheduleItemAction: vi.fn(async () => ({ ok: true, version: 4, data: {} })),
  setBrandRuleAction: vi.fn(async () => ({ ok: true, version: 5, data: {} })),
  addScheduleIntervalAction: vi.fn(async () => ({ ok: true, version: 6, data: {} })),
  clearIntervalReviewAction: vi.fn(async () => ({ ok: true, version: 7, data: {} })),
  setScheduleIntervalActiveAction: vi.fn(async () => ({ ok: true, version: 8, data: {} })),
  renameScheduleAction: vi.fn(async () => ({ ok: true, version: 9, message: "Nombre guardado.", data: {} })),
  assignEquipmentChangesAction: vi.fn(async (_input: unknown) => ({ ok: true, message: "Asignación guardada.", data: { added: 0, moved: 0, removed: 0 } }) as { ok: boolean; message: string; data?: unknown }),
  publishScheduleAction: vi.fn(async (_input: unknown) => ({ ok: true, version: 4, message: "Versión publicada.", data: {} })),
  discardScheduleDraftAction: vi.fn(async (_input: unknown) => ({ ok: true, message: "Cambios descartados.", data: {} })),
  setScheduleItemDetailAction: vi.fn(async (_input: unknown) => ({ ok: true, message: "Detalle guardado en el borrador.", data: {} }) as { ok: boolean; message: string; data?: unknown }),
  setScheduleItemRequiresAction: vi.fn(async (_input: unknown) => ({ ok: true, message: "Condición guardada.", data: {} }) as { ok: boolean; message: string; data?: unknown }),
  setScheduleBrandRuleNoteAction: vi.fn(async (_input: unknown) => ({ ok: true, message: "Nota guardada en el borrador.", data: {} }) as { ok: boolean; message: string; data?: unknown }),
}))
vi.mock("@/app/(app)/mantencion/pautas/[id]/actions", () => actions)
const pautasActions = vi.hoisted(() => ({
  deleteScheduleAction: vi.fn(async (_input: unknown) => ({ ok: true, message: "Pauta eliminada.", data: { released: 0 } }) as { ok: boolean; message: string; data?: unknown }),
  exportSchedulesAction: vi.fn(),
}))
vi.mock("@/app/(app)/mantencion/pautas/actions", () => pautasActions)
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/pautas/s1",
  useSearchParams: () => new URLSearchParams(),
}))
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: toastMock }))

const { ScheduleMatrix } = await import("@/components/mantencion/jefatura/pautas/schedule-matrix")
const { ScheduleBrandRules } = await import("@/components/mantencion/jefatura/pautas/schedule-brand-rules")
const { ScheduleIntervalsCard } = await import("@/components/mantencion/jefatura/pautas/schedule-intervals-card")
const { ScheduleNameCard } = await import("@/components/mantencion/jefatura/pautas/schedule-name-card")
const { ScheduleDraftBar, draftChangeCount, DRAFT_BAR_TOP } = await import("@/components/mantencion/jefatura/pautas/schedule-draft-bar")
const { AssignEquipmentDialog } = await import("@/components/mantencion/jefatura/pautas/assign-equipment-dialog")
const { ScheduleEditor } = await import("@/components/mantencion/jefatura/pautas/schedule-editor")
const { ShellHeaderProvider } = await import("@/components/layout/header-context")

import type { EditorBrandRuleRow, EditorGroup, EditorInterval, ScheduleEditorModel } from "@/lib/services/mantencion/schedules"
import type { AssignCandidate } from "@/lib/services/mantencion/schedule-assign"

const INTERVALS: EditorInterval[] = [
  { id: "i1", value: 10000, needsReview: false },
  { id: "i2", value: 20000, needsReview: false },
  { id: "i3", value: 40000, needsReview: false },
]
const GROUPS: EditorGroup[] = [
  {
    id: "g1", name: "Motor", items: [
      { id: "it1", key: "k1", name: "Inspección visual", note: null, applies: { i1: true, i2: false, i3: true } },
      { id: "it2", key: "k2", name: "Escaneo electrónico", note: null, applies: { i1: true, i2: true, i3: true } },
    ],
  },
  { id: "g2", name: "Frenos", items: [{ id: "it3", key: "k3", name: "Pastillas", note: null, applies: { i1: false, i2: false, i3: true } }] },
]

beforeEach(() => { vi.clearAllMocks() })
afterEach(() => { document.getElementById("chome-live-announcer")?.remove() })

/** Todo lo accionable de la matriz forma la rejilla: casillas, «Quitar», plegar sistema y «+ Agregar ítem». */
const gridButtons = (root: HTMLElement) => within(root).getAllByRole("button")
const tabStops = (buttons: HTMLElement[]) => buttons.filter((button) => button.getAttribute("tabindex") === "0")

describe("ScheduleMatrix: teclado", () => {
  const renderMatrix = () => render(
    <ShellHeaderProvider>
      <ScheduleMatrix scheduleId="s1" unit="km" intervals={INTERVALS} groups={GROUPS} />
    </ShellHeaderProvider>,
  )
  const cell = (item: string, interval: string) => screen.getByRole("button", { name: `${item} en ${interval}` })

  const toggle = (system: string) => screen.getByRole("button", { name: new RegExp(`^${system}`) })
  const addItem = (system: string) => screen.getByRole("button", { name: `+ Agregar ítem en ${system}` })

  it("la matriz entera es una sola parada de Tab, con los botones de sistema y «+ Agregar ítem» dentro", () => {
    renderMatrix()
    const table = screen.getByRole("table", { name: /Ítems de la pauta por intervalo/ })
    const buttons = gridButtons(table)
    // 3 ítems × (3 intervalos + «Editar» + «Quitar») + 2 de plegar sistema + 2 de «+ Agregar ítem».
    expect(buttons).toHaveLength(19)
    expect(tabStops(buttons)).toEqual([toggle("Motor")])
  })

  it("las flechas llegan a plegar sistema y a «+ Agregar ítem»; izquierda y derecha no los mueven y la columna se recuerda", () => {
    renderMatrix()
    const start = cell("Inspección visual", "40.000 km")
    start.focus()
    fireEvent.keyDown(start, { key: "ArrowUp" })
    expect(document.activeElement).toBe(toggle("Motor"))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" })
    fireEvent.keyDown(document.activeElement!, { key: "End" })
    expect(document.activeElement).toBe(toggle("Motor"))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    // Vuelve a la columna donde se estaba antes de subir al botón del sistema.
    expect(document.activeElement).toBe(cell("Inspección visual", "40.000 km"))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    expect(document.activeElement).toBe(addItem("Motor"))
    const table = screen.getByRole("table", { name: /Ítems de la pauta por intervalo/ })
    expect(tabStops(gridButtons(table))).toEqual([addItem("Motor")])
  })

  it("las flechas mueven el foco y el cursor; Inicio/Fin van a los extremos de la fila", () => {
    renderMatrix()
    const first = cell("Inspección visual", "10.000 km")
    first.focus()
    fireEvent.keyDown(first, { key: "ArrowRight" })
    expect(document.activeElement).toBe(cell("Inspección visual", "20.000 km"))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    expect(document.activeElement).toBe(cell("Escaneo electrónico", "20.000 km"))
    fireEvent.keyDown(document.activeElement!, { key: "End" })
    // La última columna es «Quitar»: también se alcanza con flechas.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Quitar Escaneo electrónico de la pauta" }))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" })
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Quitar Escaneo electrónico de la pauta" }))
    fireEvent.keyDown(document.activeElement!, { key: "Home" })
    expect(document.activeElement).toBe(cell("Escaneo electrónico", "10.000 km"))

    // La parada de Tab sigue al foco.
    const table = screen.getByRole("table", { name: /Ítems de la pauta por intervalo/ })
    expect(tabStops(gridButtons(table))).toEqual([cell("Escaneo electrónico", "10.000 km")])
  })

  it("las flechas cruzan de un sistema al siguiente, y Ctrl+Fin / Ctrl+Inicio van a las esquinas", () => {
    renderMatrix()
    const last = cell("Escaneo electrónico", "40.000 km")
    last.focus()
    fireEvent.keyDown(last, { key: "ArrowDown" })
    expect(document.activeElement).toBe(addItem("Motor"))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    expect(document.activeElement).toBe(toggle("Frenos"))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    expect(document.activeElement).toBe(cell("Pastillas", "40.000 km"))
    fireEvent.keyDown(document.activeElement!, { key: "Home", ctrlKey: true })
    expect(document.activeElement).toBe(toggle("Motor"))
    fireEvent.keyDown(document.activeElement!, { key: "End", ctrlKey: true })
    expect(document.activeElement).toBe(addItem("Frenos"))
  })

  it("enter y espacio siguen siendo del botón: marcar una casilla la guarda", async () => {
    renderMatrix()
    const target = cell("Pastillas", "10.000 km")
    await act(async () => { fireEvent.click(target) })
    expect(actions.setScheduleCellAction).toHaveBeenCalledWith({ scheduleId: "s1", itemId: "it3", intervalId: "i1", applies: true })
  })

  it("al plegar un sistema, la parada de Tab no queda en una casilla que ya no se ve", () => {
    renderMatrix()
    const last = cell("Pastillas", "10.000 km")
    last.focus()
    fireEvent.click(toggle("Frenos"))
    const table = screen.getByRole("table", { name: /Ítems de la pauta por intervalo/ })
    const stops = tabStops(gridButtons(table))
    expect(stops).toHaveLength(1)
    expect(table.contains(stops[0]!)).toBe(true)
    expect(screen.queryByRole("button", { name: "Pastillas en 10.000 km" })).toBeNull()
  })

  it("las casillas llevan el nombre del ítem y del intervalo, y su estado en aria-pressed", () => {
    renderMatrix()
    expect(cell("Inspección visual", "10.000 km").getAttribute("aria-pressed")).toBe("true")
    expect(cell("Inspección visual", "20.000 km").getAttribute("aria-pressed")).toBe("false")
  })
})

describe("ScheduleBrandRules: teclado", () => {
  const renderRules = () => render(
    <ScheduleBrandRules
      scheduleId="s1"
      brands={[{ id: "b1", name: "Scania" }, { id: "b2", name: "Volvo" }]}
      rows={[
        { activity: "Escaneo electrónico", inSchedule: true, values: { b1: "A", b2: "X" } },
        { activity: "Cambio de filtros", inSchedule: true, values: { b1: "W", b2: "A" } },
      ]}
    />,
  )

  it("la tabla es una sola parada de Tab y las flechas mueven el foco", () => {
    renderRules()
    const table = screen.getByRole("table", { name: /Reglas por marca de cada ítem/ })
    // 2 filas × (2 marcas + la columna «Notas por marca»): las notas van en la misma rejilla de teclado.
    const buttons = within(table).getAllByRole("button")
    expect(buttons).toHaveLength(6)
    expect(tabStops(buttons)).toEqual([buttons[0]])
    buttons[0]!.focus()
    fireEvent.keyDown(buttons[0]!, { key: "ArrowRight" })
    expect(document.activeElement).toBe(buttons[1])
    fireEvent.keyDown(buttons[1]!, { key: "ArrowDown" })
    expect(document.activeElement).toBe(buttons[4])
    expect(tabStops(buttons)).toEqual([buttons[4]])
  })
})

describe("ScheduleIntervalsCard: quitar un intervalo", () => {
  const renderCard = (props: Partial<React.ComponentProps<typeof ScheduleIntervalsCard>> = {}) => render(
    <ScheduleIntervalsCard scheduleId="s1" unit="km" intervals={INTERVALS} equipmentCount={70} version={3} {...props} />,
  )

  it("no se quita con un clic: pide confirmar y dice a cuántos equipos alcanza", async () => {
    renderCard()
    fireEvent.click(screen.getByRole("button", { name: "Quitar el intervalo de 20.000 km" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("¿Quitar el intervalo de 20.000 km?")).toBeDefined()
    expect(dialog.textContent).toContain("70 equipos asignados dejarán de tener la mantención de 20.000 km.")
    expect(dialog.textContent).toContain("Los registros ya firmados no cambian.")
    expect(actions.setScheduleIntervalActiveAction).not.toHaveBeenCalled()
  })

  it("cancelar no cambia nada", async () => {
    renderCard()
    fireEvent.click(screen.getByRole("button", { name: "Quitar el intervalo de 20.000 km" }))
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }))
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancelar" })).toBeNull())
    expect(actions.setScheduleIntervalActiveAction).not.toHaveBeenCalled()
  })

  it("confirmar quita el intervalo y ofrece «Deshacer»", async () => {
    renderCard()
    fireEvent.click(screen.getByRole("button", { name: "Quitar el intervalo de 20.000 km" }))
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Quitar intervalo" })) })
    expect(actions.setScheduleIntervalActiveAction).toHaveBeenCalledWith({ scheduleId: "s1", intervalId: "i2", active: false })
    // El aviso con «Deshacer» sigue: es toast(mensaje, { action }).
    await waitFor(() => expect(toastMock).toHaveBeenCalled())
    const [message, options] = toastMock.mock.calls[0] as unknown as [string, { action: { label: string; onClick: () => void } }]
    expect(message).toBe("Intervalo de 20.000 km quitado. Los registros ya firmados no cambian.")
    expect(options.action.label).toBe("Deshacer")
    await act(async () => { options.action.onClick() })
    expect(actions.setScheduleIntervalActiveAction).toHaveBeenLastCalledWith({ scheduleId: "s1", intervalId: "i2", active: true })
    expect(toastMock.success).toHaveBeenCalledWith("Intervalo de 20.000 km restituido con su columna.")
  })

  it("agregar un intervalo confirma con el check del botón «Agregado» y limpia el campo, sin toast de éxito", async () => {
    vi.mocked(actions.addScheduleIntervalAction).mockResolvedValueOnce({ ok: true, version: 6, data: {}, message: "Intervalo de 50.000 km agregado: copia la columna de 40.000 km. Revísala." } as never)
    renderCard()
    fireEvent.change(screen.getByLabelText("Nuevo intervalo (km)"), { target: { value: "50000" } })
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Agregar intervalo" })) })
    expect(actions.addScheduleIntervalAction).toHaveBeenCalledWith({ scheduleId: "s1", value: 50000 })
    await waitFor(() => expect(currentAnnouncement()).toBe("Agregado"))
    expect((screen.getByLabelText("Nuevo intervalo (km)") as HTMLInputElement).value).toBe("")
    // Con el campo ya vacío el botón no se atenúa mientras muestra el check.
    expect(screen.getByRole("button", { name: "Agregar intervalo" })).toBeEnabled()
    expect(toastMock.success).not.toHaveBeenCalled()
    // Lo que hay que revisar de la columna nueva no cabe en el check: queda escrito bajo el formulario.
    expect(screen.getByText("Intervalo de 50.000 km agregado: copia la columna de 40.000 km. Revísala.")).toBeInTheDocument()
  })

  it("si nadie usa la pauta lo dice, y si es la base avisa qué pasa con el redondeo", async () => {
    renderCard({ equipmentCount: 0 })
    fireEvent.click(screen.getByRole("button", { name: "Quitar el intervalo de 10.000 km" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("Ningún equipo usa esta pauta todavía, así que al publicar la versión 4 nadie dejará de tener la mantención de 10.000 km.")
    expect(dialog.textContent).toContain("Es el intervalo base: al publicar, la app pasará a redondear la lectura a 20.000 km.")
  })

  it("con equipos asignados dice en qué versión dejan la mantención, no que ya la dejaron (UI-PAU-10)", async () => {
    renderCard({ equipmentCount: 70, version: 3 })
    fireEvent.click(screen.getByRole("button", { name: "Quitar el intervalo de 10.000 km" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("Cuando publiques la versión 4, 70 equipos asignados dejarán de tener la mantención de 10.000 km.")
  })

  it("el único intervalo no se puede quitar, y el motivo se ve (no sólo en un title)", () => {
    renderCard({ intervals: [INTERVALS[0]!] })
    expect((screen.getByRole("button", { name: "Quitar el intervalo de 10.000 km" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/La pauta necesita al menos un intervalo/)).toBeDefined()
  })
})

describe("ScheduleNameCard: guardado en línea", () => {
  it("al salir del campo con otro nombre guarda y dice «Guardado» sin toast de éxito", async () => {
    render(<ScheduleNameCard scheduleId="s1" name="Camiones y tractos" origin={null} />)
    const input = screen.getByRole("textbox", { name: "Nombre de la pauta" })
    fireEvent.change(input, { target: { value: "Camiones" } })
    await act(async () => { fireEvent.blur(input) })
    expect(actions.renameScheduleAction).toHaveBeenCalledWith({ scheduleId: "s1", name: "Camiones" })
    await waitFor(() => expect(within(screen.getByRole("status")).getByText("Guardado")).toBeDefined())
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it("sin cambios no guarda ni avisa", async () => {
    render(<ScheduleNameCard scheduleId="s1" name="Camiones y tractos" origin={null} />)
    await act(async () => { fireEvent.blur(screen.getByRole("textbox", { name: "Nombre de la pauta" })) })
    expect(actions.renameScheduleAction).not.toHaveBeenCalled()
    expect(screen.getByRole("status").textContent).toBe("")
  })
})

describe("ScheduleDraftBar: cambios sin publicar", () => {
  it("cuenta los cambios (también el «y N cambios más»), los lista al pedirlo y ofrece descartar", () => {
    expect(draftChangeCount(["a", "b"])).toBe(2)
    expect(draftChangeCount(["a", "y 7 cambios más"])).toBe(8)
    const onDiscard = vi.fn()
    render(<ScheduleDraftBar version={3} changes={["Intervalo agregado: 5.000 km", "Ítem quitado: «Frenos»"]} pending={false} onDiscard={onDiscard} />)
    const bar = screen.getByRole("region", { name: "Cambios sin publicar" })
    expect(bar.textContent).toContain("2 cambios sin publicar")
    expect(bar.textContent).toContain("versión 3")
    expect(screen.queryByText("Ítem quitado: «Frenos»")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Ver cambios" }))
    expect(screen.getByText("Ítem quitado: «Frenos»")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }))
    expect(onDiscard).toHaveBeenCalledTimes(1)
  })
})

describe("AssignEquipmentDialog: sólo lo cambiado y cerrar sin perder cambios (UI-PAU-6, UI-PAU-9)", () => {
  const CANDIDATES: AssignCandidate[] = [
    { vehicleId: "v1", code: "KA-1", plate: "BCDF-11", typeName: "Camión", brandName: "Scania", worksiteId: "w1", worksiteName: "Arauco", scheduleId: "s1", scheduleName: "Camiones" },
    { vehicleId: "v2", code: "KA-2", plate: "BCDF-12", typeName: "Camión", brandName: "Scania", worksiteId: "w1", worksiteName: "Arauco", scheduleId: null, scheduleName: null },
    { vehicleId: "v3", code: "KA-3", plate: "BCDF-13", typeName: "Tracto", brandName: "Volvo", worksiteId: "w2", worksiteName: "Teno", scheduleId: "s9", scheduleName: "Tractos" },
  ]
  const renderDialog = (onOpenChange = vi.fn()) => render(
    <AssignEquipmentDialog open onOpenChange={onOpenChange} scheduleId="s1" scheduleName="Camiones" unit="km" candidates={CANDIDATES} />,
  )
  const check = (code: string) => fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(code) }))

  beforeEach(() => {
    actions.assignEquipmentChangesAction.mockResolvedValue({ ok: true, message: "Asignación guardada.", data: { added: 1, moved: 1, removed: 1 } })
  })

  it("guarda sólo lo que cambió: lo marcado con la pauta que mostró la lista, y lo desmarcado que la tenía", async () => {
    renderDialog()
    check("KA-2")
    check("KA-3")
    check("KA-1")
    fireEvent.click(screen.getByRole("button", { name: "Guardar asignación" }))
    await waitFor(() => expect(actions.assignEquipmentChangesAction).toHaveBeenCalledWith({
      scheduleId: "s1",
      added: [{ vehicleId: "v2", fromScheduleId: null }, { vehicleId: "v3", fromScheduleId: "s9" }],
      removed: ["v1"],
    }))
    expect(actions.assignEquipmentChangesAction).toHaveBeenCalledTimes(1)
  })

  it("cerrar con cambios sin guardar pide confirmar: sólo «Descartar selección» cierra", async () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    check("KA-2")
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(await screen.findByText("¿Descartar la selección?")).toBeTruthy()
    expect(screen.getByText("Se pierden 1 cambio sin guardar. La pauta queda como estaba.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Descartar selección" }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("sin cambios, Cancelar cierra sin preguntar", () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(screen.queryByText("¿Descartar la selección?")).toBeNull()
  })

  it("si el servidor rechaza porque un equipo cambió de pauta, avisa y la ventana sigue abierta", async () => {
    actions.assignEquipmentChangesAction.mockResolvedValueOnce({ ok: false, message: "KA-2 cambió de pauta mientras editabas." })
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    check("KA-2")
    fireEvent.click(screen.getByRole("button", { name: "Guardar asignación" }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("KA-2 cambió de pauta mientras editabas."))
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})

describe("ScheduleEditor: eliminar la pauta dice cuántos equipos suelta y que no se deshace (UI-PAU-4)", () => {
  const MODEL: ScheduleEditorModel = {
    id: "s1", name: "Camiones", unit: "km", version: 3, origin: null,
    draft: { dirty: false, changes: [] }, intervals: INTERVALS, groups: GROUPS,
    brandRules: { brands: [], rows: [] },
    equipment: { total: 2, byWorksite: [{ worksiteId: "w1", worksiteName: "Arauco", count: 2 }] },
    assignedEquipment: 4,
    equipmentElsewhere: 0,
  }

  it("cuenta todos los equipos que la eliminación suelta, no sólo los activos de la faena, y lo dice", async () => {
    render(<ShellHeaderProvider><ScheduleEditor model={MODEL} candidates={[]} canExport={false} /></ShellHeaderProvider>)
    fireEvent.click(screen.getByRole("button", { name: "Eliminar pauta" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("4 equipos quedarán sin pauta y no se les podrá registrar preventivas.")
    expect(dialog.textContent).toContain("No se puede deshacer desde la plataforma: para recuperarla habría que crearla de nuevo y volver a asignar los equipos.")
  })
})

describe("ScheduleDraftBar y matriz: el encabezado se pega debajo de la barra medida (UI-PAU-5)", () => {
  it("la barra avisa su alto al montarse, para fijar la variable del editor", () => {
    const onHeightChange = vi.fn()
    render(<ScheduleDraftBar version={3} changes={["Ítem quitado: «Frenos»"]} pending={false} onDiscard={vi.fn()} onHeightChange={onHeightChange} />)
    expect(onHeightChange).toHaveBeenCalledWith(expect.any(Number))
  })

  it("con cambios sin publicar, el encabezado de la matriz usa la altura medida y no un alto fijo", () => {
    render(
      <ShellHeaderProvider>
        <ScheduleMatrix scheduleId="s1" unit="km" intervals={INTERVALS} groups={GROUPS} headerTop={DRAFT_BAR_TOP} />
      </ShellHeaderProvider>,
    )
    expect(screen.getByRole("columnheader", { name: "Ítem" }).className).toContain("top-[var(--draft-bar-h)]")
  })
})

describe("ScheduleMatrix: detalle y condición del ítem (matrices de pautas, 2026-12)", () => {
  const DETAILED: EditorGroup[] = [{
    id: "g1", name: "Motor", items: [
      { id: "it1", key: "k1", name: "Inspección visual", note: null, applies: { i1: true, i2: false, i3: true }, detail: "Revisar fugas y nivel", requires: ["ampliroll", "pluma"] },
      { id: "it2", key: "k2", name: "Escaneo electrónico", note: null, applies: { i1: true, i2: true, i3: true } },
    ],
  }]
  const renderDetailed = () => render(
    <ShellHeaderProvider>
      <ScheduleMatrix scheduleId="s1" unit="km" intervals={INTERVALS} groups={DETAILED} />
    </ShellHeaderProvider>,
  )
  const openEdit = (name: string) => fireEvent.click(screen.getByRole("button", { name: `Editar detalle y condición de ${name}` }))

  it("bajo el nombre muestra el detalle y la condición como «Si tiene: …»", () => {
    renderDetailed()
    const rowHeader = screen.getByRole("rowheader", { name: /Inspección visual/ })
    expect(within(rowHeader).getByText("Revisar fugas y nivel")).toBeTruthy()
    expect(within(rowHeader).getByText("Si tiene: Ampliroll, Pluma")).toBeTruthy()
  })

  it("un ítem sin detalle ni condición no muestra líneas extra", () => {
    renderDetailed()
    expect(screen.getByRole("rowheader", { name: "Escaneo electrónico" }).textContent).toBe("Escaneo electrónico")
  })

  it("«Editar» abre el diálogo con el detalle y las casillas, y guarda sólo el detalle que cambió", async () => {
    renderDetailed()
    openEdit("Inspección visual")
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByRole("heading", { name: "Editar «Inspección visual»" })).toBeTruthy()
    expect((within(dialog).getByRole("textbox", { name: "Detalle" }) as HTMLTextAreaElement).value).toBe("Revisar fugas y nivel")
    // La condición se elige con casillas (las de la ficha del equipo), no con botones `aria-pressed`.
    expect((within(dialog).getByRole("checkbox", { name: "Ampliroll" }) as HTMLInputElement).checked).toBe(true)
    expect((within(dialog).getByRole("checkbox", { name: "Ruedas" }) as HTMLInputElement).checked).toBe(false)
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Detalle" }), { target: { value: "Revisar fugas, nivel y tapa" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.setScheduleItemDetailAction).toHaveBeenCalledWith({ scheduleId: "s1", itemId: "it1", detail: "Revisar fugas, nivel y tapa" }))
    expect(actions.setScheduleItemRequiresAction).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("cambiar la condición guarda la lista en el orden del catálogo", async () => {
    renderDetailed()
    openEdit("Escaneo electrónico")
    const dialog = screen.getByRole("dialog")
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Orugas" }))
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Gas" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.setScheduleItemRequiresAction).toHaveBeenCalledWith({ scheduleId: "s1", itemId: "it2", requires: ["gas", "orugas"] }))
    expect(actions.setScheduleItemDetailAction).not.toHaveBeenCalled()
  })

  it("sin cambios, guardar sólo cierra y no llama al servidor", async () => {
    renderDetailed()
    openEdit("Escaneo electrónico")
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(actions.setScheduleItemDetailAction).not.toHaveBeenCalled()
    expect(actions.setScheduleItemRequiresAction).not.toHaveBeenCalled()
  })

  it("si el servidor rechaza el cambio, avisa con su mensaje y el diálogo sigue abierto", async () => {
    actions.setScheduleItemDetailAction.mockResolvedValueOnce({ ok: false, message: "El detalle no puede pasar de 300 caracteres." } as never)
    renderDetailed()
    openEdit("Inspección visual")
    fireEvent.change(within(screen.getByRole("dialog")).getByRole("textbox", { name: "Detalle" }), { target: { value: "x" } })
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("El detalle no puede pasar de 300 caracteres."))
    expect(screen.getByRole("dialog")).toBeTruthy()
  })
})

describe("ScheduleBrandRules: nota por marca (matrices de pautas, 2026-12)", () => {
  const BRAND_ITEMS = [{ id: "it1", name: "Escaneo electrónico" }]
  const renderRules = (rows: EditorBrandRuleRow[], items = BRAND_ITEMS) => render(
    <ScheduleBrandRules scheduleId="s1" brands={[{ id: "b1", name: "Scania" }, { id: "b2", name: "Volvo" }]} rows={rows} items={items} />,
  )

  it("una fila con notas dice cuántas y abre un campo por marca", async () => {
    renderRules([{ activity: "Escaneo electrónico", inSchedule: true, values: { b1: "A", b2: "A" }, notes: { b1: "Scanner Scania" } }])
    expect(screen.getByRole("button", { name: "Notas por marca de Escaneo electrónico" }).textContent).toBe("1 nota")
    fireEvent.click(screen.getByRole("button", { name: "Notas por marca de Escaneo electrónico" }))
    const dialog = screen.getByRole("dialog")
    expect((within(dialog).getByRole("textbox", { name: "Scania" }) as HTMLTextAreaElement).value).toBe("Scanner Scania")
    expect((within(dialog).getByRole("textbox", { name: "Volvo" }) as HTMLTextAreaElement).value).toBe("")
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Volvo" }), { target: { value: "Aceite 15W-40" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar notas" }))
    await waitFor(() => expect(actions.setScheduleBrandRuleNoteAction).toHaveBeenCalledWith({ scheduleId: "s1", itemId: "it1", brandId: "b2", note: "Aceite 15W-40" }))
    expect(actions.setScheduleBrandRuleNoteAction).toHaveBeenCalledTimes(1)
  })

  it("una actividad sin ítem vivo no ofrece notas: el botón queda deshabilitado", () => {
    renderRules([{ activity: "Cambio de filtros", inSchedule: true, values: { b1: "A", b2: "A" } }])
    const button = screen.getByRole("button", { name: "Cambio de filtros: sin ítem en la pauta, no tiene notas" })
    expect(button.getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(button)
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})
