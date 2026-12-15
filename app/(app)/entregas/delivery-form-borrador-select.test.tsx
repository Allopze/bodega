// @vitest-environment jsdom
/**
 * F92 (auditoría por perspectivas, ronda 4): al recargar una entrega con borrador, el trabajador elegido no volvía.
 *
 * Esta prueba usa el `Select` REAL de la plataforma (Radix, con su `<select>` nativo oculto) y el captador de firma real:
 * `delivery-form-borrador.test.tsx` simula el selector con un `<select>` plano, que no tiene ese nativo, y por eso nunca vio
 * el defecto. La causa: al restaurar, el valor llega antes de que las opciones del nativo estén registradas, el nativo queda
 * en «» y Radix avisa `onValueChange("")`; `changeWorker("")` vaciaba al trabajador y el borrador se regrababa ya vacío.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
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
// Sólo el lienzo (canvas no existe en jsdom) y la subida de evidencia: el captador de firma, el `Select` y el formulario son los reales.
vi.mock("@/components/ui/signature-pad", () => ({ SignaturePad: () => <div data-testid="lienzo" /> }))
vi.mock("@/components/prevention/evidence-field", () => ({ EvidenceField: () => null }))

import { DeliveryForm } from "./delivery-form"
import { buildDeliveryDraftValues, deliveryDraftKey, type DeliveryLine } from "./delivery-local-draft"

const USER = "u-bodeguero"
const TODAY = "2026-12-14"

const worker = (id: string, name: string, worksiteId = "faena-1") => ({
  id, name, worksiteId, worksiteName: worksiteId, position: "Operario", rut: null,
  sizeTop: null, sizeBottom: null, sizeShoe: null, sizeGloves: null, sizeHelmet: null,
})
const product = (sourceWorksiteId: string, productId: string, isEpp = true) => ({
  sourceWorksiteId, productId, productName: productId === "helmet" ? "Casco dieléctrico" : "Cinta aisladora", productSku: null, isEpp,
  unitOfMeasure: "unidad", stockQuantity: 10, familyId: `fam-${productId}`, familyName: null, sizeLabel: null, sizeAttributeName: null,
})
const line = (productId: string): DeliveryLine => ({
  productId, requestItemId: null, quantity: 3, notes: null,
  returnProductId: null, returnProductNameFree: null, returnQuantity: null, returnReason: null, returnNotes: null,
})

function renderForm(extra: Partial<Parameters<typeof DeliveryForm>[0]> = {}) {
  return render(
    <DeliveryForm
      today={TODAY}
      worksites={[{ id: "faena-1", name: "Faena Santa Fe" }, { id: "faena-2", name: "Faena Dos" }]}
      workers={[worker("worker-0", "Ana Dos", "faena-2"), worker("worker-1", "Andrea Rojas"), worker("worker-2", "Pedro Soto")]}
      stockProducts={[product("faena-1", "helmet"), product("faena-2", "tape", false)]}
      coverableItems={[]}
      userId={USER}
      {...extra}
    />,
  )
}

/** Deja correr los efectos y los 2 ms en que, antes de la corrección, el estado se reiniciaba. */
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
const hidden = (container: HTMLElement, name: string) => (container.querySelector(`input[name='${name}']`) as HTMLInputElement).value
const itemsJson = (container: HTMLElement) => JSON.parse(hidden(container, "itemsJson")) as Array<Record<string, unknown>>
const register = () => screen.getByRole("button", { name: "Registrar entrega" })
const reason = () => {
  const id = register().getAttribute("aria-describedby")
  return id ? document.getElementById(id)?.textContent : undefined
}

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe("F92: el borrador de la entrega vuelve entero con el Select real", () => {
  it("tras recargar conserva al trabajador en pantalla, en el envío y en el borrador", async () => {
    const key = deliveryDraftKey({ sourceWorksiteId: "faena-1" })
    writeLocalFormDraft(key, { userId: USER }, buildDeliveryDraftValues({
      sourceWorksiteId: "faena-1", workerId: "worker-1", deliveredAt: TODAY, lines: [line("helmet")],
      receiverName: "Supervisor Soto", notes: "Entrega en terreno",
    }))
    const { container } = renderForm({ initialSourceWorksiteId: "faena-1" })
    await settle()

    await waitFor(() => expect(hidden(container, "workerId")).toBe("worker-1"))
    expect(screen.getByRole("combobox", { name: /Trabajador/ }).textContent).toMatch(/Andrea Rojas/)
    expect(itemsJson(container)).toMatchObject([{ productId: "helmet", quantity: 3 }])
    // Lo que se regrabó 2 ms después ya no es el borrador vacío.
    expect(readLocalFormDraft(key, { userId: USER })?.values.workerId).toBe("worker-1")
    // El pie ya no culpa al trabajador: con el nombre de quien firma precargado sólo falta firmar.
    expect(reason()).toBe("Falta la firma")
  })

  it("si el borrador es de otra bodega que la que abre por omisión, conserva la bodega, el trabajador y las líneas", async () => {
    // Sin bodega precargada el formulario abre en la primera con stock y dotación (faena-1): el borrador es de faena-2.
    const key = deliveryDraftKey({})
    writeLocalFormDraft(key, { userId: USER }, buildDeliveryDraftValues({
      sourceWorksiteId: "faena-2", workerId: "worker-0", deliveredAt: TODAY, lines: [line("tape")],
      receiverName: "", notes: "Otra bodega",
    }))
    const { container } = renderForm()
    await settle()

    await waitFor(() => expect(hidden(container, "sourceWorksiteId")).toBe("faena-2"))
    expect(hidden(container, "workerId")).toBe("worker-0")
    expect(itemsJson(container)).toMatchObject([{ productId: "tape", quantity: 3 }])
    expect(screen.getByRole("combobox", { name: /Bodega de origen/ }).textContent).toMatch(/Faena Dos/)
    const saved = readLocalFormDraft(key, { userId: USER })?.values
    expect(saved).toMatchObject({ sourceWorksiteId: "faena-2", workerId: "worker-0" })
    expect(JSON.parse(saved?.lines as string)).toHaveLength(1)
    // Entrega sin EPP: nada impide registrarla.
    expect(register()).not.toBeDisabled()
  })

  it("un trabajador que ya no existe se suelta y el pie lo dice", async () => {
    const key = deliveryDraftKey({ sourceWorksiteId: "faena-1" })
    writeLocalFormDraft(key, { userId: USER }, buildDeliveryDraftValues({
      sourceWorksiteId: "faena-1", workerId: "worker-que-se-fue", deliveredAt: TODAY, lines: [line("helmet")], receiverName: "", notes: "",
    }))
    const { container } = renderForm({ initialSourceWorksiteId: "faena-1" })
    await settle()

    expect(hidden(container, "workerId")).toBe("")
    expect(itemsJson(container)).toHaveLength(1)
    expect(register()).toBeDisabled()
    expect(reason()).toBe("Falta elegir al trabajador")
  })
})
