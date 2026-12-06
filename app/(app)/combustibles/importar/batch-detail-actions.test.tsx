// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  formAction: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  refresh: vi.fn(),
}))

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react")
  return { ...actual, useActionState: () => [{ ok: true }, mocks.formAction] }
})
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }))
vi.mock("@/lib/toast", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }))
vi.mock("../actions-consumos", () => ({ linkConsumptionPlateAction: vi.fn() }))
vi.mock("../../actions-operaciones-batch", () => ({
  linkOperationVehicleAction: vi.fn(),
  linkOperationWorksiteAction: vi.fn(),
}))

const { LinkPlateForm } = await import("./batch-detail-actions")
const { LinkOperationVehicleForm, LinkOperationWorksiteForm } = await import("./operaciones/batch-detail-actions")

const VEHICLES = [
  { id: "veh-1", plate: "AB1234", code: "EQ-012", type: "Camión" },
  { id: "veh-2", plate: "CD5678", code: "EQ-099", type: "Excavadora" },
]

beforeEach(() => vi.clearAllMocks())

describe("LinkPlateForm", () => {
  it("nombra el combobox con la patente del lote y muestra código · patente · tipo", () => {
    render(<LinkPlateForm batchId="b-1" patente="AB1234" vehicles={VEHICLES} />)

    const input = screen.getByLabelText("Equipo para la patente AB1234")
    fireEvent.focus(input)
    expect(screen.getByRole("option", { name: /EQ-012 · AB1234/ })).toBeInTheDocument()
    expect(screen.getByRole("option", { name: /EQ-099 · CD5678/ })).toBeInTheDocument()
  })

  it("no vincula nada hasta confirmar, y la confirmación dice a qué equipo irá cada carga", () => {
    render(<LinkPlateForm batchId="b-1" patente="AB1234" vehicles={VEHICLES} />)

    const input = screen.getByLabelText("Equipo para la patente AB1234")
    fireEvent.focus(input)
    fireEvent.mouseDown(screen.getByRole("option", { name: /EQ-012 · AB1234/ }))
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    expect(mocks.formAction).not.toHaveBeenCalled()
    const dialog = screen.getByRole("dialog", { name: "Vincular la patente" })
    expect(dialog).toHaveTextContent("Todas las cargas de AB1234 de este archivo pasarán a EQ-012 · AB1234")
    expect(dialog).toHaveTextContent("los próximos reportes de tarjeta usarán el mismo vínculo")

    fireEvent.click(within(dialog).getByRole("button", { name: "Vincular" }))
    expect(mocks.formAction).toHaveBeenCalledTimes(1)
  })
})

describe("LinkOperationVehicleForm", () => {
  it("nombra el combobox con la patente y confirma antes de vincular", () => {
    render(<LinkOperationVehicleForm batchId="b-1" plate="CD5678" vehicles={VEHICLES} />)

    const input = screen.getByLabelText("Equipo para la patente CD5678")
    fireEvent.focus(input)
    fireEvent.mouseDown(screen.getByRole("option", { name: /EQ-099 · CD5678/ }))
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    expect(mocks.formAction).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog", { name: "Vincular la patente" })).toHaveTextContent("Todas las cargas de CD5678 de este archivo pasarán a EQ-099 · CD5678")
  })
})

describe("LinkOperationWorksiteForm", () => {
  it("nombra el combobox con la faena del archivo y confirma antes de vincular", () => {
    render(
      <LinkOperationWorksiteForm
        batchId="b-1"
        faenaNombre="Faena Norte"
        worksites={[{ id: "ws-1", name: "Faena Norte" }, { id: "ws-2", name: "Faena Sur" }]}
      />,
    )

    const input = screen.getByLabelText("Faena para Faena Norte")
    fireEvent.focus(input)
    fireEvent.mouseDown(screen.getByRole("option", { name: "Faena Sur" }))
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    expect(mocks.formAction).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog", { name: "Vincular la faena" })).toHaveTextContent("Todas las cargas de Faena Norte de este archivo pasarán a Faena Sur")
  })
})
