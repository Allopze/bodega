// @vitest-environment jsdom
/**
 * OFF-4 (M2/M27, D51): el borrador local de la ENTREGA. Guarda lo tecleado en este equipo, lo restaura revalidando contra el
 * stock y las solicitudes de hoy, no guarda firma ni archivos y no se envía solo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { PropsWithChildren } from "react"
import { INITIAL_STATE } from "@/lib/form-state"
import { readLocalFormDraft, writeLocalFormDraft } from "@/lib/pwa/local-form-draft"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  unstable_rethrow: () => {},
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("./actions", () => ({
  registerWorkerDeliveryAction: vi.fn(async () => INITIAL_STATE),
  deliveryAdvisoriesAction: vi.fn(async () => ({ ok: true, canInitialLoad: false, messages: [] as string[], trainingPending: false })),
}))
vi.mock("@/components/prevention/signature-capture", () => ({
  // La firma real escribe un campo `firmaTrabajador`: la prueba verifica que ese valor jamás llega al borrador.
  SignatureCapture: ({ onChange }: { onChange?: (value: string | null) => void }) => (
    <button type="button" onClick={() => onChange?.("data:image/png;base64,FIRMA-SECRETA")}>Firmar</button>
  ),
}))
vi.mock("@/components/ui/submit-button", () => ({
  SubmitButton: ({ label, disabled }: { label: string; disabled?: boolean }) => <button type="submit" disabled={disabled}>{label}</button>,
}))
vi.mock("@/components/ui/date-picker", () => ({
  DatePicker: ({ min, max, ...props }: { min?: string; max?: string; [key: string]: unknown }) => <input data-testid="delivery-date-picker" min={min} max={max} {...props} />,
}))
vi.mock("@/components/ui/select", () => ({
  Select: ({ children, value, onValueChange }: PropsWithChildren<{ value?: string; onValueChange?: (value: string) => void }>) => (
    <select data-testid="select" value={value} onChange={(event) => onValueChange?.(event.target.value)}>{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: PropsWithChildren) => <>{children}</>,
  SelectItem: ({ children, value, disabled }: PropsWithChildren<{ value: string; disabled?: boolean }>) => <option value={value} disabled={disabled}>{children}</option>,
}))

import { DeliveryForm } from "./delivery-form"
import { registerWorkerDeliveryAction } from "./actions"
import { buildDeliveryDraftValues, deliveryDraftKey, type DeliveryLine } from "./delivery-local-draft"
import type { StockCoverableRequestItem } from "./delivery-form.types"

const USER = "u-bodeguero"
// La apertura de estos casos trae la bodega precargada (`initialSourceWorksiteId`): es parte de la clave.
const KEY = deliveryDraftKey({ sourceWorksiteId: "faena-1" })
const TODAY = "2026-12-14"

const worker = (id: string, name: string, worksiteId = "faena-1") => ({
  id, name, worksiteId, worksiteName: worksiteId, position: "Operario", rut: null,
  sizeTop: null, sizeBottom: null, sizeShoe: null, sizeGloves: null, sizeHelmet: null,
})
const stockProducts = [
  { sourceWorksiteId: "faena-1", productId: "helmet", productName: "Casco dieléctrico", productSku: "EPP-001", isEpp: true, unitOfMeasure: "unidad", stockQuantity: 10, familyId: "fam-helmet", familyName: null, sizeLabel: null, sizeAttributeName: null },
  { sourceWorksiteId: "faena-1", productId: "gloves", productName: "Guantes", productSku: "EPP-002", isEpp: true, unitOfMeasure: "par", stockQuantity: 0, familyId: "fam-gloves", familyName: null, sizeLabel: null, sizeAttributeName: null },
]
const cover = (overrides: Partial<StockCoverableRequestItem> = {}): StockCoverableRequestItem => ({
  requestItemId: "item-1", requestId: "req-1", requestCode: "SOL-0001", worksiteId: "faena-1", status: "approved",
  productId: "helmet", productName: "Casco dieléctrico", productSku: "EPP-001", quantity: 2, unitOfMeasure: "unidad",
  workerId: null, workerName: null, requesterName: "Marta Pérez", urgency: "normal", stockQuantity: 10, ...overrides,
})
const line = (overrides: Partial<DeliveryLine> = {}): DeliveryLine => ({
  productId: "helmet", requestItemId: null, quantity: 3, notes: null,
  returnProductId: null, returnProductNameFree: null, returnQuantity: null, returnReason: null, returnNotes: null, ...overrides,
})

/** Un borrador local como lo guardaría el formulario. */
function stored(overrides: Partial<Parameters<typeof buildDeliveryDraftValues>[0]> = {}, scope = { userId: USER }, submissionId?: string) {
  writeLocalFormDraft(KEY, scope, buildDeliveryDraftValues({
    sourceWorksiteId: "faena-1", workerId: "worker-1", deliveredAt: TODAY, lines: [line()],
    receiverName: "Supervisor Soto", notes: "Entrega en terreno", ...overrides,
  }), submissionId)
}

function renderForm(extra: Partial<Parameters<typeof DeliveryForm>[0]> = {}) {
  return render(
    <DeliveryForm
      today={TODAY}
      worksites={[{ id: "faena-1", name: "Faena Santa Fe" }, { id: "faena-2", name: "Faena Dos" }]}
      workers={[worker("worker-1", "Andrea Rojas"), worker("worker-2", "Pedro Soto"), worker("worker-3", "Otra Faena", "faena-2")]}
      stockProducts={stockProducts}
      coverableItems={[]}
      initialSourceWorksiteId="faena-1"
      userId={USER}
      {...extra}
    />,
  )
}

const receiver = () => screen.getByPlaceholderText(/supervisor de terreno/) as HTMLInputElement
const notesField = () => screen.getByPlaceholderText(/Observaciones de la entrega/) as HTMLTextAreaElement
const read = () => readLocalFormDraft(KEY, { userId: USER })
const itemsJson = (container: HTMLElement) => JSON.parse(
  (container.querySelector("input[name='itemsJson']") as HTMLInputElement).value,
) as Array<Record<string, unknown>>

function addHelmetFor(workerId = "worker-1") {
  fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: workerId } })
  fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-helmet" } })
  fireEvent.change(screen.getByLabelText(/Cantidad/, { selector: "#deliveryPendingQuantity" }), { target: { value: "3" } })
  fireEvent.click(screen.getByRole("button", { name: /Agregar/ }))
}

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe("borrador local de la entrega", () => {
  it("abrir la pantalla no guarda nada: sólo lo tecleado es un borrador", () => {
    renderForm()
    expect(read()).toBeNull()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("abrirla con un trabajador y un producto precargados tampoco guarda", () => {
    renderForm({ initialWorkerId: "worker-1", initialProductId: "helmet", initialQuantity: 2 })
    expect(localStorage.length).toBe(0)
  })

  it("guarda trabajador, líneas, «Recibido por» y notas, y avisa que aún no se registró", () => {
    renderForm()
    addHelmetFor()
    fireEvent.change(receiver(), { target: { value: "Supervisor Soto" } })
    fireEvent.change(notesField(), { target: { value: "Entrega en terreno" } })
    const saved = read()
    expect(saved?.values).toMatchObject({ sourceWorksiteId: "faena-1", workerId: "worker-1", receiverName: "Supervisor Soto", notes: "Entrega en terreno" })
    expect(JSON.parse(saved?.values.lines as string)).toMatchObject([{ productId: "helmet", quantity: 3 }])
    expect(screen.getByRole("status").textContent).toMatch(/Guardado en este teléfono.*Aún no se envió/)
  })

  it("nunca guarda la firma ni el comprobante ni la «Carga inicial»", () => {
    const { container } = renderForm()
    addHelmetFor()
    fireEvent.click(screen.getByRole("button", { name: "Firmar" }))
    fireEvent.change(receiver(), { target: { value: "Supervisor" } })
    const saved = JSON.stringify(read())
    expect(saved).not.toMatch(/FIRMA-SECRETA|firma|signature|proof|initialLoad/i)
    expect(Object.keys(read()?.values ?? {}).sort()).toEqual(["deliveredAt", "lines", "notes", "receiverName", "sourceWorksiteId", "workerId"])
    expect(container.querySelector("input[name='proofFile']")).not.toBeNull()
  })

  it("restaura la entrega tras recargar, con el aviso de que la firma se vuelve a pedir", () => {
    stored({}, { userId: USER }, "sub-entrega-0123456789")
    const { container } = renderForm()
    expect(receiver().value).toBe("Supervisor Soto")
    expect(notesField().value).toBe("Entrega en terreno")
    expect((screen.getAllByTestId("select")[0] as HTMLSelectElement).value).toBe("worker-1")
    expect(itemsJson(container)).toMatchObject([{ productId: "helmet", quantity: 3 }])
    expect(container.textContent).toMatch(/La firma de quien recibe y el comprobante no se guardan en este teléfono/)
    // La firma sigue siendo obligatoria: sin ella no se puede registrar.
    expect((screen.getByRole("button", { name: "Registrar entrega" }) as HTMLButtonElement).disabled).toBe(true)
    expect(read()?.submissionId).toBe("sub-entrega-0123456789")
  })

  it("topa la cantidad al stock de hoy y suelta el producto que ya no tiene", () => {
    stored({ lines: [line({ quantity: 99 }), line({ productId: "gloves", quantity: 1 })] })
    const { container } = renderForm()
    expect(itemsJson(container)).toMatchObject([{ productId: "helmet", quantity: 10 }])
    expect(itemsJson(container)).toHaveLength(1)
    expect(container.textContent).toMatch(/Un producto ya no tiene stock en esta bodega y se quitó/)
  })

  it("suelta al trabajador que ya no es de la bodega y no re-vincula a otra persona", () => {
    stored({ workerId: "worker-3" })
    const { container } = renderForm()
    expect((container.querySelector("input[name='workerId']") as HTMLInputElement).value).toBe("")
    expect(read()?.values.notes).toBe("Entrega en terreno")
  })

  describe("el vínculo con la solicitud (requestItemId) se revalida", () => {
    it("lo conserva y fija lo pedido si el stock sigue cubriendo la solicitud para ese trabajador", () => {
      stored({ lines: [line({ quantity: 5, requestItemId: "item-1" })] })
      const { container } = renderForm({ coverableItems: [cover({ quantity: 2 })] })
      expect(itemsJson(container)).toMatchObject([{ productId: "helmet", requestItemId: "item-1", quantity: 2 }])
      expect(container.textContent).toMatch(/Cierra la solicitud SOL-0001/)
    })

    it("lo suelta y lo dice si la solicitud ya no está cubierta (se cerró o se compró)", () => {
      stored({ lines: [line({ quantity: 3, requestItemId: "item-1" })] })
      const { container } = renderForm({ coverableItems: [] })
      expect(itemsJson(container)).toMatchObject([{ productId: "helmet", requestItemId: null, quantity: 3 }])
      expect(container.textContent).toMatch(/Una línea ya no cierra la solicitud que cubría.*entrega libre/)
    })

    it("lo suelta si la solicitud hoy es de otro trabajador", () => {
      stored({ lines: [line({ requestItemId: "item-1" })] })
      const { container } = renderForm({ coverableItems: [cover({ workerId: "worker-2", workerName: "Pedro Soto" })] })
      expect(itemsJson(container)[0]).toMatchObject({ requestItemId: null })
    })

    it("lo suelta si la solicitud es de otra bodega u otro producto", () => {
      stored({ lines: [line({ requestItemId: "item-1" })] })
      const { container } = renderForm({ coverableItems: [cover({ productId: "gloves" })] })
      expect(itemsJson(container)[0]).toMatchObject({ requestItemId: null })
    })

    it("un id inventado en el borrador no vincula nada", () => {
      stored({ lines: [line({ requestItemId: "item-que-no-existe" })] })
      const { container } = renderForm({ coverableItems: [cover()] })
      expect(itemsJson(container)[0]).toMatchObject({ requestItemId: null })
    })
  })

  it("«Descartar borrador» lo borra del equipo y deja el formulario como nuevo", () => {
    stored()
    const { container } = renderForm()
    expect(receiver().value).toBe("Supervisor Soto")
    fireEvent.click(screen.getByRole("button", { name: "Descartar borrador" }))
    expect(read()).toBeNull()
    expect(receiver().value).toBe("")
    expect(notesField().value).toBe("")
    expect(itemsJson(container)).toEqual([])
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("no restaura el borrador de otra persona", () => {
    stored({}, { userId: "otro" })
    renderForm()
    expect(receiver().value).toBe("")
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("sin usuario no guarda nada en el equipo", () => {
    renderForm({ userId: null })
    addHelmetFor()
    fireEvent.change(receiver(), { target: { value: "algo" } })
    expect(localStorage.length).toBe(0)
  })

  it("un borrador de una apertura con otro producto precargado no se mezcla con el libre", () => {
    writeLocalFormDraft(deliveryDraftKey({ sourceWorksiteId: "faena-1", productId: "helmet" }), { userId: USER }, buildDeliveryDraftValues({
      sourceWorksiteId: "faena-1", workerId: "worker-1", deliveredAt: TODAY, lines: [line()], receiverName: "Otra apertura", notes: "",
    }))
    renderForm()
    expect(receiver().value).toBe("")
  })
})

describe("el envío y el borrador", () => {
  async function submit(container: HTMLElement) {
    await act(async () => { fireEvent.submit(container.querySelector("form")!) })
  }

  it("al registrarse con éxito el borrador se borra y la siguiente entrega vuelve a guardar", async () => {
    vi.mocked(registerWorkerDeliveryAction).mockResolvedValueOnce({ ok: true, message: "Entrega registrada" })
    const { container } = renderForm()
    addHelmetFor()
    fireEvent.change(notesField(), { target: { value: "primera" } })
    expect(read()).not.toBeNull()
    await submit(container)
    expect(read()).toBeNull()
    expect(notesField().value).toBe("")
    expect(receiver().value).toBe("")

    // Otra entrega en el mismo formulario: guarda de nuevo (el borrador no quedó trabado).
    addHelmetFor()
    fireEvent.change(notesField(), { target: { value: "segunda" } })
    expect(read()?.values.notes).toBe("segunda")
  })

  it("si la señal se cae el borrador se conserva, con el id del envío para que el reintento no duplique", async () => {
    vi.mocked(registerWorkerDeliveryAction).mockRejectedValueOnce(new TypeError("Failed to fetch"))
    const { container } = renderForm()
    addHelmetFor()
    fireEvent.change(notesField(), { target: { value: "Entrega en terreno" } })
    await submit(container)
    const sent = (vi.mocked(registerWorkerDeliveryAction).mock.calls[0]![1] as FormData).get("clientSubmissionId")
    expect(sent).toMatch(/^[A-Za-z0-9_-]{16,}$/)
    expect(read()?.values.notes).toBe("Entrega en terreno")
    expect(read()?.submissionId).toBe(sent)
    // Lo tecleado sigue en pantalla (campos controlados).
    expect(notesField().value).toBe("Entrega en terreno")
  })

  it("tras recargar, el reintento lleva el mismo id de envío", async () => {
    stored({}, { userId: USER }, "sub-reintento-0123456789")
    const { container } = renderForm()
    await submit(container)
    expect((vi.mocked(registerWorkerDeliveryAction).mock.calls[0]![1] as FormData).get("clientSubmissionId")).toBe("sub-reintento-0123456789")
  })

  it("tras «Descartar borrador» el siguiente envío lleva otro id: no se confunde con la entrega descartada", async () => {
    stored({}, { userId: USER }, "sub-descartada-0123456789")
    const { container } = renderForm()
    fireEvent.click(screen.getByRole("button", { name: "Descartar borrador" }))
    await submit(container)
    const sent = (vi.mocked(registerWorkerDeliveryAction).mock.calls[0]![1] as FormData).get("clientSubmissionId")
    expect(sent).toMatch(/^[A-Za-z0-9_-]{16,}$/)
    expect(sent).not.toBe("sub-descartada-0123456789")
  })

  it("quien deshace todo lo tecleado tampoco arrastra el id adoptado", async () => {
    stored({ workerId: "", lines: [], receiverName: "", notes: "Sólo una nota" }, { userId: USER }, "sub-deshecha-0123456789")
    const { container } = renderForm()
    expect(notesField().value).toBe("Sólo una nota")
    fireEvent.change(notesField(), { target: { value: "" } })
    await submit(container)
    const sent = (vi.mocked(registerWorkerDeliveryAction).mock.calls[0]![1] as FormData).get("clientSubmissionId")
    expect(sent).not.toBe("sub-deshecha-0123456789")
  })
})
