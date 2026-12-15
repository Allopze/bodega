// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { PropsWithChildren } from "react"
import { INITIAL_STATE } from "@/lib/form-state"
import { toast } from "@/lib/toast"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const deliveryAdvisoriesAction = vi.hoisted(() => vi.fn(async () => ({ ok: true, canInitialLoad: false, messages: [] as string[], trainingPending: false })))

vi.mock("./actions", () => ({
  registerWorkerDeliveryAction: vi.fn(async () => INITIAL_STATE),
  deliveryAdvisoriesAction,
}))

// El lienzo de la firma depende de canvas, que jsdom no trae: aquí sólo importa
// que el formulario pida la firma y la deje pasar cuando está completa.
vi.mock("@/components/prevention/signature-capture", () => ({
  SignatureCapture: ({ title, onChange, onSignerNameChange }: {
    title: string
    onChange?: (value: unknown) => void
    onSignerNameChange?: (signerName: string) => void
  }) => (
    <div>
      <p>{title}</p>
      <button type="button" onClick={() => onChange?.({ method: "no_pudo_firmar", signerName: "Andrea Rojas", unableReason: "Sin lápiz" })}>Completar firma</button>
      {/* F92: el captador real informa el nombre escrito; con él vacío, onChange entrega null aunque haya firma. */}
      <button type="button" onClick={() => { onSignerNameChange?.(""); onChange?.(null) }}>Borrar nombre</button>
    </div>
  ),
}))

vi.mock("@/components/ui/submit-button", () => ({
  SubmitButton: ({ label, disabled, "aria-describedby": describedBy }: { label: string; disabled?: boolean; "aria-describedby"?: string }) => (
    <button type="submit" disabled={disabled} aria-describedby={describedBy}>{label}</button>
  ),
}))

vi.mock("@/components/ui/date-picker", () => ({
  DatePicker: ({ min, max, ...props }: { min?: string; max?: string; [key: string]: unknown }) => (
    <input data-testid="delivery-date-picker" min={min} max={max} {...props} />
  ),
}))

vi.mock("@/components/ui/select", () => ({
  Select: ({ children, searchable, value, onValueChange }: PropsWithChildren<{
    searchable?: boolean
    value?: string
    onValueChange?: (value: string) => void
  }>) => (
    <select
      data-testid="select"
      data-searchable={String(searchable)}
      value={value}
      onChange={(event) => onValueChange?.(event.target.value)}
    >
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

afterEach(cleanup)

import { DeliveryForm } from "./delivery-form"
import { earliestDeliveryDate } from "@/lib/validation/operations"
import { addDaysToPlainDate } from "@/lib/utils"

describe("DeliveryForm", () => {
  it("usa cantidades enteras para EPP y rechaza una fracción antes de agregarla", () => {
    vi.mocked(toast.error).mockClear()
    render(
      <DeliveryForm
        today="2026-08-31"
        worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
        workers={[{
          id: "worker-1",
          name: "Andrea Rojas",
          worksiteId: "faena-1",
          worksiteName: "Faena Santa Fe",
          position: "Operaria",
          rut: "12.345.678-9",
          sizeTop: null,
          sizeBottom: null,
          sizeShoe: null,
          sizeGloves: null,
          sizeHelmet: null,
        }]}
        stockProducts={[{
          sourceWorksiteId: "faena-1",
          productId: "helmet",
          productName: "Casco dieléctrico",
          productSku: "EPP-001",
          isEpp: true,
          unitOfMeasure: "unidad",
          stockQuantity: 4,
          familyId: "fam-helmet",
          familyName: null,
          sizeLabel: null,
          sizeAttributeName: null,
        }]}
      />,
    )

    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-helmet" } })
    const quantityInput = screen.getByLabelText("Cantidad (máx. 4 unidades)")
    expect(quantityInput).toHaveAttribute("min", "1")
    expect(quantityInput).toHaveAttribute("step", "1")

    fireEvent.change(quantityInput, { target: { value: "0.02" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))

    expect(toast.error).toHaveBeenCalledWith("Los EPP se entregan en cantidades enteras")
    expect(screen.getByText("Agrega uno o más productos con stock para continuar.")).toBeDefined()
  })

  /*
   * ENT-002 (auditoría 2026-09-14): las columnas de devolución existían, la
   * impresión y la trazabilidad las mostraban, y **ninguna pantalla las
   * escribía**. Esta prueba fija que ahora sí hay dónde registrarlas y que lo
   * declarado viaja en `itemsJson`.
   */
  it("registra el canje de EPP usado en la línea de la entrega", () => {
    const { container } = render(
      <DeliveryForm
        today="2026-08-31"
        worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
        workers={[{
          id: "worker-1",
          name: "Andrea Rojas",
          worksiteId: "faena-1",
          worksiteName: "Faena Santa Fe",
          position: "Operaria",
          rut: "12.345.678-9",
          sizeTop: null,
          sizeBottom: null,
          sizeShoe: null,
          sizeGloves: null,
          sizeHelmet: null,
        }]}
        stockProducts={[{
          sourceWorksiteId: "faena-1",
          productId: "helmet",
          productName: "Casco dieléctrico",
          productSku: "EPP-001",
          isEpp: true,
          unitOfMeasure: "unidad",
          stockQuantity: 4,
          familyId: "fam-helmet",
          familyName: null,
          sizeLabel: null,
          sizeAttributeName: null,
        }]}
        initialSourceWorksiteId="faena-1"
      />,
    )

    fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-1" } })
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-helmet" } })
    fireEvent.change(screen.getByLabelText("Cantidad (máx. 4 unidades)"), { target: { value: "1" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))

    const toggle = screen.getByLabelText("Retirar EPP usado al entregar Casco dieléctrico")
    fireEvent.click(toggle)

    const itemsJson = container.querySelector("input[name='itemsJson']") as HTMLInputElement
    const [line] = JSON.parse(itemsJson.value) as Array<Record<string, unknown>>
    // Precarga el caso normal —uno a uno, mismo producto— sin inventarlo: el
    // motivo se puede cambiar y el producto también.
    expect(line).toMatchObject({
      productId: "helmet",
      returnProductId: "helmet",
      returnQuantity: 1,
      returnReason: "desgastado",
    })

    // Cerrar el canje no debe dejar una devolución a medias escrita.
    fireEvent.click(toggle)
    const [cleared] = JSON.parse((container.querySelector("input[name='itemsJson']") as HTMLInputElement).value) as Array<Record<string, unknown>>
    expect(cleared).toMatchObject({ returnQuantity: null, returnProductId: null, returnReason: null })
  })

  it("no muestra selector de solicitud y permite entregar stock general", () => {
    render(
      <DeliveryForm
        today="2026-08-31"
        worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
        workers={[{
          id: "worker-1",
          name: "Andrea Rojas",
          worksiteId: "faena-1",
          worksiteName: "Faena Santa Fe",
          position: "Operaria",
          rut: "12.345.678-9",
          sizeTop: null,
          sizeBottom: null,
          sizeShoe: null,
          sizeGloves: null,
          sizeHelmet: null,
        }]}
        stockProducts={[{
          sourceWorksiteId: "faena-1",
          productId: "helmet",
          productName: "Casco dieléctrico",
          productSku: "EPP-001",
          isEpp: true,
          unitOfMeasure: "unidad",
          stockQuantity: 4,
          familyId: "fam-helmet",
          familyName: null,
          sizeLabel: null,
          sizeAttributeName: null,
        }]}
        initialSourceWorksiteId="faena-1"
      />,
    )

    fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-1" } })
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-helmet" } })
    fireEvent.change(screen.getByLabelText("Cantidad (máx. 4 unidades)"), { target: { value: "1" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))

    expect(screen.queryByText("Agrega uno o más productos con stock para continuar.")).toBeNull()
    expect(screen.queryByText(/Vincular a solicitud/)).toBeNull()
    expect(screen.queryByText(/Sin vínculo de solicitud/)).toBeNull()
  })

  /*
   * ENT-003 (auditoría 2026-09-14): esta prueba afirmaba lo contrario —exigía
   * que el selector **no** tuviera `min`, consagrando la retroactividad
   * ilimitada, y fijaba el texto "Puedes registrar cualquier fecha pasada"—.
   * Se invierte: la retroactividad sigue existiendo, acotada y anunciada.
   */
  it("acota la retroactividad del selector de fecha y sigue limitando el futuro", () => {
    render(
      <DeliveryForm
        today="2026-08-21"
        worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
        workers={[{
          id: "worker-1",
          name: "Andrea Rojas",
          worksiteId: "faena-1",
          worksiteName: "Faena Santa Fe",
          position: "Operaria",
          rut: "12.345.678-9",
          sizeTop: null,
          sizeBottom: null,
          sizeShoe: null,
          sizeGloves: null,
          sizeHelmet: null,
        }]}
        stockProducts={[{
          sourceWorksiteId: "faena-1",
          productId: "helmet",
          productName: "Casco dieléctrico",
          productSku: "EPP-001",
          isEpp: true,
          unitOfMeasure: "unidad",
          stockQuantity: 4,
          familyId: "fam-helmet",
          familyName: null,
          sizeLabel: null,
          sizeAttributeName: null,
        }]}
      />,
    )

    const datePicker = screen.getByTestId("delivery-date-picker")
    expect(datePicker).toHaveAttribute("min", earliestDeliveryDate("2026-08-21"))
    expect(datePicker).toHaveAttribute("max", "2026-08-21")
    expect(screen.getByText(/días de retroactividad/)).toBeDefined()
  })

  it("pregunta primero por el trabajador y deduce la bodega de su faena, sin dejar de ser editable", () => {
    render(
      <DeliveryForm
        today="2026-08-21"
        worksites={[
          { id: "faena-1", name: "Faena Santa Fe" },
          { id: "faena-2", name: "Faena Arauco" },
        ]}
        workers={[
          {
            id: "worker-1",
            name: "Andrea Rojas",
            worksiteId: "faena-1",
            worksiteName: "Faena Santa Fe",
            position: "Operaria",
            rut: "12.345.678-9",
            sizeTop: null,
            sizeBottom: null,
            sizeShoe: null,
            sizeGloves: null,
            sizeHelmet: null,
          },
          {
            id: "worker-2",
            name: "Bruno Soto",
            worksiteId: "faena-2",
            worksiteName: "Faena Arauco",
            position: "Supervisor",
            rut: "11.111.111-1",
            sizeTop: null,
            sizeBottom: null,
            sizeShoe: null,
            sizeGloves: null,
            sizeHelmet: null,
          },
        ]}
        stockProducts={[{
          sourceWorksiteId: "faena-1",
          productId: "helmet",
          productName: "Casco dieléctrico",
          productSku: "EPP-001",
          isEpp: true,
          unitOfMeasure: "unidad",
          stockQuantity: 4,
          familyId: "fam-helmet",
          familyName: null,
          sizeLabel: null,
          sizeAttributeName: null,
        }]}
        initialSourceWorksiteId="faena-1"
      />,
    )

    // El trabajador va primero y se busca en todo el padrón, no sólo en la bodega abierta.
    const [workerSelect, sourceSelect] = screen.getAllByTestId("select") as HTMLSelectElement[]
    expect(workerSelect!.dataset.searchable).toBe("true")
    expect(screen.getByText("Andrea Rojas · 12.345.678-9 · Faena Santa Fe · Operaria")).toBeDefined()
    expect(screen.getByText("Bruno Soto · 11.111.111-1 · Faena Arauco · Supervisor")).toBeDefined()
    // PER-09: la firma se pide al agregar un EPP, no antes de elegir productos.
    expect(screen.queryByText("Firma de la persona que recibe")).toBeNull()
    expect(sourceSelect!.value).toBe("faena-1")

    // Elegir a alguien de otra faena propone su bodega.
    fireEvent.change(workerSelect!, { target: { value: "worker-2" } })
    expect(sourceSelect!.value).toBe("faena-2")
    expect(workerSelect!.value).toBe("worker-2")

    // Cambiar la bodega a mano suelta al trabajador que ya no corresponde. Se
    // lee el campo que viaja en el envío: el <select> simulado no tiene opción
    // vacía, así que con valor "" el DOM mostraría la primera opción.
    fireEvent.change(sourceSelect!, { target: { value: "faena-1" } })
    const submittedWorker = document.querySelector<HTMLInputElement>('input[type="hidden"][name="workerId"]')
    expect(submittedWorker!.value).toBe("")
  })

  it("abre en una bodega con dotación, no en la bodega de oficina que sólo tiene stock", () => {
    render(
      <DeliveryForm
        today="2026-08-21"
        worksites={[
          { id: "ws-oficina", name: "Administración" },
          { id: "faena-1", name: "Faena Santa Fe" },
        ]}
        workers={[{
          id: "worker-1",
          name: "Andrea Rojas",
          worksiteId: "faena-1",
          worksiteName: "Faena Santa Fe",
          position: "Operaria",
          rut: "12.345.678-9",
          sizeTop: null,
          sizeBottom: null,
          sizeShoe: null,
          sizeGloves: null,
          sizeHelmet: null,
        }]}
        stockProducts={[
          {
            sourceWorksiteId: "ws-oficina",
            productId: "gloves",
            productName: "Guantes",
            productSku: "EPP-002",
            isEpp: true,
            unitOfMeasure: "unidad",
            stockQuantity: 10,
            familyId: "fam-gloves",
            familyName: null,
            sizeLabel: null,
            sizeAttributeName: null,
          },
          {
            sourceWorksiteId: "faena-1",
            productId: "helmet",
            productName: "Casco dieléctrico",
            productSku: "EPP-001",
            isEpp: true,
            unitOfMeasure: "unidad",
            stockQuantity: 4,
            familyId: "fam-helmet",
            familyName: null,
            sizeLabel: null,
            sizeAttributeName: null,
          },
        ]}
      />,
    )

    // Sin `initialSourceWorksiteId`, la oficina va primera en stock y en la
    // lista de bodegas, pero no tiene dotación: debe ganar la faena.
    expect((screen.getAllByTestId("select")[1] as HTMLSelectElement).value).toBe("faena-1")
    expect(screen.getByText("Andrea Rojas · 12.345.678-9 · Faena Santa Fe · Operaria")).toBeDefined()
  })
  /* ── Talla ────────────────────────────────────────────────────────────────
   * El defecto original: el catálogo guarda una fila por talla y la talla vive
   * en `product_attributes`, que esta pantalla no leía. El selector mostraba el
   * mismo nombre una vez por talla y no había forma de decir cuál se entregaba.
   */
  const SHOE_SIZES = ["40", "41", "42", "43"] as const
  const shoeStock = (worksiteId = "faena-1") => SHOE_SIZES.map((size, index) => ({
    sourceWorksiteId: worksiteId,
    productId: `shoe-${size}`,
    productName: "Zapato de seguridad SteelPro",
    productSku: `EPP-ZAP-${size}`,
    isEpp: true,
    unitOfMeasure: "unidad",
    stockQuantity: index + 1,
    familyId: "fam-shoe",
    familyName: "Zapato de seguridad SteelPro",
    sizeLabel: size,
    sizeAttributeName: "Talla calzado",
  }))

  const worker = (overrides: Record<string, unknown> = {}) => ({
    id: "worker-1",
    name: "Juan Pérez",
    worksiteId: "faena-1",
    worksiteName: "Faena Santa Fe",
    position: "Operario",
    rut: "12.345.678-9",
    sizeTop: null,
    sizeBottom: null,
    sizeShoe: null,
    sizeGloves: null,
    sizeHelmet: null,
    ...overrides,
  })

  function renderWithSizes(props: Record<string, unknown> = {}) {
    return render(
      <DeliveryForm
        today="2026-08-31"
        worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
        workers={[worker(props.workerOverrides as Record<string, unknown>)]}
        stockProducts={shoeStock()}
        initialSourceWorksiteId="faena-1"
      />,
    )
  }

  it("pide la talla cuando el producto la usa y ofrece una opción por talla con stock", () => {
    renderWithSizes()
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })

    // El selector de talla aparece rotulado con el atributo del catálogo.
    expect(screen.getByText("Talla calzado")).toBeDefined()
    const sizeSelect = screen.getAllByTestId("select")[3]!
    const options = [...sizeSelect.querySelectorAll("option")]
    expect(options.map((option) => option.getAttribute("value")))
      .toEqual(["shoe-40", "shoe-41", "shoe-42", "shoe-43"])
    expect(options.map((option) => option.textContent)).toEqual([
      "40 · EPP-ZAP-40 · 1 unidad", "41 · EPP-ZAP-41 · 2 unidades", "42 · EPP-ZAP-42 · 3 unidades", "43 · EPP-ZAP-43 · 4 unidades",
    ])
  })

  it("agrupa las variantes en un solo producto elegible", () => {
    renderWithSizes()
    const productOptions = [...screen.getAllByTestId("select")[2]!.querySelectorAll("option")]
    expect(productOptions).toHaveLength(1)
    expect(productOptions[0]!.textContent).toBe("Zapato de seguridad SteelPro · 4 tallas · 10 unidades")
  })

  it("no permite agregar la línea hasta que se elige la talla", () => {
    renderWithSizes()
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })

    // Sin talla no hay variante y por tanto no hay stock ni cantidad posible.
    expect(screen.getByRole("button", { name: "Agregar" })).toBeDisabled()

    fireEvent.change(screen.getAllByTestId("select")[3]!, { target: { value: "shoe-42" } })
    fireEvent.change(screen.getByLabelText("Cantidad (máx. 3 unidades)"), { target: { value: "1" } })
    expect(screen.getByRole("button", { name: "Agregar" })).toBeEnabled()
  })

  it("descuenta la variante elegida y no el producto genérico", () => {
    renderWithSizes()
    fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-1" } })
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })
    fireEvent.change(screen.getAllByTestId("select")[3]!, { target: { value: "shoe-42" } })
    fireEvent.change(screen.getByLabelText("Cantidad (máx. 3 unidades)"), { target: { value: "2" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))

    // Lo que viaja al servidor es el `productId` de la variante: la talla no es
    // un campo aparte que pudiera contradecir al producto.
    const payload = document.querySelector<HTMLInputElement>('input[name="itemsJson"]')!
    // `toMatchObject` y no `toEqual`: ENT-002 sumó a la línea los cinco campos
    // del canje de EPP usado, que aquí van en null porque no se declaró ninguno.
    expect(JSON.parse(payload.value)).toMatchObject([{ productId: "shoe-42", quantity: 2, notes: null }])
    expect(screen.getByText("Talla calzado 42")).toBeDefined()
  })

  it("limita la cantidad al stock de esa talla y no al del producto", () => {
    renderWithSizes()
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })
    fireEvent.change(screen.getAllByTestId("select")[3]!, { target: { value: "shoe-40" } })
    // Talla 40 tiene 1 unidad aunque la familia sume 10.
    const quantityInput = screen.getByLabelText("Cantidad (máx. 1 unidad)")
    expect(quantityInput).toHaveAttribute("max", "1")

    vi.mocked(toast.error).mockClear()
    fireEvent.change(quantityInput, { target: { value: "3" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))
    expect(toast.error).toHaveBeenCalledWith("Stock disponible: 1 unidad")
  })

  it("limpia la talla al cambiar de producto y no arrastra una talla ajena", () => {
    render(
      <DeliveryForm
        today="2026-08-31"
        worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
        workers={[worker()]}
        stockProducts={[
          ...shoeStock(),
          {
            sourceWorksiteId: "faena-1",
            productId: "glove-m",
            productName: "Guante anticorte",
            productSku: "EPP-GUA-M",
            isEpp: true,
            unitOfMeasure: "unidad",
            stockQuantity: 6,
            familyId: "fam-glove",
            familyName: "Guante anticorte",
            sizeLabel: "M",
            sizeAttributeName: "Talla guantes",
          },
        ]}
        initialSourceWorksiteId="faena-1"
      />,
    )

    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })
    fireEvent.change(screen.getAllByTestId("select")[3]!, { target: { value: "shoe-42" } })
    expect(screen.getByLabelText("Cantidad (máx. 3 unidades)")).toBeDefined()

    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-glove" } })

    // La talla del zapato no puede sobrevivir al cambio de producto: sin talla
    // elegida no hay variante, así que la cantidad no conoce ningún máximo y no
    // se puede agregar la línea.
    expect(screen.getByLabelText("Cantidad")).toBeDefined()
    expect(screen.getByRole("button", { name: "Agregar" })).toBeDisabled()
    expect(screen.getByText("Talla guantes")).toBeDefined()
    expect([...screen.getAllByTestId("select")[3]!.querySelectorAll("option")]
      .map((option) => option.getAttribute("value"))).toEqual(["glove-m"])
  })

  it("no pide talla para un producto que no la usa", () => {
    render(
      <DeliveryForm
        today="2026-08-31"
        worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
        workers={[worker()]}
        stockProducts={[{
          sourceWorksiteId: "faena-1",
          productId: "helmet",
          productName: "Casco de seguridad",
          productSku: "EPP-001",
          isEpp: true,
          unitOfMeasure: "unidad",
          stockQuantity: 4,
          familyId: "fam-helmet",
          familyName: "Casco de seguridad",
          sizeLabel: null,
          sizeAttributeName: null,
        }]}
        initialSourceWorksiteId="faena-1"
      />,
    )

    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-helmet" } })
    expect(screen.queryByText(/^Talla/)).toBeNull()
    // La variante única queda elegida sola: la cantidad ya conoce su stock.
    expect(screen.getByLabelText("Cantidad (máx. 4 unidades)")).toBeDefined()
  })

  it("marca la talla habitual del trabajador sin bloquear las demás", () => {
    renderWithSizes({ workerOverrides: { sizeShoe: "42" } })
    fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-1" } })
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })

    const options = [...screen.getAllByTestId("select")[3]!.querySelectorAll("option")]
    expect(options.map((option) => option.textContent)).toEqual([
      "40 · EPP-ZAP-40 · 1 unidad", "41 · EPP-ZAP-41 · 2 unidades", "42 · EPP-ZAP-42 · 3 unidades · talla habitual", "43 · EPP-ZAP-43 · 4 unidades",
    ])
    // Ninguna otra talla queda deshabilitada: la entrega excepcional es válida.
    expect(options.filter((option) => option.hasAttribute("disabled"))).toHaveLength(0)
  })

  it("avisa cuando la talla habitual no tiene stock en la bodega", () => {
    renderWithSizes({ workerOverrides: { sizeShoe: "45" } })
    fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-1" } })
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })

    expect(screen.getByText("Talla habitual 45: sin stock en esta bodega.")).toBeDefined()
  })

  it("no ofrece dos veces la misma talla ya agregada a la entrega", () => {
    renderWithSizes()
    fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-1" } })
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })
    fireEvent.change(screen.getAllByTestId("select")[3]!, { target: { value: "shoe-42" } })
    fireEvent.change(screen.getByLabelText("Cantidad (máx. 3 unidades)"), { target: { value: "1" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))

    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })
    const options = [...screen.getAllByTestId("select")[3]!.querySelectorAll("option")]
    const added = options.find((option) => option.getAttribute("value") === "shoe-42")!
    expect(added).toHaveAttribute("disabled")
    expect(added.textContent).toBe("42 · EPP-ZAP-42 · 3 unidades · ya agregada")
    // Las demás tallas del mismo producto siguen disponibles.
    expect(options.filter((option) => option.hasAttribute("disabled"))).toHaveLength(1)
  })

  it("no mezcla el stock de otra bodega en las tallas ofrecidas", () => {
    render(
      <DeliveryForm
        today="2026-08-31"
        worksites={[
          { id: "faena-1", name: "Faena Santa Fe" },
          { id: "faena-2", name: "Faena Arauco" },
        ]}
        workers={[worker()]}
        stockProducts={[
          ...shoeStock("faena-1"),
          {
            sourceWorksiteId: "faena-2",
            productId: "shoe-45",
            productName: "Zapato de seguridad SteelPro",
            productSku: "EPP-ZAP-45",
            isEpp: true,
            unitOfMeasure: "unidad",
            stockQuantity: 99,
            familyId: "fam-shoe",
            familyName: "Zapato de seguridad SteelPro",
            sizeLabel: "45",
            sizeAttributeName: "Talla calzado",
          },
        ]}
        initialSourceWorksiteId="faena-1"
      />,
    )

    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-shoe" } })
    expect([...screen.getAllByTestId("select")[3]!.querySelectorAll("option")]
      .map((option) => option.getAttribute("value")))
      .toEqual(["shoe-40", "shoe-41", "shoe-42", "shoe-43"])
  })

  it("ofrece el motivo del canje en español y conserva el valor de la columna", () => {
    const { container } = render(
      <DeliveryForm
        today="2026-08-31"
        worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
        workers={[{
          id: "worker-1", name: "Andrea Rojas", worksiteId: "faena-1", worksiteName: "Faena Santa Fe",
          position: null, rut: "12.345.678-9",
          sizeTop: null, sizeBottom: null, sizeShoe: null, sizeGloves: null, sizeHelmet: null,
        }]}
        stockProducts={[{
          sourceWorksiteId: "faena-1", productId: "helmet", productName: "Casco dieléctrico", productSku: null,
          isEpp: true, unitOfMeasure: "unidad", stockQuantity: 4, familyId: "fam-helmet", familyName: null,
          sizeLabel: null, sizeAttributeName: null,
        }]}
        initialSourceWorksiteId="faena-1"
      />,
    )
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-helmet" } })
    fireEvent.change(screen.getByLabelText("Cantidad (máx. 4 unidades)"), { target: { value: "1" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))
    fireEvent.click(screen.getByLabelText("Retirar EPP usado al entregar Casco dieléctrico"))

    const reasons = [...container.querySelectorAll("option")].filter((option) => ["desgastado", "dañado", "vencido", "otro"].includes(option.value))
    expect(reasons.map((option) => [option.value, option.textContent])).toEqual([
      ["desgastado", "Desgastado"],
      ["dañado", "Dañado"],
      ["vencido", "Vencido"],
      ["otro", "Otro"],
    ])
  })

  it("precarga la cantidad y vincula la línea al ítem recibido cuando se entrega desde EPP por entregar", () => {
    const { container } = render(
      <DeliveryForm
        today="2026-08-31"
        worksites={[{ id: "faena-1", name: "Faena Santa Fe" }]}
        workers={[{
          id: "worker-1", name: "Andrea Rojas", worksiteId: "faena-1", worksiteName: "Faena Santa Fe",
          position: null, rut: "12.345.678-9",
          sizeTop: null, sizeBottom: null, sizeShoe: null, sizeGloves: null, sizeHelmet: null,
        }]}
        stockProducts={[{
          sourceWorksiteId: "faena-1", productId: "helmet", productName: "Casco dieléctrico", productSku: null,
          isEpp: true, unitOfMeasure: "unidad", stockQuantity: 4, familyId: "fam-helmet", familyName: null,
          sizeLabel: null, sizeAttributeName: null,
        }]}
        initialSourceWorksiteId="faena-1"
        initialProductId="helmet"
        initialRequestItemId="item-1"
        initialQuantity={3}
      />,
    )
    expect((screen.getByLabelText("Cantidad (máx. 4 unidades)") as HTMLInputElement).value).toBe("3")
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))
    const [line] = JSON.parse((container.querySelector("input[name='itemsJson']") as HTMLInputElement).value) as Array<Record<string, unknown>>
    expect(line).toMatchObject({ productId: "helmet", quantity: 3, requestItemId: "item-1" })
  })
})


describe("DeliveryForm — firma de la persona y carga inicial (PER-09, FR-14)", () => {
  const baseProps = {
    today: "2026-08-31",
    worksites: [{ id: "faena-1", name: "Faena Santa Fe" }],
    workers: [{
      id: "worker-1", name: "Andrea Rojas", worksiteId: "faena-1", worksiteName: "Faena Santa Fe", position: "Operaria", rut: "12.345.678-9",
      sizeTop: null, sizeBottom: null, sizeShoe: null, sizeGloves: null, sizeHelmet: null,
    }],
    stockProducts: [{
      sourceWorksiteId: "faena-1", productId: "helmet", productName: "Casco", productSku: "EPP-001", isEpp: true, unitOfMeasure: "unidad",
      stockQuantity: 4, familyId: "fam-helmet", familyName: null, sizeLabel: null, sizeAttributeName: null,
    }],
  }

  function addHelmetFor(workerSelectIndex = 0) {
    fireEvent.change(screen.getAllByTestId("select")[workerSelectIndex]!, { target: { value: "worker-1" } })
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-helmet" } })
    fireEvent.change(screen.getByLabelText("Cantidad (máx. 4 unidades)"), { target: { value: "1" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))
  }

  it("con un EPP pide la firma de la persona y no deja registrar hasta que está completa", () => {
    render(<DeliveryForm {...baseProps} />)
    expect(screen.queryByText("Firma de la persona que recibe")).toBeNull()
    addHelmetFor()
    expect(screen.getByText("Firma de la persona que recibe")).toBeDefined()
    expect(screen.getByRole("button", { name: "Registrar entrega" })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: "Completar firma" }))
    expect(screen.getByRole("button", { name: "Registrar entrega" })).not.toBeDisabled()
  })

  it("F68: junto al botón apagado dice que falta la firma y deja de decirlo al completarla", () => {
    render(<DeliveryForm {...baseProps} />)
    // Sin EPP en la entrega no se pide firma, así que tampoco se avisa que falta.
    expect(screen.queryByText("Falta la firma")).toBeNull()
    addHelmetFor()
    expect(screen.getByText("Falta la firma")).toBeDefined()
    fireEvent.click(screen.getByRole("button", { name: "Completar firma" }))
    expect(screen.queryByText("Falta la firma")).toBeNull()
  })

  describe("F92: el pie nombra exactamente lo que falta y el botón apagado remite a ese motivo", () => {
    const register = () => screen.getByRole("button", { name: "Registrar entrega" })
    /** El texto al que apunta `aria-describedby` del botón: lo que lee quien usa lector de pantalla. */
    const reason = () => {
      const id = register().getAttribute("aria-describedby")
      return id ? document.getElementById(id)?.textContent : undefined
    }

    it("sin trabajador dice que falta elegir al trabajador, aunque ya haya EPP en la entrega", () => {
      render(<DeliveryForm {...baseProps} />)
      expect(register()).toBeDisabled()
      expect(reason()).toBe("Falta elegir al trabajador")
      // Con un EPP y sin trabajador no es «la firma» lo que falta: el nombre del firmante sale del trabajador.
      fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-helmet" } })
      fireEvent.change(screen.getByLabelText("Cantidad (máx. 4 unidades)"), { target: { value: "1" } })
      fireEvent.click(screen.getByRole("button", { name: "Agregar" }))
      expect(reason()).toBe("Falta elegir al trabajador")
      expect(screen.queryByText("Falta la firma")).toBeNull()
    })

    it("con trabajador y sin productos dice que falta agregar un producto", () => {
      render(<DeliveryForm {...baseProps} />)
      fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-1" } })
      expect(register()).toBeDisabled()
      expect(reason()).toBe("Falta agregar un producto")
    })

    it("con el nombre de quien firma vacío dice que falta el nombre y no la firma", () => {
      render(<DeliveryForm {...baseProps} />)
      addHelmetFor()
      expect(reason()).toBe("Falta la firma")
      fireEvent.click(screen.getByRole("button", { name: "Borrar nombre" }))
      expect(register()).toBeDisabled()
      expect(reason()).toBe("Falta el nombre de quien firma")
    })

    it("una cantidad en cero se nombra con el producto", () => {
      render(<DeliveryForm {...baseProps} />)
      addHelmetFor()
      fireEvent.click(screen.getByRole("button", { name: "Completar firma" }))
      expect(register()).not.toBeDisabled()
      expect(register()).not.toHaveAttribute("aria-describedby")
      fireEvent.change(screen.getByLabelText("Cantidad de Casco"), { target: { value: "0" } })
      expect(register()).toBeDisabled()
      expect(reason()).toBe("Falta la cantidad de Casco")
    })

    it("un canje a medias se nombra con el producto", () => {
      const { container } = render(<DeliveryForm {...baseProps} />)
      addHelmetFor()
      fireEvent.click(screen.getByRole("button", { name: "Completar firma" }))
      fireEvent.click(screen.getByLabelText("Retirar EPP usado al entregar Casco"))
      expect(register()).not.toBeDisabled()
      // El canje abre con producto, cantidad y motivo precargados: quitar el motivo lo deja a medias.
      const reasonSelect = [...container.querySelectorAll("select")].find((select) => select.querySelector("option[value='desgastado']"))!
      fireEvent.change(reasonSelect, { target: { value: "" } })
      expect(register()).toBeDisabled()
      expect(reason()).toBe("Completa el EPP usado que se retira de Casco: producto, cantidad y motivo")
    })
  })

  it("una entrega sin EPP no pide firma", () => {
    render(<DeliveryForm {...baseProps} stockProducts={[{
      sourceWorksiteId: "faena-1", productId: "tape", productName: "Cinta aisladora", productSku: "INS-001", isEpp: false, unitOfMeasure: "unidad",
      stockQuantity: 4, familyId: "fam-tape", familyName: null, sizeLabel: null, sizeAttributeName: null,
    }]} />)
    fireEvent.change(screen.getAllByTestId("select")[0]!, { target: { value: "worker-1" } })
    fireEvent.change(screen.getAllByTestId("select")[2]!, { target: { value: "fam-tape" } })
    fireEvent.change(screen.getByLabelText("Cantidad (máx. 4 unidades)"), { target: { value: "1" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }))
    expect(screen.queryByText("Firma de la persona que recibe")).toBeNull()
    expect(screen.getByRole("button", { name: "Registrar entrega" })).not.toBeDisabled()
  })

  it("sin permiso no ofrece «Carga inicial» y el tope de fecha sigue", async () => {
    render(<DeliveryForm {...baseProps} />)
    await screen.findByTestId("delivery-date-picker")
    expect(screen.queryByLabelText(/Carga inicial/)).toBeNull()
    expect(screen.getByTestId("delivery-date-picker")).toHaveAttribute("min", earliestDeliveryDate("2026-08-31"))
  })

  it("con permiso, «Carga inicial» quita la firma y sólo admite fechas anteriores al plazo", async () => {
    deliveryAdvisoriesAction.mockResolvedValue({ ok: true, canInitialLoad: true, messages: [], trainingPending: false })
    render(<DeliveryForm {...baseProps} />)
    const box = await screen.findByLabelText(/Carga inicial/)
    addHelmetFor()
    expect(screen.getByRole("button", { name: "Registrar entrega" })).toBeDisabled()
    fireEvent.click(box)
    expect(screen.queryByText("Firma de la persona que recibe")).toBeNull()
    expect(screen.getByTestId("delivery-date-picker")).not.toHaveAttribute("min")
    // No descuenta stock: sólo fechas anteriores al plazo de una entrega normal.
    expect(screen.getByTestId("delivery-date-picker")).toHaveAttribute("max", addDaysToPlainDate(earliestDeliveryDate("2026-08-31"), -1))
    expect(screen.getByText(/No descuenta stock/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Registrar entrega" })).not.toBeDisabled()
    expect(document.querySelector<HTMLInputElement>('input[type="hidden"][name="initialLoad"]')!.value).toBe("on")
  })

  it("muestra los avisos de certificación y de capacitación sin bloquear", async () => {
    deliveryAdvisoriesAction.mockResolvedValue({
      ok: true, canInitialLoad: false, trainingPending: true,
      messages: ["EPP sin certificación registrada: Casco.", "Capacitación de EPP pendiente (art. 13 DS 44): es la primera entrega de Casco a esta persona. Registra la sesión en Capacitación."],
    })
    render(<DeliveryForm {...baseProps} />)
    addHelmetFor()
    expect(await screen.findByText(/EPP sin certificación registrada: Casco/)).toBeDefined()
    expect(screen.getByText(/Capacitación de EPP pendiente \(art\. 13 DS 44\)/)).toBeDefined()
    expect(screen.getByRole("link", { name: "Registrar la sesión de capacitación de EPP" })).toHaveAttribute("href", "/prevencion/capacitacion")
  })
})
