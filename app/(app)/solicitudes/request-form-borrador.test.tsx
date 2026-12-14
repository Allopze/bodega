// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react"
import { startTransition } from "react"
import type { PropsWithChildren } from "react"
import { INITIAL_STATE } from "@/lib/form-state"
import { readLocalFormDraft, writeLocalFormDraft } from "@/lib/pwa/local-form-draft"
import { blankItem, suggestedRequiredDate } from "./request-form.helpers"
import { buildRequestDraftValues, requestDraftKey } from "./request-local-draft"
import type { ItemRow, ProductOption, SparePartOption, VehicleOption } from "./request-form.types"

/**
 * OFF-3 (M2/M27, D51): borrador local de la SOLICITUD nueva. Lo tecleado sobrevive a una recarga, no se envía solo, no
 * lleva archivos y sólo existe mientras la solicitud no está guardada en el servidor.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  // Como el de Next: sólo relanza sus errores de control (`redirect()`), no un fallo de red.
  unstable_rethrow: (error: unknown) => {
    if (typeof error === "object" && error !== null && String((error as { digest?: string }).digest).startsWith("NEXT_REDIRECT")) throw error
  },
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("./actions", () => ({
  saveDraft: vi.fn(async () => INITIAL_STATE),
  submitRequest: vi.fn(async () => INITIAL_STATE),
  cancelRequest: vi.fn(async () => INITIAL_STATE),
  deleteRequestAction: vi.fn(async () => INITIAL_STATE),
  getStockGlanceAction: vi.fn(async () => ({ ok: false, worksiteName: "", byProduct: {} })),
}))
vi.mock("@/components/ui/submit-button", () => ({
  SubmitButton: ({ label, disabled }: { label: string; disabled?: boolean }) => <button type="submit" disabled={disabled}>{label}</button>,
}))
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: PropsWithChildren) => <div>{children}</div>,
  SelectTrigger: ({ children }: PropsWithChildren) => <div>{children}</div>,
  SelectValue: () => null,
  SelectContent: ({ children }: PropsWithChildren) => <div>{children}</div>,
  SelectItem: ({ children }: PropsWithChildren<{ value: string }>) => <div>{children}</div>,
}))
vi.mock("./item-editor", () => ({
  ItemEditor: ({ item, idx, onSelectProduct }: { item: { productName?: string; quantity?: string }; idx: number; onSelectProduct: (id: string) => void }) => (
    <div data-testid={`item-editor-${idx}`}>
      <span data-testid={`item-name-${idx}`}>{item.productName || "Sin producto"}</span>
      <span data-testid={`item-qty-${idx}`}>{item.quantity}</span>
      <button type="button" onClick={() => onSelectProduct("prod-1")}>Elegir casco</button>
    </div>
  ),
  URGENCY_OPTS: [{ value: "normal", label: "Normal" }],
}))

import { RequestForm } from "./request-form"
import { useRequestForm } from "./use-request-form"
import { saveDraft, submitRequest } from "./actions"

const USER = "u-solicita"
const KEY = requestDraftKey("epp")
const WORKSITES = [{ id: "ws-1", name: "Faena Norte" }, { id: "ws-2", name: "Faena Sur" }]
const CASCO: ProductOption = {
  id: "prod-1", name: "Casco Seguridad", sku: "EPP-001", unitOfMeasure: "unidad", isEpp: true, isService: false,
  requiresWorker: false, equipmentKind: null, categoryName: "EPP", referencePrice: null, familyId: null,
  preferredSupplierId: null, attributes: [],
}
const VEHICLES: VehicleOption[] = [{
  id: "v-1", code: "KA-135", plate: "RBYD-98", label: "KA-135 · RBYD-98", hint: "Camión · Faena Norte",
  worksiteId: "ws-1", brand: null, model: null, operationalStatus: "operativo",
  openWorkOrders: [{ id: "ot-1", folio: "OT-0001", status: "asignada" }],
}]
const PERMISSIONS = ["requests:create", "repuestos:create", "servicios:create"]

/** Un borrador local como lo guardaría el formulario. */
function stored(overrides: Partial<Parameters<typeof buildRequestDraftValues>[0]> = {}, scope = { userId: USER }, key = KEY, submissionId?: string) {
  const item: ItemRow = { ...blankItem("draft-0"), productId: "prod-1", productName: "Casco Seguridad", isEpp: true, quantity: "7" }
  writeLocalFormDraft(key, scope, buildRequestDraftValues({
    worksiteId: "ws-2", requestType: "epp", urgency: "normal", deliveryMode: "via_oficina",
    requiredDate: "2099-01-05", requiredDateTouched: true, notes: "Para la cuadrilla", items: [item], spareParts: [],
    ...overrides,
  }), submissionId)
}

function renderForm(props: Partial<React.ComponentProps<typeof RequestForm>> = {}) {
  return render(
    <RequestForm
      worksites={WORKSITES} products={[CASCO]} suppliers={[]} units={["unidad"]} maxFileSizeMb={10}
      userPermissions={PERMISSIONS} initialRequestType="epp" userId={USER} {...props}
    />,
  )
}

const notesField = () => screen.getByPlaceholderText(/Observaciones, contexto/) as HTMLTextAreaElement
const read = () => readLocalFormDraft(KEY, { userId: USER })

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe("borrador local de la solicitud nueva", () => {
  it("abrir la pantalla no guarda nada: sólo lo tecleado es un borrador", () => {
    renderForm()
    expect(read()).toBeNull()
    expect(screen.queryByRole("status")).toBeNull()
    expect(screen.queryByRole("button", { name: "Descartar borrador" })).toBeNull()
  })

  it("una solicitud precargada (copia, reposición) tampoco guarda sólo por abrirse", () => {
    renderForm({ prefillItems: [{ productId: "prod-1", productNameFree: "", quantity: 3, unitOfMeasure: "unidad", urgency: "normal", notes: "", attributes: [] }] })
    expect(localStorage.length).toBe(0)
  })

  it("guarda lo tecleado en el equipo y avisa que aún no se envió", () => {
    renderForm()
    fireEvent.change(notesField(), { target: { value: "Para la cuadrilla" } })
    fireEvent.click(screen.getByRole("button", { name: "Elegir casco" }))
    const saved = read()
    expect(saved?.values).toMatchObject({ requestType: "epp", worksiteId: "ws-1", notes: "Para la cuadrilla" })
    expect(JSON.parse(saved?.values.items as string)).toHaveLength(1)
    expect(screen.getByRole("status").textContent).toMatch(/Guardado en este teléfono.*Aún no se envió/)
    expect(screen.getByRole("button", { name: "Descartar borrador" })).toBeTruthy()
  })

  it("restaura la solicitud tras recargar: faena, notas, ítems y la fecha elegida a mano", () => {
    stored({}, { userId: USER }, KEY, "sub-restaurado-0123456789")
    renderForm()
    expect(notesField().value).toBe("Para la cuadrilla")
    expect(screen.getByTestId("item-name-0").textContent).toBe("Casco Seguridad")
    expect(screen.getByTestId("item-qty-0").textContent).toBe("7")
    expect(screen.getByRole("status").textContent).toMatch(/Guardado en este teléfono/)
    // La fecha elegida cuenta como elegida: no queda el aviso de «sugerida».
    expect(screen.queryByText(/Sugerida según la urgencia/)).toBeNull()
    expect(read()?.submissionId).toBe("sub-restaurado-0123456789")
  })

  it("«Descartar borrador» lo borra del equipo y deja el formulario como recién abierto", () => {
    stored()
    renderForm()
    expect(notesField().value).toBe("Para la cuadrilla")
    fireEvent.click(screen.getByRole("button", { name: "Descartar borrador" }))
    expect(read()).toBeNull()
    expect(notesField().value).toBe("")
    expect(screen.getByTestId("item-name-0").textContent).toBe("Sin producto")
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("no restaura el borrador de otra persona", () => {
    stored({}, { userId: "otra-persona" })
    renderForm()
    expect(notesField().value).toBe("")
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("sin usuario no guarda nada en el equipo", () => {
    renderForm({ userId: null })
    fireEvent.change(notesField(), { target: { value: "algo" } })
    expect(localStorage.length).toBe(0)
  })

  it("al abrir una solicitud ya guardada no lee ni toca el borrador local de la nueva", () => {
    stored()
    const editRequest = {
      id: "req-1", code: "SOL-1", worksiteId: "ws-1", requestType: "epp" as const, urgency: "normal", requiredDate: "2099-12-01",
      status: "draft" as const, notes: "del servidor",
      items: [{
        id: "it-1", productId: "prod-1", productNameFree: null, quantity: 2, unitOfMeasure: "unidad", urgency: "normal",
        suggestedSupplierId: null, supplierHint: null, notes: null, status: "draft", workerId: null, workerName: null,
        equipmentCode: null, equipmentLabel: null, attributes: [],
      }],
    }
    renderForm({ editRequest })
    expect(notesField().value).toBe("del servidor")
    fireEvent.change(notesField(), { target: { value: "cambio" } })
    expect(read()?.values.notes).toBe("Para la cuadrilla")
  })

  it("el envío que sale bien responde con el redirect: el borrador se borra", async () => {
    vi.mocked(submitRequest).mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;push;/solicitudes/r-1;307;" }))
    const { container } = renderForm()
    fireEvent.click(screen.getByRole("button", { name: "Elegir casco" }))
    fireEvent.change(notesField(), { target: { value: "Para la cuadrilla" } })
    expect(read()).not.toBeNull()
    // El redirect de Next se relanza hasta el límite de error: en la prueba llega como rechazo del envío.
    try {
      await act(async () => { fireEvent.submit(container.querySelector("form")!) })
    } catch { /* sin boundary en la prueba */ }
    expect(vi.mocked(submitRequest)).toHaveBeenCalledTimes(1)
    expect(read()).toBeNull()
  })

  it("si la señal se cae el borrador se conserva, con el id del envío para que el reintento no duplique", async () => {
    vi.mocked(submitRequest).mockRejectedValueOnce(new TypeError("Failed to fetch"))
    const { container } = renderForm()
    fireEvent.click(screen.getByRole("button", { name: "Elegir casco" }))
    fireEvent.change(notesField(), { target: { value: "Para la cuadrilla" } })
    await act(async () => { fireEvent.submit(container.querySelector("form")!) })
    const first = vi.mocked(submitRequest).mock.calls[0]![1].get("submissionKey")
    expect(first).toMatch(/^[A-Za-z0-9_-]{16,}$/)
    expect(read()?.values.notes).toBe("Para la cuadrilla")
    expect(read()?.submissionId).toBe(first)
  })
})

describe("borrador local: lo que se restaura se revalida", () => {
  function setup(overrides: Partial<Parameters<typeof useRequestForm>[0]> = {}) {
    return renderHook(() => useRequestForm({
      worksites: WORKSITES, products: [CASCO], suppliers: [], maxFileSizeMb: 10, userPermissions: PERMISSIONS,
      initialRequestType: "repuestos", vehicles: VEHICLES, userId: USER, ...overrides,
    }))
  }
  const repuestosKey = requestDraftKey("repuestos")

  it("la fecha sugerida sigue siendo sugerida y sigue a la urgencia restaurada", () => {
    stored({ requestType: "repuestos", deliveryMode: "directo_faena", urgency: "critical", requiredDate: "2020-01-01", requiredDateTouched: false }, { userId: USER }, repuestosKey)
    const { result } = setup()
    expect(result.current.urgency).toBe("critical")
    expect(result.current.requiredDate).toBe(suggestedRequiredDate("critical"))
    expect(result.current.requiredDateSuggested).toBe(true)
  })

  it("la fecha elegida a mano se restaura y cuenta como elegida", () => {
    stored({ requestType: "repuestos", deliveryMode: "directo_faena", requiredDate: "2099-03-04", requiredDateTouched: true }, { userId: USER }, repuestosKey)
    const { result } = setup()
    expect(result.current.requiredDate).toBe("2099-03-04")
    expect(result.current.requiredDateSuggested).toBe(false)
    // Cambiar la urgencia ya no la pisa.
    act(() => result.current.setUrgency("critical"))
    expect(result.current.requiredDate).toBe("2099-03-04")
  })

  it("una fecha elegida a mano que ya venció no se restaura como elegida: queda la sugerida", () => {
    stored({ requestType: "repuestos", deliveryMode: "directo_faena", requiredDate: "2020-01-01", requiredDateTouched: true }, { userId: USER }, repuestosKey)
    const { result } = setup()
    expect(result.current.requiredDate).toBe(suggestedRequiredDate("normal"))
    expect(result.current.requiredDateSuggested).toBe(true)
  })

  it("si la faena guardada ya no se puede elegir, equipo y OT se validan contra la faena que queda efectiva", () => {
    const item: ItemRow = {
      ...blankItem("draft-0"), productNameFree: "Filtro", vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-0001",
    }
    stored({ requestType: "repuestos", deliveryMode: "directo_faena", worksiteId: "ws-que-ya-no-existe", items: [item] }, { userId: USER }, repuestosKey)
    const { result } = setup({ initialWorksiteId: "ws-1" })
    expect(result.current.worksiteId).toBe("ws-1")
    expect(result.current.items[0]).toMatchObject({ vehicleId: "v-1", workOrderId: "ot-1" })
  })

  it("suelta el equipo y la OT que ya no existen o no son de la faena, y el producto que ya no está", () => {
    const item: ItemRow = {
      ...blankItem("draft-0"), productId: "prod-fantasma", productName: "Fantasma", quantity: "2", notes: "urgente",
      vehicleId: "v-9", vehicleLabel: "Camión viejo", workOrderId: "ot-9", workOrderFolio: "OT-9", partsNoteItemId: "npi-1",
      workerId: "w-9", workerName: "Quien ya no está",
    }
    stored({ requestType: "repuestos", deliveryMode: "directo_faena", worksiteId: "ws-1", items: [item] }, { userId: USER }, repuestosKey)
    const { result } = setup()
    expect(result.current.items[0]).toMatchObject({
      productId: null, productName: "", vehicleId: "", workOrderId: "", workerId: "",
      quantity: "2", notes: "urgente",
    })
    // La línea de nota de pedido es de un enlace, no de lo tecleado: sin ese enlace no se conserva.
    expect(result.current.items[0]!.partsNoteItemId ?? "").toBe("")
  })

  it("conserva equipo y OT vigentes, y un repuesto guardado aunque el catálogo no lo traiga", () => {
    const part: SparePartOption = {
      id: "rpt-1", sku: "RPT-001", name: "Filtro de aceite", partNumber: null, partBrand: null, unitOfMeasure: "unidad",
      lastPrice: 33_000, preferredSupplierId: null, purchasedForVehicleIds: [],
    }
    const item: ItemRow = {
      ...blankItem("draft-0"), productId: "rpt-1", productName: "Filtro de aceite", vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98",
      workOrderId: "ot-1", workOrderFolio: "OT-0001",
    }
    stored({ requestType: "repuestos", deliveryMode: "directo_faena", worksiteId: "ws-1", items: [item], spareParts: [part] }, { userId: USER }, repuestosKey)
    const { result } = setup()
    expect(result.current.items[0]).toMatchObject({ productId: "rpt-1", vehicleId: "v-1", workOrderId: "ot-1" })
    expect(result.current.spareParts.map((known) => known.id)).toContain("rpt-1")
  })

  it("las cotizaciones (archivos) nunca entran al borrador: sólo se avisa cuántas hay que adjuntar de nuevo", () => {
    const { result } = setup({ initialWorksiteId: "ws-1" })
    const key = result.current.items[0]!._key
    act(() => result.current.updateItem(key, {
      productNameFree: "Filtro",
      cotizaciones: [{ _id: "c-1", file: new File(["%PDF"], "cotizacion-secreta.pdf"), fileName: "cotizacion-secreta.pdf", fileSize: 4, totalAmount: "1000", supplierId: "", supplierNameFree: "" }],
    }))
    const saved = readLocalFormDraft(repuestosKey, { userId: USER })
    expect(JSON.stringify(saved)).not.toMatch(/cotizacion-secreta|%PDF/)
    expect(saved?.values.quotationFiles).toBe(1)

    const again = setup({ initialWorksiteId: "ws-1" })
    expect(again.result.current.localDraft.lostQuotationFiles).toBe(1)
    expect(again.result.current.items[0]!.cotizaciones).toEqual([])
  })

  it("guardar el borrador en el servidor borra la copia local y no la vuelve a escribir", async () => {
    vi.mocked(saveDraft).mockResolvedValueOnce({ ok: true, message: "Borrador guardado", requestId: "req-nuevo" } as never)
    const { result } = setup({ initialWorksiteId: "ws-1" })
    act(() => result.current.updateItem(result.current.items[0]!._key, { productNameFree: "Filtro" }))
    expect(readLocalFormDraft(repuestosKey, { userId: USER })).not.toBeNull()
    await act(async () => { startTransition(() => result.current.draftAction(result.current.buildDraftFormData())) })
    expect(result.current.savedId).toBe("req-nuevo")
    expect(readLocalFormDraft(repuestosKey, { userId: USER })).toBeNull()
    act(() => result.current.setNotes("más texto"))
    expect(readLocalFormDraft(repuestosKey, { userId: USER })).toBeNull()
    expect(result.current.localDraft.status).toBe("idle")
  })

  it("un borrador ilegible o de un tipo que ya no se puede crear no rompe el formulario", () => {
    writeLocalFormDraft(repuestosKey, { userId: USER }, { requestType: "servicios_raros", items: "no es json" })
    const { result } = setup()
    expect(result.current.requestType).toBe("repuestos")
    expect(result.current.items).toHaveLength(1)
  })
})
