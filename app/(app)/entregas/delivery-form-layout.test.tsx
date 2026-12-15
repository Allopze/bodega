// @vitest-environment jsdom
/**
 * F107 (re-verificación en vivo 15-12): en la entrega desde el teléfono, un trabajador con etiqueta larga («nombre · RUT · faena ·
 * cargo») ensanchaba Trabajador, Bodega y Fecha a ~437 px y quedaban cortados. La grilla de la cabecera no fijaba columna bajo
 * `sm`: la columna implícita es `auto` y crece al ancho del texto, sin que el `truncate` del trigger llegue a actuar.
 *
 * jsdom no calcula el layout, así que esta prueba fija las clases que lo garantizan, con el `Select` real de la plataforma:
 *  - la grilla de la cabecera es de UNA columna `minmax(0, 1fr)` (`grid-cols-1`) bajo `sm` y de tres desde `sm`;
 *  - el trigger del trabajador, con su etiqueta larga, trunca el valor con elipsis en vez de dejarlo crecer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { INITIAL_STATE } from "@/lib/form-state"
import { writeLocalFormDraft } from "@/lib/pwa/local-form-draft"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  unstable_rethrow: () => {},
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("./actions", () => ({
  registerWorkerDeliveryAction: vi.fn(async () => INITIAL_STATE),
  deliveryAdvisoriesAction: vi.fn(async () => ({ ok: true, canInitialLoad: false, messages: [] as string[], trainingPending: false })),
}))
vi.mock("@/components/ui/signature-pad", () => ({ SignaturePad: () => <div data-testid="lienzo" /> }))
vi.mock("@/components/prevention/evidence-field", () => ({ EvidenceField: () => null }))

import { DeliveryForm } from "./delivery-form"
import { buildDeliveryDraftValues, deliveryDraftKey } from "./delivery-local-draft"

const USER = "u-bodeguero"
const TODAY = "2026-12-15"
const LONG_WORKER = "Juan Sebastián Ignacio Valenzuela-Hernández de la Fuente"
const LONG_POSITION = "Operador de maquinaria pesada y mantención preventiva"

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.clearAllMocks() })

function renderWithLongWorker() {
  // Con el borrador, el trabajador ya viene elegido: el trigger pinta de entrada la etiqueta larga del caso real.
  writeLocalFormDraft(deliveryDraftKey({ sourceWorksiteId: "faena-1" }), { userId: USER }, buildDeliveryDraftValues({
    sourceWorksiteId: "faena-1", workerId: "worker-largo", deliveredAt: TODAY, lines: [], receiverName: "", notes: "",
  }))
  return render(
    <DeliveryForm
      today={TODAY}
      worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
      workers={[{
        id: "worker-largo", name: LONG_WORKER, worksiteId: "faena-1", worksiteName: "Faena Santa Fe", position: LONG_POSITION,
        rut: "12.345.678-9", sizeTop: null, sizeBottom: null, sizeShoe: null, sizeGloves: null, sizeHelmet: null,
      }]}
      stockProducts={[]}
      coverableItems={[]}
      userId={USER}
      initialSourceWorksiteId="faena-1"
    />,
  )
}

describe("F107: la cabecera de la entrega no se ensancha con un trabajador de etiqueta larga", () => {
  it("la grilla Trabajador / Bodega / Fecha es de una columna acotada bajo sm y de tres desde sm", async () => {
    renderWithLongWorker()
    const worker = await screen.findByRole("combobox", { name: /Trabajador/ })
    expect(worker.textContent).toContain(LONG_WORKER)

    const grid = worker.closest("div.grid")
    expect(grid).not.toBeNull()
    const classes = grid!.className.split(/\s+/)
    // `grid-cols-1` = `repeat(1, minmax(0, 1fr))`: sin ella la columna implícita `auto` crece al ancho del texto.
    expect(classes).toContain("grid-cols-1")
    expect(classes).toContain("sm:grid-cols-3")
    // Las tres Field de la cabecera viven en esa misma grilla.
    expect(grid!.contains(screen.getByRole("combobox", { name: /Bodega de origen/ }))).toBe(true)
    expect(grid!.contains(screen.getByRole("button", { name: /Fecha de entrega/ }))).toBe(true)
  })

  it("el trigger del trabajador trunca el valor con elipsis en vez de crecer con él", async () => {
    renderWithLongWorker()
    const worker = await screen.findByRole("combobox", { name: /Trabajador/ })
    // El `<span>` que pinta `SelectValue` lleva `min-w-0` y `truncate` desde el trigger compartido (`components/ui/select.tsx`).
    expect(worker.className).toContain("[&>span]:min-w-0")
    expect(worker.className).toContain("[&>span]:truncate")
    expect(worker.className).toContain("w-full")
  })
})
