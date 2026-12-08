// @vitest-environment jsdom
/**
 * El invariante de interfaz de la Guía de Despacho Interna: **el origen no es
 * elegible**. Se muestra como dato fijo —el nombre real de la faena-oficina, no
 * un literal— y no existe ningún control que permita cambiarlo, invertir el
 * traslado (faena → oficina) ni elegir otra oficina.
 */
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const actionState = vi.hoisted(() => ({ current: undefined as unknown }))

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react")
  return {
    ...actual,
    // `useActionState` requiere el runtime de Server Actions; en un test de
    // componente basta con un estado inerte y una acción que no se invoca.
    // `actionState.current` deja fijar el resultado de un envío ya terminado.
    useActionState: (_action: unknown, initial: unknown) => [actionState.current ?? initial, vi.fn()],
  }
})

import { GuideForm } from "./guide-form"
import { runFormAction } from "@/lib/hooks/use-form-action"

const WORKSITES = [
  { id: "ws-faena", name: "Faena Santa Fe" },
  { id: "ws-teno", name: "Faena Teno" },
]

const WORKERS = [
  { id: "w-1", name: "Ana Bodega", rut: "11111111-1", position: null, worksiteId: "ws-oficina", worksiteName: "Administración" },
]

const VEHICLES = [
  { id: "veh-1", plate: "ABCD-12", code: "KA-63", brand: "Toyota", model: "Hilux", responsibleName: "Bodeguero" },
]

const PRODUCTS = [
  { productId: "p-casco", sku: "EPP-001", name: "Casco de seguridad", unitOfMeasure: "unidad", available: 40 },
]

function renderForm() {
  return render(
    <GuideForm
      originWorksiteName="Administración"
      currentUserName="Bodeguero"
      worksites={WORKSITES}
      workers={WORKERS}
      vehicles={VEHICLES}
      products={PRODUCTS}
      action={vi.fn()}
    />,
  )
}

describe("GuideForm — origen fijo", () => {
  it("muestra el origen como dato fijo, sin control para cambiarlo", () => {
    const { container } = renderForm()

    const origin = screen.getByTestId("guide-origin")
    expect(origin).toHaveTextContent("Origen")
    expect(origin).toHaveTextContent("Administración")
    // Un solo nombre: antes el literal "Oficina CHOME" iba encima del nombre
    // real de la faena, una línea más arriba y contradiciéndolo.
    expect(origin).not.toHaveTextContent(/Chome/i)
    // Ningún control dentro del bloque de origen: es texto.
    expect(within(origin).queryAllByRole("combobox")).toHaveLength(0)
    expect(within(origin).queryAllByRole("textbox")).toHaveLength(0)
    expect(within(origin).queryAllByRole("button")).toHaveLength(0)

    // No hay `<select>` nativo en toda la pantalla ni campo de origen que viaje
    // al servidor.
    expect(container.querySelector("select")).toBeNull()
    expect(container.querySelector('[name="originWorksiteId"]')).toBeNull()
    expect(container.querySelector('[name="destinationWorksiteId"]')).not.toBeNull()
  })

  it("el único selector de faena es el de destino y no ofrece la oficina", () => {
    renderForm()
    const destination = screen.getByLabelText(/faena de destino/i)
    fireEvent.focus(destination)

    const options = screen.getAllByRole("option").map((option) => option.textContent)
    expect(options).toEqual(["Faena Santa Fe", "Faena Teno"])
    expect(options.some((label) => label?.includes("Administración"))).toBe(false)
    expect(options.some((label) => label?.includes("Oficina"))).toBe(false)
  })

  it("no permite guardar sin destino ni sin elementos", () => {
    renderForm()
    expect(screen.getByRole("button", { name: /guardar borrador/i })).toBeDisabled()
  })
})

// Con `min="0.01" step="0.01"` fijo, cada flecha movía un centésimo: un casco
// viajaba de a 0,01. La unidad del producto decide el paso, y una fracción en
// una unidad contable se marca y no deja guardar.
describe("GuideForm — paso de las cantidades", () => {
  const MIXED = [
    ...PRODUCTS,
    { productId: "p-cable", sku: "MAT-001", name: "Cable eléctrico", unitOfMeasure: "metro", available: 100 },
  ]

  function renderWithItems(cascoQuantity = "1") {
    return render(
      <GuideForm
        originWorksiteName="Administración"
        currentUserName="Bodeguero"
        worksites={WORKSITES}
        workers={WORKERS}
        vehicles={VEHICLES}
        products={MIXED}
        action={vi.fn()}
        initial={{
          guideId: "g-1", destinationWorksiteId: "ws-faena", dispatcherWorkerId: "", receiverWorkerId: "",
          vehicleId: "", driverWorkerId: "", notes: "",
          items: [
            { productId: "p-casco", quantity: cascoQuantity, unitOfMeasure: "unidad", notes: "" },
            { productId: "p-cable", quantity: "2.5", unitOfMeasure: "metro", notes: "" },
          ],
        }}
      />,
    )
  }

  it("un producto contable sube de a 1 y uno que se mide de a 0,01", () => {
    renderWithItems()
    const casco = document.getElementById("gdi-qty-p-casco") as HTMLInputElement
    const cable = document.getElementById("gdi-qty-p-cable") as HTMLInputElement
    expect([casco.step, casco.min, casco.getAttribute("inputmode")]).toEqual(["1", "1", "numeric"])
    expect([cable.step, cable.min, cable.getAttribute("inputmode")]).toEqual(["0.01", "0.01", "decimal"])
    expect(screen.getByRole("button", { name: /guardar cambios/i })).toBeEnabled()
  })

  it("una fracción en una unidad contable se marca y no deja guardar", () => {
    renderWithItems("1.5")
    expect(screen.getByText("Va en cantidades enteras")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /guardar cambios/i })).toBeDisabled()
  })
})

// M12: crear una guía no es idempotente (cada envío abre una con folio nuevo).
// Si la red cae con el envío en vuelo, el formulario no puede invitar a
// reintentar a secas: la guía pudo quedar creada. Lo mismo que avisan
// Recepción y Entrega.
describe("GuideForm — envío que pudo haber llegado", () => {
  afterEach(() => { actionState.current = undefined })

  const MAY_HAVE_CREATED = /la guía pudo haberse creado: revísala en el listado de guías antes de reenviarla/i

  /** El estado que deja el envoltorio de la acción cuando el `fetch` falla. */
  async function failWith(error: unknown) {
    actionState.current = await runFormAction(async () => { throw error }, { ok: false }, new FormData())
  }

  it("al crear, una caída de red avisa que revise el listado antes de reenviar", async () => {
    await failWith(new TypeError("Failed to fetch"))
    renderForm()
    expect(screen.getByRole("alert")).toHaveTextContent(MAY_HAVE_CREATED)
  })

  it("al editar no avisa duplicado: guardar sobrescribe la misma guía", async () => {
    await failWith(new TypeError("Failed to fetch"))
    render(
      <GuideForm
        originWorksiteName="Administración"
        currentUserName="Bodeguero"
        worksites={WORKSITES}
        workers={WORKERS}
        vehicles={VEHICLES}
        products={PRODUCTS}
        action={vi.fn()}
        initial={{
          guideId: "g-1", destinationWorksiteId: "ws-faena", dispatcherWorkerId: "", receiverWorkerId: "",
          vehicleId: "", driverWorkerId: "", notes: "", items: [],
        }}
      />,
    )
    expect(screen.getByRole("alert")).not.toHaveTextContent(MAY_HAVE_CREATED)
  })

  it("un rechazo del servidor no es una caída de red: no avisa duplicado", () => {
    actionState.current = { ok: false, message: "Revisa los datos de la guía" }
    renderForm()
    expect(screen.getByRole("alert")).toHaveTextContent("Revisa los datos de la guía")
    expect(screen.getByRole("alert")).not.toHaveTextContent(MAY_HAVE_CREATED)
  })
})
