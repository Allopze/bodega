// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

Element.prototype.scrollIntoView = function scrollIntoView() {}
// Radix Select consulta la captura del puntero al abrir con el mouse.
Element.prototype.hasPointerCapture = () => false

const push = vi.fn()
const createWorkOrderAction = vi.fn()

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock("@/app/(app)/mantencion/ot/actions", () => ({ createWorkOrderAction: (...args: unknown[]) => createWorkOrderAction(...args) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))

const { NewWorkOrderCta, buildCreatePayload } = await import("./new-ot-sheet")
const { discardNotices, requestKindOf, withRequestKind } = await import("./ot-request-fields")

const EQUIPMENT = [
  { id: "veh-1", code: "KA-135", plate: "RBYD-98", typeName: "Camión", worksiteId: "ws-1", worksiteName: "Biodiversa", unit: "km" as const, drawingKey: null, tracked: false },
  { id: "veh-2", code: "EX-04", plate: "EX-04", typeName: "Excavadora", worksiteId: "ws-2", worksiteName: "Santa Fe", unit: "h" as const, drawingKey: null, tracked: true },
]

const BASE = { equipment: EQUIPMENT, mechanics: null, today: "2026-11-02", defaultRequesterName: "Ana Pérez" }

async function openSheet() {
  fireEvent.click(screen.getByRole("button", { name: /Nueva orden/ }))
  return within(await screen.findByRole("dialog"))
}

describe("«Nueva orden»", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("parte con la fecha de hoy y el solicitante por defecto, y no deja crear sin equipo", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    expect((sheet.getByRole("textbox", { name: /Solicitante/ }) as HTMLInputElement).value).toBe("Ana Pérez")
    expect(sheet.getByRole("button", { name: /Fecha de la orden/ }).textContent).toContain("02-11-2026")
    expect((sheet.getByRole("button", { name: "Crear orden" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("SIM-OT-7: con el equipo ya dado (la ficha) se muestra como dato de sólo lectura, sin buscador, y el alta lo manda", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "x" })
    render(<NewWorkOrderCta {...BASE} defaultVehicleId="veh-1" />)
    const sheet = await openSheet()
    expect(sheet.queryByRole("combobox", { name: /Equipo/ })).toBeNull()
    const equipo = sheet.getByRole("textbox", { name: /Equipo/ }) as HTMLInputElement
    expect(equipo.value).toBe("KA-135 · RBYD-98")
    expect(equipo.readOnly).toBe(true)
    fireEvent.change(sheet.getByRole("textbox", { name: /Reparación/ }), { target: { value: "Pierde aceite" } })
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    await waitFor(() => expect(createWorkOrderAction).toHaveBeenCalled())
    const form = createWorkOrderAction.mock.calls[0]![1] as FormData
    expect(JSON.parse(String(form.get("payload"))).vehicleId).toBe("veh-1")
  })

  it("SIM-OT-12: fecha, solicitante, observaciones y la faena que paga van plegados en «Más datos de la orden», con lo vigente en el rótulo", async () => {
    render(<NewWorkOrderCta {...BASE} defaultVehicleId="veh-1" />)
    const sheet = await openSheet()
    const fold = sheet.getByText(/^Más datos de la orden/).closest("details")!
    expect(fold.open).toBe(false)
    expect(fold.textContent).toContain("02-11-2026 · Pide Ana Pérez")
    for (const name of [/Solicitante/, /Observaciones/, /Faena que paga la orden/]) {
      expect(fold.contains(sheet.getByRole("textbox", { name }))).toBe(true)
    }
    expect(fold.contains(sheet.getByRole("button", { name: /Fecha de la orden/ }))).toBe(true)
    // Una observación escrita se dice en el rótulo, sin abrirlo.
    fireEvent.change(sheet.getByRole("textbox", { name: /Observaciones/ }), { target: { value: "Urge" } })
    expect(fold.querySelector("summary")?.textContent).toContain("con observaciones")
    // Un solicitante vacío lo abre solo: es obligatorio y no puede quedar escondido.
    fireEvent.change(sheet.getByRole("textbox", { name: /Solicitante/ }), { target: { value: "" } })
    expect(fold.open).toBe(true)
  })

  it("la OT no pide costo: ni mano de obra ni costo total (decisión 2026-11-17)", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    expect(sheet.queryByLabelText(/Costo/)).toBeNull()
    expect(sheet.queryByText(/mano de obra|Costo total/i)).toBeNull()
  })

  it("el selector de mecánico sólo existe para quien administra las OT", async () => {
    const { unmount } = render(<NewWorkOrderCta {...BASE} />)
    expect((await openSheet()).queryByText(/Mecánico \(opcional\)/)).toBeNull()
    unmount()
    render(<NewWorkOrderCta {...BASE} mechanics={[{ id: "u-1", name: "Marta Lillo", worksiteNames: ["Santa Fe"] }]} />)
    expect((await openSheet()).getByText("Mecánico (opcional)")).toBeTruthy()
  })

  it("al crear la orden ya asignada, cada mecánico dice si tiene la app conectada (AV-7, F9)", async () => {
    render(<NewWorkOrderCta {...BASE} mechanics={[
      { id: "u-1", name: "Marta Lillo", worksiteNames: ["Santa Fe"], appState: { connected: false, lastUsedAt: null } },
      { id: "u-2", name: "Javier Roa", worksiteNames: ["Biodiversa"], appState: { connected: true, lastUsedAt: null } },
      { id: "u-3", name: "Sin Dato", worksiteNames: [] },
    ]} />)
    const sheet = await openSheet()
    fireEvent.keyDown(sheet.getByRole("combobox", { name: /Mecánico/ }), { key: "Enter" })
    expect(await screen.findByRole("option", { name: "Marta Lillo · Santa Fe · Sin app conectada" })).toBeTruthy()
    expect(screen.getByRole("option", { name: "Javier Roa · Biodiversa · App conectada · todavía no sincroniza" })).toBeTruthy()
    // Sin el dato no se inventa nada.
    expect(screen.getByRole("option", { name: "Sin Dato" })).toBeTruthy()
  })

  it("quien gestiona sólo sus faenas parte con el mecánico de la faena del equipo ya elegido, y puede cambiarlo", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "x" })
    const mechanics = [
      { id: "m-1", name: "Javier Roa", worksiteNames: ["Biodiversa"] }, { id: "m-2", name: "Deivis González", worksiteNames: ["Biodiversa"] },
      { id: "m-3", name: "Pedro Fuentes", worksiteNames: ["Santa Fe"] },
    ]
    const worksiteMechanics = [
      { id: "m-1", name: "Javier Roa", worksiteId: "ws-1" }, { id: "m-2", name: "Deivis González", worksiteId: "ws-1" },
      { id: "m-3", name: "Pedro Fuentes", worksiteId: "ws-2" },
    ]
    render(<NewWorkOrderCta {...BASE} mechanics={mechanics} worksiteMechanics={worksiteMechanics} />)
    const sheet = await openSheet()
    const pick = async (name: RegExp) => {
      fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
      fireEvent.mouseDown(await screen.findByRole("option", { name }))
    }
    const selector = () => sheet.getByRole("combobox", { name: /Mecánico/ })
    // Santa Fe tiene uno solo: queda propuesto. No se repite el aviso de quien no gestiona.
    await pick(/EX-04/)
    expect(selector().textContent).toContain("Pedro Fuentes")
    expect(sheet.queryByTestId("ot-mecanico-faena")).toBeNull()
    // Biodiversa tiene dos: no se adivina, y el de la faena anterior no se arrastra.
    await pick(/KA-135 · RBYD-98/)
    expect(selector().textContent).toContain("Dejar por asignar")
    // De vuelta en Santa Fe, lo propuesto es lo que se envía.
    await pick(/EX-04/)
    fireEvent.change(sheet.getByRole("textbox", { name: /Reparación/ }), { target: { value: "Pierde aceite" } })
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    await waitFor(() => expect(createWorkOrderAction).toHaveBeenCalled())
    expect(JSON.parse(String((createWorkOrderAction.mock.calls[0]![1] as FormData).get("payload"))).assignedToUserId).toBe("m-3")
  })

  it("desde la ficha, con el equipo ya dado, el mecánico de su faena también viene propuesto", async () => {
    render(<NewWorkOrderCta {...BASE} defaultVehicleId="veh-2" mechanics={[{ id: "m-3", name: "Pedro Fuentes", worksiteNames: ["Santa Fe"] }]} worksiteMechanics={[{ id: "m-3", name: "Pedro Fuentes", worksiteId: "ws-2" }]} />)
    expect((await openSheet()).getByRole("combobox", { name: /Mecánico/ }).textContent).toContain("Pedro Fuentes")
  })

  it("quien sólo crea (sin gestionar) ve a quién queda asignada: el mecánico de la faena del equipo, a elegir si hay varios", async () => {
    const worksiteMechanics = [
      { id: "m-1", name: "Javier Roa", worksiteId: "ws-1" },
      { id: "m-2", name: "Deivis González", worksiteId: "ws-1" },
      { id: "m-3", name: "Pedro Fuentes", worksiteId: "ws-2" },
    ]
    render(<NewWorkOrderCta {...BASE} worksiteMechanics={worksiteMechanics} />)
    const sheet = await openSheet()
    const pick = async (name: RegExp) => {
      fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
      fireEvent.mouseDown(await screen.findByRole("option", { name }))
    }
    // Sin equipo todavía no se sabe la faena.
    expect(sheet.queryByText(/Se asigna a/)).toBeNull()
    // Santa Fe tiene un solo mecánico: se asigna sin preguntar.
    await pick(/EX-04/)
    expect(sheet.getByTestId("ot-mecanico-faena").textContent).toContain("Se asigna a Pedro Fuentes")
    // Biodiversa tiene dos: hay que elegir, y sólo entre ellos.
    await pick(/KA-135 · RBYD-98/)
    expect(sheet.queryByTestId("ot-mecanico-faena")).toBeNull()
    expect(sheet.getByText("Mecánico")).toBeTruthy()
    expect(sheet.getByText(/Mecánicos de Biodiversa/)).toBeTruthy()
  })

  it("si la faena del equipo no tiene mecánico, avisa que queda por asignar", async () => {
    render(<NewWorkOrderCta {...BASE} worksiteMechanics={[]} />)
    const sheet = await openSheet()
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: /EX-04/ }))
    expect(sheet.getByTestId("ot-mecanico-faena").textContent).toContain("Santa Fe no tiene mecánico")
  })

  it("las dos listas de ítems aparecen según el tipo y se detienen en 12 líneas", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    expect(sheet.queryByText("Mantenciones solicitadas o asignadas en taller")).toBeNull()
    fireEvent.click(sheet.getByRole("button", { name: "Las dos" }))
    expect(sheet.getByText("Mantenciones solicitadas o asignadas en taller")).toBeTruthy()
    const add = sheet.getAllByRole("button", { name: "Agregar línea" })[1]!
    for (let i = 0; i < 14; i++) fireEvent.click(add)
    expect(sheet.getByText("12/12")).toBeTruthy()
    expect((add as HTMLButtonElement).disabled).toBe(true)
  })

  it("envía el JSON del createWorkOrderSchema en `payload`, con un clientRequestId y sin líneas vacías, y navega al detalle", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: true, message: "OT OT-BIO-0003 creada", data: { id: "ot-3", folio: "OT-BIO-0003" } })
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: /KA-135 · RBYD-98/ }))
    fireEvent.change(sheet.getByRole("textbox", { name: /^Reparación/ }), { target: { value: "Pierde aceite por el cárter" } })
    fireEvent.click(sheet.getAllByRole("button", { name: "Agregar línea" })[0]!)
    fireEvent.click(sheet.getAllByRole("button", { name: "Agregar línea" })[0]!)
    fireEvent.change(sheet.getByRole("textbox", { name: "Trabajos anexos (reparación), línea 1" }), { target: { value: "Cambiar pastillas de freno" } })
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))

    await waitFor(() => expect(createWorkOrderAction).toHaveBeenCalled())
    const formData = createWorkOrderAction.mock.calls[0]![1] as FormData
    const payload = JSON.parse(String(formData.get("payload")))
    expect(payload).toMatchObject({
      vehicleId: "veh-1", repair: true, maintenance: false, requestDate: "2026-11-02", requesterName: "Ana Pérez",
      repairDescription: "Pierde aceite por el cárter", observations: null, annexItems: ["Cambiar pastillas de freno"], maintenanceItems: [], assignedToUserId: null,
    })
    expect(payload).not.toHaveProperty("totalCost")
    expect(payload.clientRequestId).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(push).toHaveBeenCalledWith("/mantencion/ot/ot-3"))
  })

  it("OT-5: los ítems de un tipo desmarcado no se envían, y el error de un campo oculto se ve como mensaje general", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { maintenanceItems: ["Cada ítem necesita al menos 3 caracteres."] } })
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: /EX-04/ }))
    fireEvent.change(sheet.getByRole("textbox", { name: /^Reparación/ }), { target: { value: "Pierde aceite por el cárter" } })
    fireEvent.click(sheet.getByRole("button", { name: "Las dos" }))
    fireEvent.click(sheet.getAllByRole("button", { name: "Agregar línea" })[1]!)
    fireEvent.change(sheet.getByRole("textbox", { name: "Mantenciones solicitadas o asignadas en taller, línea 1" }), { target: { value: "ab" } })
    fireEvent.click(sheet.getByRole("button", { name: "Reparación" }))
    expect(sheet.queryByText("Mantenciones solicitadas o asignadas en taller")).toBeNull()
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    await waitFor(() => expect(createWorkOrderAction).toHaveBeenCalled())
    const payload = JSON.parse(String((createWorkOrderAction.mock.calls[0]![1] as FormData).get("payload")))
    expect(payload).toMatchObject({ maintenance: false, maintenanceItems: [] })
    const alert = await sheet.findByRole("alert")
    expect(alert.textContent).toContain("Cada ítem necesita al menos 3 caracteres.")
  })

  it("un error del servidor queda en el formulario, bajo su campo", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { repairDescription: ["Describe la reparación que se pide."] } })
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: /EX-04/ }))
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    expect((await sheet.findByText("Describe la reparación que se pide.")).getAttribute("role")).toBe("alert")
    expect(push).not.toHaveBeenCalled()
  })
})

describe("«Nueva orden»: parte del equipo y si puede seguir trabajando (2026-12-31)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  const payloadOfCall = () => JSON.parse(String((createWorkOrderAction.mock.calls[0]![1] as FormData).get("payload")))

  it("las partes viajan en el orden del catálogo y la respuesta de «¿Puede seguir trabajando?» en su campo", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "x" })
    render(<NewWorkOrderCta {...BASE} defaultVehicleId="veh-1" />)
    const sheet = await openSheet()
    fireEvent.click(sheet.getByRole("button", { name: "Frenos" }))
    fireEvent.click(sheet.getByRole("button", { name: "Motor" }))
    fireEvent.click(sheet.getByRole("radio", { name: "No, queda detenido" }))
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    await waitFor(() => expect(createWorkOrderAction).toHaveBeenCalled())
    expect(payloadOfCall()).toMatchObject({ affectedSystems: ["motor", "frenos"], canKeepWorking: false })
  })

  it("«¿Puede seguir trabajando?» se pregunta con Reparación y con Las dos, no con Mantención (y entonces viaja null)", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "x" })
    render(<NewWorkOrderCta {...BASE} defaultVehicleId="veh-1" />)
    const sheet = await openSheet()
    expect(sheet.getByText("¿Puede seguir trabajando?")).toBeTruthy()
    fireEvent.click(sheet.getByRole("radio", { name: "Sí, sigue trabajando" }))
    fireEvent.click(sheet.getByRole("button", { name: "Frenos" }))
    fireEvent.click(sheet.getByRole("button", { name: "Las dos" }))
    expect(sheet.getByText("¿Puede seguir trabajando?")).toBeTruthy()
    fireEvent.click(sheet.getByRole("button", { name: "Mantención" }))
    expect(sheet.queryByText("¿Puede seguir trabajando?")).toBeNull()
    // Cambiar de ida y vuelta no borra lo marcado; sólo deja de viajar la respuesta mientras no hay reparación.
    expect(sheet.getByRole("button", { name: "Frenos" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(sheet.getAllByRole("button", { name: "Agregar línea" })[0]!)
    fireEvent.change(sheet.getByRole("textbox", { name: "Mantenciones solicitadas o asignadas en taller, línea 1" }), { target: { value: "Cambio de aceite" } })
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    await waitFor(() => expect(createWorkOrderAction).toHaveBeenCalled())
    expect(payloadOfCall()).toMatchObject({ repair: false, maintenance: true, canKeepWorking: null, affectedSystems: ["frenos"] })
    fireEvent.click(sheet.getByRole("button", { name: "Reparación" }))
    expect(sheet.getByRole("radio", { name: "Sí, sigue trabajando" }).getAttribute("aria-checked")).toBe("true")
    expect(sheet.getByRole("button", { name: "Frenos" }).getAttribute("aria-pressed")).toBe("true")
  })

  it("un error del servidor de «¿Puede seguir trabajando?» se ve junto a la pregunta", async () => {
    createWorkOrderAction.mockResolvedValue({
      ok: false, message: "Revisa los campos marcados.",
      fieldErrors: { canKeepWorking: ["Indica si el equipo puede seguir trabajando."] },
    })
    render(<NewWorkOrderCta {...BASE} defaultVehicleId="veh-1" />)
    const sheet = await openSheet()
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    const alert = await sheet.findByText("Indica si el equipo puede seguir trabajando.")
    expect(alert.getAttribute("role")).toBe("alert")
    expect(sheet.getByRole("radiogroup", { name: "¿Puede seguir trabajando?" }).getAttribute("aria-describedby")).toBe(alert.id)
  })

  it("el preset de mantención precarga el ítem y las partes elegidas", async () => {
    render(
      <NewWorkOrderCta
        {...BASE}
        defaultVehicleId="veh-1"
        preset={{ repair: false, maintenance: true, affectedSystems: ["frenos", "motor"], maintenanceItems: ["Cambio de aceite"] }}
      />,
    )
    const sheet = await openSheet()
    expect(sheet.getByRole("button", { name: "Mantención" }).getAttribute("aria-pressed")).toBe("true")
    expect(sheet.getByText("¿En qué parte se trabaja?")).toBeTruthy()
    expect(sheet.queryByText("¿Puede seguir trabajando?")).toBeNull()
    expect((sheet.getByRole("textbox", { name: "Mantenciones solicitadas o asignadas en taller, línea 1" }) as HTMLInputElement).value).toBe("Cambio de aceite")
    expect(sheet.getByRole("button", { name: "Motor" }).getAttribute("aria-pressed")).toBe("true")
    expect(sheet.getByRole("button", { name: "Frenos" }).getAttribute("aria-pressed")).toBe("true")
  })

  it("con onCreated no navega y recibe id y folio; sin ella navega al detalle como antes", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: true, message: "OT OT-BIO-0003 creada", data: { id: "ot-3", folio: "OT-BIO-0003" } })
    const onCreated = vi.fn()
    const { unmount } = render(<NewWorkOrderCta {...BASE} defaultVehicleId="veh-1" onCreated={onCreated} />)
    let sheet = await openSheet()
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "ot-3", folio: "OT-BIO-0003" }))
    expect(push).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    unmount()

    render(<NewWorkOrderCta {...BASE} defaultVehicleId="veh-1" />)
    sheet = await openSheet()
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/mantencion/ot/ot-3"))
  })

  it("un equipo con orugas dice «Orugas» en lugar de «Neumáticos»", async () => {
    render(<NewWorkOrderCta {...BASE} defaultVehicleId="veh-2" />)
    const sheet = await openSheet()
    expect(sheet.getByRole("button", { name: "Orugas" })).toBeTruthy()
    expect(sheet.queryByRole("button", { name: "Neumáticos" })).toBeNull()
  })

  it("al cerrar, el foco vuelve al botón que abrió la hoja", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const trigger = screen.getByRole("button", { name: /Nueva orden/ })
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    trigger.focus()
    fireEvent.click(trigger)
    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    await screen.findByRole("dialog")
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})

describe("buildCreatePayload", () => {
  const values = {
    vehicleId: "veh-1", repair: false, maintenance: true, requestDate: "2026-11-02", requesterName: "  Ana  ", repairDescription: "ignorada", observations: "  ",
    annexItems: ["x"], maintenanceItems: [" Cambio de aceite ", "", "  "], assignedToUserId: "",
    actionType: "" as const, specialties: [] as never[], executionWorksiteId: "",
    affectedSystems: [] as never[], canKeepWorking: null,
  }
  it("descarta la reparación y sus ítems si no se marcó (OT-5), recorta textos y quita líneas vacías", () => {
    expect(buildCreatePayload(values, "cid")).toEqual({
      clientRequestId: "cid", vehicleId: "veh-1", repair: false, maintenance: true, requestDate: "2026-11-02", requesterName: "Ana", repairDescription: null,
      observations: null, annexItems: [], maintenanceItems: ["Cambio de aceite"], assignedToUserId: null,
      actionType: null, specialties: [], executionWorksiteId: null,
      affectedSystems: [], canKeepWorking: null,
    })
  })

  it("manda las partes y, sin reparación, la respuesta viaja como null", () => {
    expect(buildCreatePayload({ ...values, repair: true, maintenance: false, affectedSystems: ["motor", "frenos"], canKeepWorking: false }, "cid")).toMatchObject({
      affectedSystems: ["motor", "frenos"], canKeepWorking: false,
    })
    expect(buildCreatePayload({ ...values, repair: false, maintenance: true, affectedSystems: ["motor"], canKeepWorking: false }, "cid")).toMatchObject({
      affectedSystems: ["motor"], canKeepWorking: null,
    })
  })

  it("los ítems de «Mantención» tampoco viajan si esa casilla está desmarcada", () => {
    expect(buildCreatePayload({ ...values, repair: true, maintenance: false, annexItems: [" a revisar "], maintenanceItems: ["oculto"] }, "cid")).toMatchObject({
      annexItems: ["a revisar"], maintenanceItems: [],
    })
  })

  it("lleva el tipo de acción, las especialidades y la faena de ejecución", () => {
    expect(buildCreatePayload({ ...values, actionType: "preventiva", specialties: ["mecanica", "soldadura"], executionWorksiteId: "ws-2" }, "cid")).toMatchObject({
      actionType: "preventiva", specialties: ["mecanica", "soldadura"], executionWorksiteId: "ws-2",
    })
  })

})

describe("withRequestKind: lo que se pide marca las casillas y deduce el tipo de acción", () => {
  const base = { repair: true, maintenance: false, actionType: "correctiva" as const }

  it("reparación = correctiva, mantención = preventiva, las dos = sin deducir", () => {
    expect(withRequestKind(base, "mantencion")).toEqual({ repair: false, maintenance: true, actionType: "preventiva" })
    expect(withRequestKind(base, "ambas")).toEqual({ repair: true, maintenance: true, actionType: "" })
    expect(withRequestKind({ repair: true, maintenance: true, actionType: "" as const }, "reparacion")).toEqual(base)
  })

  it("un tipo elegido a mano que no es el deducido no se pisa", () => {
    expect(withRequestKind({ ...base, actionType: "predictiva" as const }, "mantencion")).toEqual({ repair: false, maintenance: true, actionType: "predictiva" })
    expect(withRequestKind({ repair: true, maintenance: true, actionType: "correctiva" as const }, "mantencion").actionType).toBe("correctiva")
  })

  it("requestKindOf lee las casillas", () => {
    expect(requestKindOf({ repair: true, maintenance: false })).toBe("reparacion")
    expect(requestKindOf({ repair: false, maintenance: true })).toBe("mantencion")
    expect(requestKindOf({ repair: true, maintenance: true })).toBe("ambas")
    expect(requestKindOf({ repair: false, maintenance: false })).toBeNull()
  })
})

describe("«Nueva orden»: una sola pregunta de clasificación a la vista (crítica 2026-12-01, P2)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  const pressed = (sheet: ReturnType<typeof within>, name: string) => sheet.getByRole("button", { name }).getAttribute("aria-pressed")
  const summary = (sheet: ReturnType<typeof within>) => sheet.getByText(/^Más opciones/).textContent

  it("«¿Qué se pide?» reemplaza a las casillas; el tipo de acción se deduce y se lee en «Más opciones», sin nota que se contradiga", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    expect(sheet.getByText("¿Qué se pide?")).toBeTruthy()
    expect(sheet.queryByRole("checkbox", { name: "Reparación" })).toBeNull()
    expect(sheet.queryByRole("checkbox", { name: "Mantención" })).toBeNull()
    expect(sheet.queryByText(/Al elegirla se marca/)).toBeNull()
    expect(pressed(sheet, "Reparación")).toBe("true")
    expect(summary(sheet)).toContain("Tipo de acción: Correctiva")
    fireEvent.click(sheet.getByRole("button", { name: "Mantención" }))
    expect(pressed(sheet, "Mantención")).toBe("true")
    expect(summary(sheet)).toContain("Tipo de acción: Preventiva")
    fireEvent.click(sheet.getByRole("button", { name: "Las dos" }))
    expect(summary(sheet)).toContain("Tipo de acción: Sin clasificar")
    // En el alta no hay avisos de lo que se borra.
    expect(sheet.queryByRole("status")?.textContent ?? "").toBe("")
  })

  it("elegir el tipo en «Más opciones» no cambia lo que se pide, y cambiar lo que se pide no pisa un tipo elegido a mano", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.click(sheet.getByRole("combobox", { name: /Tipo de acción/ }))
    fireEvent.click(await screen.findByRole("option", { name: "Predictiva" }))
    expect(pressed(sheet, "Reparación")).toBe("true")
    fireEvent.click(sheet.getByRole("button", { name: "Mantención" }))
    expect(summary(sheet)).toContain("Tipo de acción: Predictiva")
    expect(sheet.getByText("Por lo que se pide sería preventiva.")).toBeTruthy()
  })

  it("el tipo deducido viaja en el payload: una reparación sale correctiva", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "x" })
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: /EX-04/ }))
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    await waitFor(() => expect(createWorkOrderAction).toHaveBeenCalled())
    const payload = JSON.parse(String((createWorkOrderAction.mock.calls[0]![1] as FormData).get("payload")))
    expect(payload).toMatchObject({ repair: true, maintenance: false, actionType: "correctiva" })
  })

  it("con el tipo obligatorio y «Las dos», «Más opciones» se abre sola para elegirlo", async () => {
    render(<NewWorkOrderCta {...BASE} actionTypeRequired />)
    const sheet = await openSheet()
    const details = sheet.getByText(/^Más opciones/).closest("details")!
    expect(details.open).toBe(false)
    fireEvent.click(sheet.getByRole("button", { name: "Las dos" }))
    expect(details.open).toBe(true)
    expect(sheet.getByText("Con reparación y mantención no se deduce: elígelo.")).toBeTruthy()
  })

  it("un error del servidor en un campo de «Más opciones» la abre, para que se vea bajo su campo", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { actionType: ["Elige el tipo de acción: preventiva, correctiva o predictiva."] } })
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: /EX-04/ }))
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    expect(await sheet.findByText("Elige el tipo de acción: preventiva, correctiva o predictiva.")).toBeTruthy()
    expect(sheet.getByText(/^Más opciones/).closest("details")!.open).toBe(true)
  })

  it("el aviso de lo que se borra sólo existe al editar: en el alta no hay nada guardado que perder", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.change(sheet.getByRole("textbox", { name: /^Reparación/ }), { target: { value: "Fuga de aceite" } })
    fireEvent.click(sheet.getByRole("button", { name: "Mantención" }))
    expect(sheet.queryByText(/Al guardar se borra/)).toBeNull()
  })
})

describe("discardNotices (OT4-6)", () => {
  const base = { repair: true, maintenance: true, repairDescription: "", annexItems: [] as string[], maintenanceItems: [] as string[] }

  it("sin tipos desmarcados, o desmarcados sin contenido, no avisa nada", () => {
    expect(discardNotices(base)).toEqual({ repair: null, maintenance: null })
    expect(discardNotices({ ...base, repair: false, repairDescription: "   ", annexItems: ["", "  "] })).toEqual({ repair: null, maintenance: null })
    // Con la casilla marcada el contenido viaja: no se pierde.
    expect(discardNotices({ ...base, repairDescription: "Fuga", annexItems: ["a"], maintenanceItems: ["b"] })).toEqual({ repair: null, maintenance: null })
  })

  it("dice qué se borra, con el verbo y los números concordados", () => {
    expect(discardNotices({ ...base, repair: false, repairDescription: "Fuga" }).repair).toBe("Al guardar se borra la descripción.")
    expect(discardNotices({ ...base, repair: false, annexItems: ["a"] }).repair).toBe("Al guardar se borra 1 trabajo anexo.")
    expect(discardNotices({ ...base, repair: false, annexItems: ["a", " b "] }).repair).toBe("Al guardar se borran 2 trabajos anexos.")
    expect(discardNotices({ ...base, repair: false, repairDescription: "Fuga", annexItems: ["a", "b"] }).repair).toBe("Al guardar se borran la descripción y 2 trabajos anexos.")
    expect(discardNotices({ ...base, repair: false, repairDescription: "Fuga", annexItems: ["a"] }).repair).toBe("Al guardar se borran la descripción y 1 trabajo anexo.")
    expect(discardNotices({ ...base, maintenance: false, maintenanceItems: ["a"] }).maintenance).toBe("Al guardar se borra 1 mantención solicitada.")
    expect(discardNotices({ ...base, maintenance: false, maintenanceItems: ["a", "b", ""] }).maintenance).toBe("Al guardar se borran 2 mantenciones solicitadas.")
  })
})

describe("clasificación Trinorma en el formulario", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("muestra la faena que paga la orden (la del equipo) (no editable) y marca el tipo como obligatorio con el interruptor", async () => {
    render(<NewWorkOrderCta {...BASE} actionTypeRequired worksites={[{ id: "ws-1", name: "Biodiversa" }, { id: "ws-2", name: "Santa Fe" }]} />)
    const sheet = await openSheet()
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: /KA-135 · RBYD-98/ }))
    const imputation = sheet.getByRole("textbox", { name: /Faena que paga la orden/ }) as HTMLInputElement
    expect(imputation.value).toBe("Biodiversa")
    expect(imputation.readOnly).toBe(true)
    expect(sheet.getByText("Tipo de acción").parentElement?.textContent).toContain("*")
    expect(sheet.getByText("Faena de ejecución (opcional)")).toBeTruthy()
  })

  it("las especialidades viajan en el payload", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "x" })
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: /EX-04/ }))
    fireEvent.click(sheet.getByRole("checkbox", { name: "Eléctrica" }))
    fireEvent.click(sheet.getByRole("checkbox", { name: "Mecánica" }))
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    await waitFor(() => expect(createWorkOrderAction).toHaveBeenCalled())
    const payload = JSON.parse(String((createWorkOrderAction.mock.calls[0]![1] as FormData).get("payload")))
    expect(payload.specialties).toEqual(["mecanica", "electrica"])
    expect(payload.actionType).toBe("correctiva")
  })
})

describe("«Nueva orden»: revisión de cambios (2026-11-29)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  async function pickEquipment(sheet: ReturnType<typeof within>, label: RegExp) {
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: label }))
  }

  it("UI-OT-5: Enter en una línea de trabajo agrega otra con el foco y no envía la orden", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    await pickEquipment(sheet, /EX-04/)
    fireEvent.click(sheet.getAllByRole("button", { name: "Agregar línea" })[0]!)
    const first = sheet.getByRole("textbox", { name: /línea 1$/ })
    fireEvent.change(first, { target: { value: "Cambiar pastillas" } })
    fireEvent.keyDown(first, { key: "Enter" })
    const second = sheet.getByRole("textbox", { name: /línea 2$/ })
    await waitFor(() => expect(document.activeElement).toBe(second))
    expect(createWorkOrderAction).not.toHaveBeenCalled()
  })

  it("UI-OT-6: con texto escrito, Cancelar pregunta antes de descartar; «Seguir editando» conserva lo escrito", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.change(sheet.getByRole("textbox", { name: /Solicitante/ }), { target: { value: "Otra persona" } })
    fireEvent.click(sheet.getByRole("button", { name: "Cancelar" }))
    expect(await screen.findByText("¿Descartar los cambios?")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Seguir editando" }))
    await waitFor(() => expect(screen.queryByText("¿Descartar los cambios?")).toBeNull())
    expect((sheet.getByRole("textbox", { name: /Solicitante/ }) as HTMLInputElement).value).toBe("Otra persona")
    fireEvent.click(sheet.getByRole("button", { name: "Cancelar" }))
    fireEvent.click(await screen.findByRole("button", { name: "Descartar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("UI-OT-15: al reabrir «Nueva orden» tras un envío fallido, el error del intento anterior no reaparece", async () => {
    createWorkOrderAction.mockResolvedValue({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { repairDescription: ["Describe la reparación que se pide."] } })
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    await pickEquipment(sheet, /EX-04/)
    fireEvent.click(sheet.getByRole("button", { name: "Crear orden" }))
    expect(await sheet.findByText("Describe la reparación que se pide.")).toBeTruthy()
    fireEvent.click(sheet.getByRole("button", { name: "Cancelar" }))
    fireEvent.click(await screen.findByRole("button", { name: "Descartar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    const reopened = await openSheet()
    expect(reopened.queryByText("Describe la reparación que se pide.")).toBeNull()
    expect((reopened.getByRole("button", { name: "Crear orden" }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe("«Nueva orden»: foco al quitar la última línea (UI-OT-23)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("quitar la última línea de trabajo lleva el foco a «Agregar línea»", async () => {
    render(<NewWorkOrderCta {...BASE} />)
    const sheet = await openSheet()
    fireEvent.focus(sheet.getByRole("combobox", { name: /Equipo/ }))
    fireEvent.mouseDown(await screen.findByRole("option", { name: /EX-04/ }))
    const add = sheet.getAllByRole("button", { name: "Agregar línea" })[0]!
    fireEvent.click(add)
    fireEvent.click(add)
    fireEvent.click(sheet.getByRole("button", { name: /^Quitar la línea 2 de / }))
    await waitFor(() => expect(document.activeElement).toBe(sheet.getAllByRole("button", { name: "Agregar línea" })[0]))
  })
})
