// @vitest-environment jsdom
/**
 * SRE-3 (F64/M23): Entregas ofrece y vincula las solicitudes que el stock cubre.
 *
 * El bodeguero ya tiene el EPP en la bodega y la solicitud dice «falta comprar». Estas pruebas fijan
 * lo que el formulario hace para que entregue CONTRA la solicitud y la cierre: ofrece sólo las que
 * el stock cubre enteras (y que se pueden entregar a ese trabajador), fija la cantidad en lo pedido
 * y deja el vínculo en la línea. El servidor vuelve a validar todo; esto es sólo la mitad de la
 * pantalla.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { PropsWithChildren } from "react"
import { INITIAL_STATE } from "@/lib/form-state"
import { toast } from "@/lib/toast"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("./actions", () => ({
  registerWorkerDeliveryAction: vi.fn(async () => INITIAL_STATE),
  deliveryAdvisoriesAction: vi.fn(async () => ({ ok: true, canInitialLoad: false, messages: [] as string[], trainingPending: false })),
}))

vi.mock("@/components/prevention/signature-capture", () => ({
  SignatureCapture: () => <div>Firma</div>,
}))

vi.mock("@/components/ui/submit-button", () => ({
  SubmitButton: ({ label, disabled }: { label: string; disabled?: boolean }) => (
    <button type="submit" disabled={disabled}>{label}</button>
  ),
}))

vi.mock("@/components/ui/date-picker", () => ({
  DatePicker: ({ min, max, ...props }: { min?: string; max?: string; [key: string]: unknown }) => (
    <input data-testid="delivery-date-picker" min={min} max={max} {...props} />
  ),
}))

vi.mock("@/components/ui/select", () => ({
  Select: ({ children, value, onValueChange }: PropsWithChildren<{ value?: string; onValueChange?: (value: string) => void }>) => (
    <select data-testid="select" value={value} onChange={(event) => onValueChange?.(event.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: PropsWithChildren) => <>{children}</>,
  SelectItem: ({ children, value, disabled }: PropsWithChildren<{ value: string; disabled?: boolean }>) => (
    <option value={value} disabled={disabled}>{children}</option>
  ),
}))

beforeEach(() => { vi.mocked(toast.error).mockClear() })
afterEach(cleanup)

import { DeliveryForm } from "./delivery-form"
import type { StockCoverableRequestItem } from "./delivery-form.types"

const worker = (id: string, name: string) => ({
  id, name, worksiteId: "faena-1", worksiteName: "Faena Santa Fe", position: "Operario", rut: null,
  sizeTop: null, sizeBottom: null, sizeShoe: null, sizeGloves: null, sizeHelmet: null,
})

const stockProducts = [{
  sourceWorksiteId: "faena-1", productId: "helmet", productName: "Casco dieléctrico", productSku: "EPP-001", isEpp: true,
  unitOfMeasure: "unidad", stockQuantity: 10, familyId: "fam-helmet", familyName: null, sizeLabel: null, sizeAttributeName: null,
}]

const cover = (overrides: Partial<StockCoverableRequestItem> = {}): StockCoverableRequestItem => ({
  requestItemId: "item-1", requestId: "req-1", requestCode: "SOL-0001", worksiteId: "faena-1", status: "approved",
  productId: "helmet", productName: "Casco dieléctrico", productSku: "EPP-001", quantity: 2, unitOfMeasure: "unidad",
  workerId: null, workerName: null, requesterName: "Marta Pérez", urgency: "normal", stockQuantity: 10, ...overrides,
})

function renderForm(coverableItems: StockCoverableRequestItem[], extra: Partial<Parameters<typeof DeliveryForm>[0]> = {}) {
  return render(
    <DeliveryForm
      today="2026-12-14"
      worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
      workers={[worker("worker-1", "Andrea Rojas"), worker("worker-2", "Pedro Soto")]}
      stockProducts={stockProducts}
      coverableItems={coverableItems}
      initialSourceWorksiteId="faena-1"
      {...extra}
    />,
  )
}

/** El selector de la solicitud que se cierra; los demás selectores no lo contienen. */
const coverSelect = () => screen.queryAllByTestId("select").find((select) => within(select).queryByText("Entrega libre (sin solicitud)")) as HTMLSelectElement | undefined

function chooseWorkerAndProduct(workerId = "worker-1") {
  fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: workerId } })
  fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-helmet" } })
}

const itemsJson = (container: HTMLElement) => JSON.parse(
  (container.querySelector("input[name='itemsJson']") as HTMLInputElement).value,
) as Array<Record<string, unknown>>

describe("Entregas ofrece las solicitudes que el stock cubre (SRE-3)", () => {
  it("sin solicitudes que el stock cubra, el formulario es el de siempre", () => {
    renderForm([])
    chooseWorkerAndProduct()
    expect(coverSelect()).toBeUndefined()
  })

  it("ofrece la solicitud abierta del producto elegido, con lo pedido, quién la pidió y dónde está", () => {
    renderForm([cover()])
    expect(coverSelect()).toBeUndefined() // todavía no hay producto elegido
    chooseWorkerAndProduct()

    const select = coverSelect()!
    expect(select).toBeDefined()
    expect(within(select).getByText(/SOL-0001 · 2 unidades · pedida por Marta Pérez · aprobada/)).toBeDefined()
    expect(screen.getByText(/Hay pedidos abiertos de este producto que el stock cubre completos/)).toBeDefined()
  })

  it("no ofrece una solicitud de otro producto ni de otra bodega", () => {
    renderForm([
      cover({ requestItemId: "item-otro-producto", productId: "gloves" }),
      cover({ requestItemId: "item-otra-faena", worksiteId: "faena-2" }),
    ])
    chooseWorkerAndProduct()
    expect(coverSelect()).toBeUndefined()
  })

  it("una solicitud pedida para otro trabajador sólo se ofrece cuando se elige a ese trabajador", () => {
    renderForm([cover({ workerId: "worker-2", workerName: "Pedro Soto" })])
    chooseWorkerAndProduct("worker-1")
    expect(coverSelect()).toBeUndefined()

    fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-2" } })
    expect(coverSelect()).toBeDefined()
  })

  it("al elegir la solicitud, la cantidad queda fija en lo pedido y la línea lleva el vínculo", () => {
    const { container } = renderForm([cover()])
    chooseWorkerAndProduct()

    fireEvent.change(coverSelect()!, { target: { value: "item-1" } })
    const quantity = screen.getByLabelText(/^Cantidad/) as HTMLInputElement
    expect(quantity.value).toBe("2")
    expect(quantity.disabled).toBe(true)
    expect(screen.getByText(/Entrega exactamente 2 unidades y deja SOL-0001 cubierta/)).toBeDefined()

    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))

    expect(itemsJson(container)).toEqual([expect.objectContaining({ productId: "helmet", quantity: 2, requestItemId: "item-1" })])
    expect(screen.getByText("Cierra la solicitud SOL-0001: Compras ya no la compra.")).toBeDefined()
    // La línea ya agregada no se ofrece otra vez ni se puede editar su cantidad.
    expect((screen.getByLabelText(/^Cantidad de Casco dieléctrico/) as HTMLInputElement).disabled).toBe(true)
  })

  it("sin elegir la solicitud, la entrega es libre y no lleva vínculo", () => {
    const { container } = renderForm([cover()])
    chooseWorkerAndProduct()

    fireEvent.change(screen.getByLabelText("Cantidad (máx. 10 unidades)"), { target: { value: "1" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))

    expect(itemsJson(container)).toEqual([expect.objectContaining({ productId: "helmet", quantity: 1, requestItemId: null })])
  })

  it("volver a «entrega libre» devuelve la cantidad editable", () => {
    renderForm([cover()])
    chooseWorkerAndProduct()
    fireEvent.change(coverSelect()!, { target: { value: "item-1" } })
    expect((screen.getByLabelText(/^Cantidad/) as HTMLInputElement).disabled).toBe(true)

    fireEvent.change(coverSelect()!, { target: { value: "__none" } })
    expect((screen.getByLabelText(/^Cantidad/) as HTMLInputElement).disabled).toBe(false)
  })

  it("cambiar al trabajador de otra solicitud quita la línea que la cerraba, y lo dice", () => {
    const { container } = renderForm([cover({ workerId: "worker-1", workerName: "Andrea Rojas" })])
    chooseWorkerAndProduct("worker-1")
    fireEvent.change(coverSelect()!, { target: { value: "item-1" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))
    expect(itemsJson(container)).toHaveLength(1)

    fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-2" } })

    expect(itemsJson(container)).toEqual([])
    expect(toast.error).toHaveBeenCalledWith("Se quitó una línea: la solicitud que cubría es de otro trabajador.")
  })

  it("abierto desde «Pedidos que el stock cubre», nace con la solicitud elegida, la cantidad fija y el trabajador de la solicitud", () => {
    const { container } = renderForm(
      [cover({ workerId: "worker-2", workerName: "Pedro Soto" })],
      { initialProductId: "helmet", initialRequestItemId: "item-1", initialQuantity: 2, initialWorkerId: "worker-2" },
    )

    expect(coverSelect()!.value).toBe("item-1")
    expect((screen.getByLabelText(/^Cantidad/) as HTMLInputElement).value).toBe("2")
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))
    expect(itemsJson(container)).toEqual([expect.objectContaining({ requestItemId: "item-1", quantity: 2 })])
  })
})
