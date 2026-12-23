// @vitest-environment jsdom
/**
 * Campos condicionales del ítem: el colaborador y el número de dosis aparecen
 * sólo cuando el concepto elegido los pide, sin recargar la página, y el
 * distintivo de "Costo pendiente" distingue un servicio sin precio de un
 * producto normal.
 */
import * as React from "react"
import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { ItemEditor } from "./item-editor"
import { blankItem } from "./request-form.helpers"
import { normalizePickerText } from "./product-picker.helpers"
import { sparePartMatchForVehicle } from "./spare-part-options"
import type { ItemRow, ProductOption, SparePartOption, WorkerOption, EquipmentOption, VehicleOption, PendingCotizacion } from "./request-form.types"

// Sin respuesta preparada, el buscador de repuestos no encuentra nada.
const searchParts = vi.hoisted(() => vi.fn<(input: { query: string; vehicleId: string | null }) => Promise<unknown>>(
  async () => ({ ok: true, parts: [], total: 0 }),
))
vi.mock("./actions", () => ({
  getWorkerEppStatusAction: vi.fn(async () => ({ activeRequest: null, lastDelivery: null })),
  searchSparePartsForRequestAction: (input: { query: string; vehicleId: string | null }) => searchParts(input),
}))

afterEach(() => {
  cleanup()
  searchParts.mockReset()
  searchParts.mockImplementation(async () => ({ ok: true, parts: [], total: 0 }))
})

const WORKERS: WorkerOption[] = [
  { id: "w-1", firstName: "Ana", lastName: "Colaboradora", rut: "11.111.111-1", sizeTop: null, sizeBottom: null, sizeShoe: null, sizeGloves: null, sizeHelmet: null },
  { id: "w-2", firstName: "Beto", lastName: "Operario", rut: "22.222.222-2", sizeTop: null, sizeBottom: null, sizeShoe: null, sizeGloves: null, sizeHelmet: null },
]

function product(overrides: Partial<ProductOption>): ProductOption {
  return {
    id: "prod-x", sku: "SKU-X", name: "Producto", isEpp: false, isService: false, requiresWorker: false,
    equipmentKind: null,
    unitOfMeasure: "unidad", categoryName: "cat", referencePrice: null, familyId: null,
    preferredSupplierId: null, attributes: [],
    ...overrides,
  }
}

const VACUNA = product({
  id: "prod-srv-vacuna", sku: "SRV-VACUNA", name: "Vacuna",
  isService: true, requiresWorker: true, unitOfMeasure: "dosis",
  // El nº de dosis gobierna la cantidad del ítem: son el mismo número.
  attributes: [{ id: "pa-dosis", name: "Número de dosis", type: "integer", isRequired: true, drivesQuantity: true, options: null }],
})

const MONOGAS = product({
  id: "prod-srv-monogas", sku: "SRV-MONOGAS", name: "Mantención de monogás",
  isService: true, unitOfMeasure: "servicio", equipmentKind: "monogas",
  attributes: [{ id: "pa-marca", name: "Marca", type: "text", isRequired: false, drivesQuantity: false, options: null }],
})

const CASCO = product({ id: "prod-casco", sku: "EPP-1", name: "Casco", isEpp: true })

function itemFor(prod: ProductOption, overrides: Partial<ItemRow> = {}): ItemRow {
  return {
    ...blankItem("k-1"),
    productId: prod.id,
    productName: prod.name,
    isEpp: prod.isEpp,
    unitOfMeasure: prod.unitOfMeasure,
    attributes: prod.attributes.map((attribute) => ({
      attributeId: attribute.id, attributeName: attribute.name, value: "",
      isRequired: attribute.isRequired, type: attribute.type, options: [],
      drivesQuantity: attribute.drivesQuantity,
    })),
    ...overrides,
  }
}

function renderItem(
  prod: ProductOption,
  overrides: Partial<ItemRow> = {},
  props: { readOnly?: boolean; equipment?: EquipmentOption[] } = {},
) {
  return render(
    <ItemEditor
      item={itemFor(prod, overrides)}
      idx={0}
      products={[CASCO, MONOGAS, VACUNA]}
      suppliers={[]}
      workers={WORKERS}
      equipment={props.equipment}
      readOnly={props.readOnly ?? false}
      requestType="otro"
      maxFileSizeMb={10}
      onUpdate={vi.fn()}
      onSelectProduct={vi.fn()}
      onSelectFreeProduct={vi.fn()}
      onClearProduct={vi.fn()}
      onUpdateAttr={vi.fn()}
      onUpdateWorker={vi.fn()}
      onRemove={vi.fn()}
      canRemove={false}
    />,
  )
}

describe("ItemEditor — campos condicionales de servicio", () => {
  it("una vacuna muestra Colaborador y Número de dosis", () => {
    renderItem(VACUNA)

    expect(screen.getByLabelText(/Colaborador/)).toBeInTheDocument()
    const dosis = screen.getByLabelText(/Número de dosis/)
    expect(dosis).toBeInTheDocument()
    // Entero ≥ 1: el control no ofrece decimales ni negativos.
    expect(dosis).toHaveAttribute("type", "number")
    expect(dosis).toHaveAttribute("min", "1")
    expect(dosis).toHaveAttribute("step", "1")
  })

  it("un servicio que no es nominado no pide colaborador", () => {
    renderItem(MONOGAS)

    expect(screen.queryByLabelText(/Colaborador/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Número de dosis/)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Código del equipo/)).toBeInTheDocument()
  })

  it("el equipo se identifica por código escrito, no eligiéndolo de una lista", () => {
    renderItem(MONOGAS)
    const campo = screen.getByLabelText(/Código del equipo/)

    // Campo de texto libre: sin él, un monogás que nadie dio de alta antes
    // dejaba la mantención imposible de pedir.
    expect(campo.tagName).toBe("INPUT")
    expect(campo).not.toHaveAttribute("role", "combobox")
    // Los códigos ya conocidos se ofrecen como sugerencias, no como opciones.
    expect(campo).toHaveAttribute("list")
  })

  it("avisa si el código escrito dará de alta un equipo nuevo", () => {
    renderItem(MONOGAS, { equipmentCode: "mg-014" }, {
      equipment: [{ id: "eq-1", code: "MG-014", name: "Detector monogás H2S", kind: "monogas", worksiteId: "ws-1" }],
    })
    expect(screen.getByText(/Ya está en el catálogo: Detector monogás H2S/)).toBeInTheDocument()

    cleanup()
    renderItem(MONOGAS, { equipmentCode: "000123456789" })
    expect(screen.getByText(/se dará de alta/i)).toBeInTheDocument()
  })

  it("un EPP corriente en una solicitud 'otro' no muestra ninguno de los dos", () => {
    renderItem(CASCO)

    expect(screen.queryByLabelText(/Colaborador/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Número de dosis/)).not.toBeInTheDocument()
  })

  it("marca los servicios como costo pendiente y no como $0", () => {
    renderItem(VACUNA)
    expect(screen.getByText("Costo pendiente")).toBeInTheDocument()

    cleanup()
    renderItem(CASCO)
    expect(screen.queryByText("Costo pendiente")).not.toBeInTheDocument()
  })

  it("el colaborador se busca por nombre o RUT en vez de recorrer una lista", () => {
    renderItem(VACUNA)
    const picker = screen.getByLabelText(/Colaborador/)
    expect(picker).toHaveAttribute("role", "combobox")
    expect(picker).toHaveAttribute("aria-expanded", "false")
  })

  it("en consulta muestra el colaborador asignado sin ofrecer el selector", () => {
    renderItem(VACUNA, { workerId: "w-1", workerName: "Ana Colaboradora" }, { readOnly: true })
    // La consulta es un resumen (dl), no un formulario deshabilitado.
    const term = screen.getByText("Colaborador:")
    expect(term.nextElementSibling).toHaveTextContent("Ana Colaboradora")
    expect(screen.queryByLabelText(/Colaborador/)).toBeNull()
    expect(screen.queryByRole("combobox")).toBeNull()
  })
})

describe("ItemEditor — variantes de una familia", () => {
  const botin = (id: string, size: string, color: string, sku: string) => product({
    id, sku, name: "Botín de seguridad", isEpp: true, unitOfMeasure: "par", familyId: "botin",
    attributes: [
      { id: `${id}-talla`, name: "Talla calzado", type: "select", isRequired: true, drivesQuantity: false, options: JSON.stringify([size]) },
      { id: `${id}-color`, name: "Color", type: "select", isRequired: true, drivesQuantity: false, options: JSON.stringify([color]) },
    ],
  })
  const BOTIN = [
    botin("42-negro", "42", "Negro", "EPP-001"),
    botin("42-cafe", "42", "Café", "EPP-002"),
    botin("43-negro", "43", "Negro", "EPP-003"),
  ]

  it("ofrece elegir el color además de la talla cuando la familia los mezcla", () => {
    render(
      <ItemEditor
        item={itemFor(BOTIN[1]!)}
        idx={0}
        products={BOTIN}
        suppliers={[]}
        workers={WORKERS}
        readOnly={false}
        requestType="epp"
        maxFileSizeMb={10}
        onUpdate={vi.fn()}
        onSelectProduct={vi.fn()}
        onSelectFreeProduct={vi.fn()}
        onClearProduct={vi.fn()}
        onUpdateAttr={vi.fn()}
        onUpdateWorker={vi.fn()}
        onRemove={vi.fn()}
        canRemove={false}
      />,
    )
    expect(screen.getByRole("combobox", { name: /Talla calzado/ })).toHaveTextContent("42")
    expect(screen.getByRole("combobox", { name: /^Color/ })).toHaveTextContent("Café")
  })
})


// ── Repuestos y servicios: equipo de flota, OT y precio estimado ─────────────

const FLEET: VehicleOption[] = [
  {
    id: "v-1", code: "KA-135", plate: "RBYD-98", label: "KA-135 · RBYD-98", hint: "Camión · Biodiversa",
    worksiteId: "ws-1", brand: "Scania", model: "R450", operationalStatus: "operativo",
    openWorkOrders: [
      { id: "ot-1", folio: "OT-BIO-0007", status: "en_ejecucion" },
      { id: "ot-2", folio: "OT-BIO-0009", status: "solicitada" },
    ],
  },
  {
    id: "v-2", code: "MQ-01", plate: "MQ-01", label: "MQ-01", hint: "Excavadora · Biodiversa",
    worksiteId: "ws-1", brand: null, model: null, operationalStatus: "mantencion", openWorkOrders: [],
  },
  {
    id: "v-3", code: "KA-200", plate: "BCDF-12", label: "KA-200 · BCDF-12", hint: "Camión · Cholguán",
    worksiteId: "ws-2", brand: "Volvo", model: "FH", operationalStatus: "operativo", openWorkOrders: [],
  },
]

function renderQuotation(
  requestType: "repuestos" | "servicios",
  overrides: Partial<ItemRow> = {},
  props: {
    readOnly?: boolean
    worksiteId?: string
    onUpdate?: (patch: Partial<ItemRow>) => void
    onSelectVehicle?: (vehicleId: string) => void
    onSelectWorkOrder?: (workOrderId: string) => void
    quotationRule?: string
    quotationNotice?: string | null
  } = {},
) {
  return render(
    <ItemEditor
      item={{ ...blankItem("k-1"), productNameFree: "Manguera hidráulica", ...overrides }}
      idx={0}
      products={[]}
      suppliers={[{ id: "sup-1", name: "Repuestos del Sur" }]}
      vehicles={FLEET}
      worksiteId={props.worksiteId ?? "ws-1"}
      readOnly={props.readOnly ?? false}
      requestType={requestType}
      maxFileSizeMb={10}
      quotationRule={props.quotationRule}
      quotationNotice={props.quotationNotice}
      onUpdate={props.onUpdate ?? vi.fn()}
      onSelectVehicle={props.onSelectVehicle ?? vi.fn()}
      onSelectWorkOrder={props.onSelectWorkOrder ?? vi.fn()}
      onSelectProduct={vi.fn()}
      onSelectFreeProduct={vi.fn()}
      onClearProduct={vi.fn()}
      onUpdateAttr={vi.fn()}
      onUpdateWorker={vi.fn()}
      onRemove={vi.fn()}
      canRemove={false}
    />,
  )
}

function pendingCotizacion(): PendingCotizacion {
  return {
    _id: "c-1", file: new File(["x"], "cot.pdf"), fileName: "cot.pdf", fileSize: 1024,
    totalAmount: "900000", supplierId: "", supplierNameFree: "Proveedor X",
  }
}

describe("ItemEditor — equipo de flota en repuestos y servicios", () => {
  beforeAll(() => {
    // Radix Select pide estas APIs del puntero y del scroll, que jsdom no trae.
    Object.assign(window.HTMLElement.prototype, {
      hasPointerCapture: () => false,
      releasePointerCapture: () => {},
      scrollIntoView: () => {},
    })
  })

  it("repuestos: muestra el combobox de flota y oculta patente libre al elegir un vehículo", () => {
    renderQuotation("repuestos")
    const flota = screen.getByRole("combobox", { name: /Equipo de flota/ })
    expect(flota).toHaveAttribute("placeholder", "Busca por código o patente")
    // Sin equipo elegido, los campos libres siguen disponibles («otro equipo»).
    expect(screen.getByLabelText(/Patente \/ código interno/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Equipo \/ máquina/)).toBeInTheDocument()
    expect(screen.queryByRole("combobox", { name: /Orden de trabajo/ })).toBeNull()

    cleanup()
    renderQuotation("repuestos", { vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98" })
    expect(screen.getByRole("combobox", { name: /Equipo de flota/ })).toHaveValue("KA-135 · RBYD-98")
    expect(screen.queryByLabelText(/Patente \/ código interno/)).toBeNull()
    expect(screen.queryByLabelText(/Equipo \/ máquina/)).toBeNull()
    expect(screen.queryByLabelText(/^Marca/)).toBeNull()
    expect(screen.queryByLabelText(/^Modelo/)).toBeNull()
    // El N.° de parte es del repuesto, no del equipo.
    expect(screen.getByLabelText(/N° de parte/)).toBeInTheDocument()
  })

  it("ofrece sólo los equipos de la faena del formulario y avisa la elección", () => {
    const onSelectVehicle = vi.fn()
    renderQuotation("repuestos", {}, { onSelectVehicle })
    fireEvent.focus(screen.getByRole("combobox", { name: /Equipo de flota/ }))

    expect(screen.getByRole("option", { name: /KA-135 · RBYD-98/ })).toBeInTheDocument()
    expect(screen.getByRole("option", { name: /MQ-01/ })).toBeInTheDocument()
    expect(screen.queryByRole("option", { name: /KA-200/ })).toBeNull()
    // «Otro equipo» devuelve el ítem a los campos libres.
    expect(screen.getByRole("option", { name: "Otro equipo (no está en flota)" })).toBeInTheDocument()

    fireEvent.mouseDown(screen.getByRole("option", { name: /KA-135 · RBYD-98/ }))
    expect(onSelectVehicle).toHaveBeenCalledWith("v-1")
  })

  it("un equipo ya vinculado sigue visible aunque el catálogo no lo traiga", () => {
    renderQuotation("repuestos", { vehicleId: "v-viejo", vehicleLabel: "KA-001 · VIEJ-01" })
    expect(screen.getByRole("combobox", { name: /Equipo de flota/ })).toHaveValue("KA-001 · VIEJ-01")
  })

  it("muestra las OT abiertas del vehículo elegido", () => {
    const onSelectWorkOrder = vi.fn()
    renderQuotation("repuestos", { vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98" }, { onSelectWorkOrder })

    const trigger = screen.getByRole("combobox", { name: /Orden de trabajo/ })
    fireEvent.keyDown(trigger, { key: "Enter" })
    expect(screen.getByRole("option", { name: "Sin OT" })).toBeInTheDocument()
    // Estado en español, nunca el valor crudo de la base.
    expect(screen.getByRole("option", { name: "OT-BIO-0007 · En taller" })).toBeInTheDocument()
    expect(screen.getByRole("option", { name: "OT-BIO-0009 · Por asignar" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("option", { name: "OT-BIO-0007 · En taller" }))
    expect(onSelectWorkOrder).toHaveBeenCalledWith("ot-1")
  })

  it("un ítem que viene de una nota de pedido no deja cambiar el equipo ni la OT", () => {
    renderQuotation("repuestos", {
      vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007", partsNoteItemId: "npi-1",
    })
    expect(screen.getByRole("combobox", { name: /Equipo de flota/ })).toBeDisabled()
    expect(screen.getByRole("combobox", { name: /Orden de trabajo/ })).toBeDisabled()
    expect(screen.getByText("Viene de una nota de pedido: el equipo y la OT no se pueden cambiar.")).toBeInTheDocument()

    // Sin nota de pedido siguen editables.
    cleanup()
    renderQuotation("repuestos", { vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007" })
    expect(screen.getByRole("combobox", { name: /Equipo de flota/ })).not.toBeDisabled()
    expect(screen.getByRole("combobox", { name: /Orden de trabajo/ })).not.toBeDisabled()
  })

  it("un equipo sin OT abiertas lo dice en vez de ofrecer una lista vacía", () => {
    renderQuotation("repuestos", { vehicleId: "v-2", vehicleLabel: "MQ-01" })
    expect(screen.getByText("Este equipo no tiene OT abiertas.")).toBeInTheDocument()
  })

  it("repuestos: muestra proveedor sugerido y precio estimado", () => {
    const onUpdate = vi.fn()
    renderQuotation("repuestos", {}, { onUpdate })
    expect(screen.getByLabelText(/Proveedor sugerido/)).toBeInTheDocument()
    const precio = screen.getByLabelText(/Precio unitario estimado \(CLP\)/)
    expect(precio).toHaveAttribute("type", "number")
    expect(screen.getByText("Opcional. Bajo el umbral permite enviar sin cotización.")).toBeInTheDocument()

    fireEvent.change(precio, { target: { value: "35000" } })
    expect(onUpdate).toHaveBeenCalledWith({ estimatedUnitPrice: "35000" })
  })

  it("servicios: ofrece el equipo de flota pero no el precio estimado ni el proveedor sugerido", () => {
    renderQuotation("servicios")
    expect(screen.getByRole("combobox", { name: /Equipo de flota/ })).toBeInTheDocument()
    expect(screen.getByLabelText(/Ubicación/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Precio unitario estimado/)).toBeNull()
    expect(screen.queryByLabelText(/Proveedor sugerido/)).toBeNull()
  })

  it("en consulta resume el equipo, la OT, el precio estimado y el proveedor sugerido", () => {
    renderQuotation("repuestos", {
      vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007",
      estimatedUnitPrice: "35000", suggestedSupplierId: "sup-1",
    }, { readOnly: true })

    expect(screen.getByText("Equipo de flota:").nextElementSibling).toHaveTextContent("KA-135 · RBYD-98")
    expect(screen.getByText("Orden de trabajo:").nextElementSibling).toHaveTextContent("OT-BIO-0007")
    expect(screen.getByText("Precio estimado:").nextElementSibling).toHaveTextContent(/35\.000/)
    expect(screen.getByText("Proveedor sugerido:").nextElementSibling).toHaveTextContent("Repuestos del Sur")
    expect(screen.queryByRole("combobox")).toBeNull()
  })

  it("«Escribir nombre...» abre el campo del proveedor aunque no se haya elegido otro antes", async () => {
    renderQuotation("repuestos", { cotizaciones: [{ ...pendingCotizacion(), supplierNameFree: "" }] })
    const select = screen.getByRole("combobox", { name: /^Proveedor$/ })
    expect(select).toHaveTextContent("Seleccionar...")
    fireEvent.keyDown(select, { key: "Enter" })
    fireEvent.click(await screen.findByRole("option", { name: "Escribir nombre..." }))
    expect(await screen.findByPlaceholderText("Nombre del proveedor")).toBeInTheDocument()
  })

  it("una cotización con el proveedor ya escrito lo muestra en el campo de texto", () => {
    renderQuotation("repuestos", { cotizaciones: [pendingCotizacion()] })
    expect(screen.getByPlaceholderText("Nombre del proveedor")).toHaveValue("Proveedor X")
  })

  it("las cotizaciones explican la regla y avisan lo que falta sólo si ya hay archivos", () => {
    const rule = "Bajo $500.000 basta una cotización o el precio unitario estimado de cada ítem."
    renderQuotation("repuestos", {}, { quotationRule: rule, quotationNotice: "Sobre $500.000 se requieren 3 cotizaciones." })
    expect(screen.getByText(rule)).toBeInTheDocument()
    // Sin archivos, el pendiente vive en el resumen; bajo el ítem sería ruido.
    expect(screen.queryByText("Sobre $500.000 se requieren 3 cotizaciones.")).toBeNull()

    cleanup()
    renderQuotation("repuestos", { cotizaciones: [pendingCotizacion()] }, {
      quotationRule: rule, quotationNotice: "Sobre $500.000 se requieren 3 cotizaciones.",
    })
    expect(screen.getByText("Sobre $500.000 se requieren 3 cotizaciones.")).toBeInTheDocument()

    cleanup()
    renderQuotation("repuestos", { cotizaciones: [pendingCotizacion()] }, { quotationRule: rule, quotationNotice: null })
    expect(screen.queryByText(/se requieren 3 cotizaciones/)).toBeNull()
  })
})


// ── Repuestos: buscador del catálogo sobre el campo de descripción ───────────

const FILTRO: SparePartOption = {
  id: "rpt-1", sku: "RPT-001", name: "Filtro de aceite", partNumber: "1R-0750", partBrand: "Caterpillar",
  unitOfMeasure: "unidad", lastPrice: 35_000, preferredSupplierId: "sup-1", purchasedForVehicleIds: ["v-4"],
}
const ORING: SparePartOption = {
  id: "rpt-2", sku: "RPT-002", name: "O-ring hidráulico", partNumber: null, partBrand: null,
  unitOfMeasure: "unidad", lastPrice: null, preferredSupplierId: null, purchasedForVehicleIds: [],
}
const PASTILLA: SparePartOption = {
  id: "rpt-3", sku: "RPT-003", name: "Pastilla de freno", partNumber: "PF-200", partBrand: "Bosch",
  unitOfMeasure: "juego", lastPrice: 18_900, preferredSupplierId: null, purchasedForVehicleIds: ["v-1"],
}
const VIEJO: SparePartOption = {
  id: "rpt-4", sku: "RPT-004", name: "Filtro descontinuado", partNumber: "XX-1", partBrand: null,
  unitOfMeasure: "unidad", lastPrice: null, preferredSupplierId: null, purchasedForVehicleIds: [], isInactive: true,
}
// El catálogo llega alfabético del servidor.
const SPARE_PARTS = [FILTRO, VIEJO, ORING, PASTILLA]
// v-4 es otro Scania R450: un repuesto comprado para él cuenta como «mismo modelo» de v-1.
const FLEET_WITH_MODEL: VehicleOption[] = [
  ...FLEET,
  {
    id: "v-4", code: "KA-140", plate: "RBYD-99", label: "KA-140 · RBYD-99", hint: "Camión · Biodiversa",
    worksiteId: "ws-1", brand: "scania", model: "r450", operationalStatus: "operativo", openWorkOrders: [],
  },
]

/**
 * Como el servicio: sólo activos; sin texto, lo comprado para el equipo o su
 * modelo; con texto, nombre, SKU, N° de parte (también sin guion) o marca. En el
 * orden alfabético del catálogo: subir lo del equipo es del buscador.
 */
function fakeSearch({ query, vehicleId }: { query: string; vehicleId: string | null }) {
  const compact = (value: string) => normalizePickerText(value).replace(/[^a-z0-9]/g, "")
  const needle = normalizePickerText(query)
  const parts = SPARE_PARTS.filter((part) => !part.isInactive).filter((part) => query
    ? [part.name, part.sku, part.partNumber ?? "", part.partBrand ?? ""].some((field) =>
        normalizePickerText(field).includes(needle) || (compact(query) !== "" && compact(field).includes(compact(query))))
    : sparePartMatchForVehicle(part, vehicleId ?? "", FLEET_WITH_MODEL) !== null)
  return Promise.resolve({ ok: true, parts, total: parts.length })
}

function renderRepuesto(
  overrides: Partial<ItemRow> = {},
  props: {
    readOnly?: boolean
    spareParts?: SparePartOption[]
    onUpdate?: (patch: Partial<ItemRow>) => void
    onSelectProduct?: (productId: string) => void
    onSelectSparePart?: (part: SparePartOption) => void
    onClearProduct?: () => void
  } = {},
) {
  return render(
    <ItemEditor
      item={{ ...blankItem("k-1"), ...overrides }}
      idx={0}
      products={[]}
      spareParts={props.spareParts ?? SPARE_PARTS}
      suppliers={[{ id: "sup-1", name: "Repuestos del Sur" }]}
      vehicles={FLEET_WITH_MODEL}
      worksiteId="ws-1"
      readOnly={props.readOnly ?? false}
      requestType="repuestos"
      maxFileSizeMb={10}
      onUpdate={props.onUpdate ?? vi.fn()}
      onSelectProduct={props.onSelectProduct ?? vi.fn()}
      onSelectSparePart={props.onSelectSparePart}
      onSelectFreeProduct={vi.fn()}
      onClearProduct={props.onClearProduct ?? vi.fn()}
      onUpdateAttr={vi.fn()}
      onUpdateWorker={vi.fn()}
      onRemove={vi.fn()}
      canRemove={false}
    />,
  )
}

/** El formulario real guarda el ítem; este arnés repite sólo lo que el editor necesita de él. */
function RepuestoHarness({ initial = {} }: { initial?: Partial<ItemRow> }) {
  const [item, setItem] = React.useState<ItemRow>({ ...blankItem("k-1"), ...initial })
  return (
    <ItemEditor
      item={item}
      idx={0}
      products={[]}
      spareParts={SPARE_PARTS}
      suppliers={[]}
      vehicles={FLEET_WITH_MODEL}
      worksiteId="ws-1"
      readOnly={false}
      requestType="repuestos"
      maxFileSizeMb={10}
      onUpdate={(patch) => setItem((prev) => ({ ...prev, ...patch }))}
      onSelectProduct={(id) => {
        const part = SPARE_PARTS.find((candidate) => candidate.id === id)!
        setItem((prev) => ({ ...prev, productId: id, productName: part.name, productNameFree: "", partNumber: "" }))
      }}
      onSelectFreeProduct={vi.fn()}
      onClearProduct={() => setItem((prev) => ({ ...prev, productId: null, productName: "", productNameFree: "" }))}
      onUpdateAttr={vi.fn()}
      onUpdateWorker={vi.fn()}
      onRemove={vi.fn()}
      canRemove={false}
    />
  )
}

function descripcion() {
  return screen.getByRole("combobox", { name: /Descripción/ })
}

function optionNames() {
  return screen.getAllByRole("option").map((option) => option.textContent ?? "")
}

describe("ItemEditor — repuestos: buscador del catálogo", () => {
  beforeAll(() => {
    Object.assign(window.HTMLElement.prototype, {
      hasPointerCapture: () => false,
      releasePointerCapture: () => {},
      scrollIntoView: () => {},
    })
  })
  beforeEach(() => {
    searchParts.mockReset()
    searchParts.mockImplementation(fakeSearch)
  })

  it("la descripción es un buscador que sigue aceptando texto libre sin confirmarlo", () => {
    const onUpdate = vi.fn()
    renderRepuesto({}, { onUpdate })
    const campo = descripcion()
    // El mismo texto de ayuda de siempre: quien pide algo sin catalogar sólo escribe.
    expect(campo).toHaveAttribute("placeholder", "Describe el ítem requerido...")

    fireEvent.change(campo, { target: { value: "Manguera hidráulica" } })
    expect(onUpdate).toHaveBeenCalledWith({ productNameFree: "Manguera hidráulica", productId: null })
    expect(screen.getByText(/Si no está catalogado, Compras lo cataloga al comprar/)).toBeInTheDocument()
  })

  it("pregunta al servidor lo escrito y muestra SKU, N° de parte, marca y último precio", async () => {
    render(<RepuestoHarness />)
    fireEvent.change(descripcion(), { target: { value: "filtro" } })

    const filtro = await screen.findByRole("option", { name: /Filtro de aceite/ })
    expect(searchParts).toHaveBeenLastCalledWith({ query: "filtro", vehicleId: null })
    expect(optionNames()).toHaveLength(1)
    expect(filtro).toHaveTextContent("RPT-001")
    expect(filtro).toHaveTextContent("N° 1R-0750 · Caterpillar · $35.000")
    // Sin N° de parte ni precio no se inventa una segunda línea.
    fireEvent.change(descripcion(), { target: { value: "o-ring" } })
    expect(await screen.findByRole("option", { name: /O-ring hidráulico/ })).not.toHaveTextContent("N°")
  })

  it("un repuesto que nunca se compró muestra su precio de referencia rotulado en la opción", async () => {
    const aceite: SparePartOption = {
      id: "rpt-5", sku: "RPT-005", name: "Aceite motor 15W40", partNumber: "QA-901", partBrand: "QA_Lubri",
      unitOfMeasure: "unidad", lastPrice: null, referencePrice: 9_900, preferredSupplierId: null, purchasedForVehicleIds: [],
    }
    searchParts.mockResolvedValue({ ok: true, parts: [aceite], total: 1 })
    render(<RepuestoHarness />)
    fireEvent.change(descripcion(), { target: { value: "aceite" } })
    expect(await screen.findByRole("option", { name: /Aceite motor/ })).toHaveTextContent("N° QA-901 · QA_Lubri · $9.900 · Referencia")
  })

  it("sin equipo ni texto no pregunta nada; con texto conserva el orden del catálogo y no rotula", async () => {
    render(<RepuestoHarness />)
    fireEvent.focus(descripcion())
    expect(screen.queryByRole("option")).toBeNull()
    expect(searchParts).not.toHaveBeenCalled()

    fireEvent.change(descripcion(), { target: { value: "o" } })
    await waitFor(() => expect(optionNames()).toHaveLength(3))
    const names = optionNames()
    expect(names).toHaveLength(3)
    expect(names[0]).toContain("Filtro de aceite")
    expect(names[1]).toContain("O-ring hidráulico")
    expect(names[2]).toContain("Pastilla de freno")
    expect(screen.queryByText("Para este equipo")).toBeNull()
    expect(screen.queryByText("Mismo modelo")).toBeNull()
  })

  it("con un equipo elegido y sin texto ofrece lo comprado para él y para su modelo", async () => {
    renderRepuesto({ vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98" })
    fireEvent.focus(descripcion())

    const initial = await screen.findAllByRole("option")
    expect(searchParts).toHaveBeenLastCalledWith({ query: "", vehicleId: "v-1" })
    expect(initial).toHaveLength(2)
    expect(initial[0]).toHaveTextContent("Pastilla de freno")
    expect(initial[1]).toHaveTextContent("Filtro de aceite")
  })

  it("con un equipo elegido suben primero los comprados para él, luego los del mismo modelo", async () => {
    renderRepuesto({ vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", productNameFree: "o" })
    fireEvent.focus(descripcion())

    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(3))
    const options = screen.getAllByRole("option")
    expect(options[0]).toHaveTextContent("Pastilla de freno")
    expect(within(options[0]!).getByText("Para este equipo")).toBeInTheDocument()
    expect(options[1]).toHaveTextContent("Filtro de aceite")
    expect(within(options[1]!).getByText("Mismo modelo")).toBeInTheDocument()
    expect(options[2]).toHaveTextContent("O-ring hidráulico")
    expect(within(options[2]!).queryByText(/Para este equipo|Mismo modelo/)).toBeNull()
  })

  it("muestra lo que el servidor encontró sin volver a filtrarlo (N° de parte sin guion)", async () => {
    render(<RepuestoHarness />)
    fireEvent.change(descripcion(), { target: { value: "1r0750" } })

    expect(await screen.findByRole("option", { name: /Filtro de aceite/ })).toBeInTheDocument()
    expect(optionNames()).toHaveLength(1)
  })

  it("elegir una fila entrega al formulario el repuesto con sus datos", async () => {
    const onSelectSparePart = vi.fn()
    const onSelectProduct = vi.fn()
    renderRepuesto({ productNameFree: "pastilla" }, { onSelectSparePart, onSelectProduct })
    fireEvent.focus(descripcion())
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Pastilla de freno/ }))

    expect(onSelectSparePart).toHaveBeenCalledWith(PASTILLA)
    expect(onSelectProduct).not.toHaveBeenCalled()
  })

  it("un fallo de la búsqueda se dice y deja seguir con texto libre", async () => {
    searchParts.mockResolvedValue({ ok: false, message: "No se pudo buscar en el catálogo de repuestos" })
    renderRepuesto({ productNameFree: "filtro" })
    expect((await screen.findByRole("status")).textContent).toContain("Puedes describirlo con tus palabras")
  })

  it("con el teclado: Enter tras escribir no elige nada; ArrowDown + Enter elige la primera", async () => {
    const onSelectProduct = vi.fn()
    render(
      <ItemEditor
        item={{ ...blankItem("k-1"), productNameFree: "filtro" }}
        idx={0}
        products={[]}
        spareParts={SPARE_PARTS}
        suppliers={[]}
        vehicles={FLEET_WITH_MODEL}
        worksiteId="ws-1"
        readOnly={false}
        requestType="repuestos"
        maxFileSizeMb={10}
        onUpdate={vi.fn()}
        onSelectProduct={onSelectProduct}
        onSelectFreeProduct={vi.fn()}
        onClearProduct={vi.fn()}
        onUpdateAttr={vi.fn()}
        onUpdateWorker={vi.fn()}
        onRemove={vi.fn()}
        canRemove={false}
      />,
    )
    const campo = descripcion()
    fireEvent.focus(campo)
    expect(await screen.findAllByRole("option")).toHaveLength(1)
    // Nada activo todavía: la primera sugerencia no se elige por inercia.
    expect(campo).not.toHaveAttribute("aria-activedescendant")

    fireEvent.keyDown(campo, { key: "Enter" })
    expect(onSelectProduct).not.toHaveBeenCalled()
    expect(screen.queryByRole("listbox")).toBeNull()

    fireEvent.keyDown(campo, { key: "ArrowDown" })
    expect(screen.getByRole("option", { selected: true })).toHaveTextContent("Filtro de aceite")
    fireEvent.keyDown(campo, { key: "Enter" })
    expect(onSelectProduct).toHaveBeenCalledWith("rpt-1")
  })

  it("con un repuesto elegido muestra nombre, SKU, N° de parte y marca de lectura", () => {
    renderRepuesto({ productId: "rpt-1", productName: "Filtro de aceite", partNumber: "" })

    const ficha = screen.getByRole("group", { name: "Repuesto elegido" })
    expect(ficha).toHaveTextContent("Filtro de aceite")
    const datos = within(ficha).getByLabelText("Datos del repuesto")
    expect(within(datos).getByText("SKU:").nextElementSibling).toHaveTextContent("RPT-001")
    expect(within(datos).getByText("N° de parte:").nextElementSibling).toHaveTextContent("1R-0750")
    expect(within(datos).getByText("Marca del repuesto:").nextElementSibling).toHaveTextContent("Caterpillar")
    // Ni buscador ni N° de parte libre: el repuesto ya lo dice.
    expect(screen.queryByRole("combobox", { name: /Descripción/ })).toBeNull()
    expect(screen.queryByLabelText(/N° de parte/)).toBeNull()
    // El precio estimado sigue siendo editable y dice de dónde viene la sugerencia.
    expect(screen.getByLabelText(/Precio unitario estimado/)).toBeEnabled()
    expect(screen.getByText(/Último precio conocido en el catálogo: \$35\.000/)).toBeInTheDocument()
  })

  it("un repuesto sin N° de parte ni marca muestra sólo su SKU", () => {
    renderRepuesto({ productId: "rpt-2", productName: "O-ring hidráulico" })
    const datos = screen.getByLabelText("Datos del repuesto")
    expect(within(datos).getByText("SKU:")).toBeInTheDocument()
    expect(within(datos).queryByText("N° de parte:")).toBeNull()
    expect(within(datos).queryByText("Marca del repuesto:")).toBeNull()
  })

  it("«Cambiar» devuelve al buscador y de ahí se vuelve a texto libre", async () => {
    render(<RepuestoHarness />)
    fireEvent.change(descripcion(), { target: { value: "filtro" } })
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Filtro de aceite/ }))
    expect(screen.getByRole("group", { name: "Repuesto elegido" })).toBeInTheDocument()
    expect(screen.queryByLabelText(/N° de parte/)).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Cambiar" }))
    expect(screen.queryByRole("group", { name: "Repuesto elegido" })).toBeNull()
    // El foco vuelve al buscador, vacío, y el N° de parte libre reaparece.
    expect(descripcion()).toHaveValue("")
    expect(descripcion()).toHaveFocus()
    expect(screen.getByLabelText(/N° de parte/)).toBeInTheDocument()

    fireEvent.change(descripcion(), { target: { value: "Filtro marca Donaldson" } })
    expect(descripcion()).toHaveValue("Filtro marca Donaldson")
    expect(screen.queryByRole("group", { name: "Repuesto elegido" })).toBeNull()
  })

  it("al elegir el foco pasa a la ficha del repuesto", async () => {
    render(<RepuestoHarness />)
    fireEvent.change(descripcion(), { target: { value: "pastilla" } })
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Pastilla de freno/ }))

    expect(screen.getByRole("group", { name: "Repuesto elegido" })).toHaveFocus()
  })

  it("un borrador que ya trae su repuesto no roba el foco al abrirse", () => {
    renderRepuesto({ productId: "rpt-1", productName: "Filtro de aceite" })
    expect(screen.getByRole("group", { name: "Repuesto elegido" })).not.toHaveFocus()
  })

  it("un repuesto desactivado después de pedirse se ve, dice que hay que cambiarlo antes de enviar, y se puede cambiar", () => {
    renderRepuesto({ productId: "rpt-4", productName: "Filtro descontinuado" })
    expect(screen.getByRole("group", { name: "Repuesto elegido" })).toHaveTextContent("Repuesto desactivado — cámbialo antes de enviar")
    expect(screen.getByRole("button", { name: "Cambiar" })).toBeInTheDocument()
  })

  it("un ítem de texto libre conserva su N° de parte escrito", () => {
    renderRepuesto({ productNameFree: "Manguera hidráulica", partNumber: "MH-9" })
    expect(screen.getByLabelText(/N° de parte/)).toHaveValue("MH-9")
  })

  it("sin catálogo (permiso o catálogo vacío) sigue siendo un campo de descripción", async () => {
    searchParts.mockResolvedValue({ ok: true, parts: [], total: 0 })
    const onUpdate = vi.fn()
    renderRepuesto({ productNameFree: "retén" }, { spareParts: [], onUpdate })
    fireEvent.focus(descripcion())
    await waitFor(() => expect(searchParts).toHaveBeenCalled())
    expect(screen.queryByRole("listbox")).toBeNull()
    fireEvent.change(descripcion(), { target: { value: "Retén de rueda" } })
    expect(onUpdate).toHaveBeenCalledWith({ productNameFree: "Retén de rueda", productId: null })
  })

  it("en consulta resume SKU, N° de parte y marca del repuesto", () => {
    renderRepuesto({ productId: "rpt-1", productName: "Filtro de aceite" }, { readOnly: true })

    expect(screen.getByText("Filtro de aceite")).toBeInTheDocument()
    const detalles = screen.getByLabelText("Detalles del ítem")
    expect(within(detalles).getByText("SKU:").nextElementSibling).toHaveTextContent("RPT-001")
    expect(within(detalles).getByText("N° de parte:").nextElementSibling).toHaveTextContent("1R-0750")
    expect(within(detalles).getByText("Marca del repuesto:").nextElementSibling).toHaveTextContent("Caterpillar")
    expect(screen.queryByRole("combobox")).toBeNull()
  })

  it("en consulta un repuesto inactivo se rotula y uno sin catálogo muestra su N° de parte libre", () => {
    renderRepuesto({ productId: "rpt-4", productName: "Filtro descontinuado" }, { readOnly: true })
    expect(screen.getByText("Inactivo")).toBeInTheDocument()

    cleanup()
    renderRepuesto({ productNameFree: "Manguera", partNumber: "MH-9" }, { readOnly: true })
    expect(screen.getByText("N° de parte:").nextElementSibling).toHaveTextContent("MH-9")
    expect(screen.queryByText("SKU:")).toBeNull()
  })

  it("servicios no cambia: la descripción sigue siendo un campo de texto sin catálogo", () => {
    renderQuotation("servicios")
    const campo = screen.getByLabelText(/Descripción/)
    expect(campo.tagName).toBe("INPUT")
    expect(campo).not.toHaveAttribute("role", "combobox")
  })

  it("EPP no cambia: ofrece «Usar “…”» sólo cuando nada del catálogo coincide", () => {
    render(
      <ItemEditor
        item={blankItem("k-1")}
        idx={0}
        products={[CASCO]}
        suppliers={[]}
        readOnly={false}
        requestType="epp"
        maxFileSizeMb={10}
        onUpdate={vi.fn()}
        onSelectProduct={vi.fn()}
        onSelectFreeProduct={vi.fn()}
        onClearProduct={vi.fn()}
        onUpdateAttr={vi.fn()}
        onUpdateWorker={vi.fn()}
        onRemove={vi.fn()}
        canRemove={false}
      />,
    )
    const buscador = screen.getByRole("combobox", { name: "Buscar producto en catálogo o ingresar ítem libre" })
    fireEvent.change(buscador, { target: { value: "cas" } })
    expect(screen.getAllByRole("option")).toHaveLength(1)
    expect(screen.queryByText(/Usar “/)).toBeNull()

    fireEvent.change(buscador, { target: { value: "zzz" } })
    expect(screen.getByRole("option", { name: /Usar “zzz”/ })).toBeInTheDocument()
  })
})

describe("ItemEditor — stock a la vista al elegir el producto (SRE-4, M23)", () => {
  function renderWithStock(stockAvailable: number | null, overrides: Partial<ItemRow> = {}, requestType = "epp") {
    return render(
      <ItemEditor
        item={itemFor(CASCO, { quantity: "2", ...overrides })}
        idx={0}
        products={[CASCO]}
        suppliers={[]}
        workers={WORKERS}
        worksiteId="ws-1"
        stockAvailable={stockAvailable}
        stockWorksiteName="Faena Norte"
        readOnly={false}
        requestType={requestType}
        maxFileSizeMb={10}
        onUpdate={vi.fn()}
        onSelectProduct={vi.fn()}
        onSelectFreeProduct={vi.fn()}
        onClearProduct={vi.fn()}
        onUpdateAttr={vi.fn()}
        onUpdateWorker={vi.fn()}
        onRemove={vi.fn()}
        canRemove={false}
      />,
    )
  }

  it("dice cuánto hay en la bodega de la faena y que alcanza para lo que se pide", () => {
    renderWithStock(10)

    const note = screen.getByTestId("stock-glance-k-1")
    expect(note).toHaveTextContent("Hay 10 unidades en la bodega de Faena Norte")
    expect(note).toHaveTextContent("alcanza para lo que pides")
  })

  it("dice cuando lo que hay cubre sólo una parte", () => {
    renderWithStock(1)
    expect(screen.getByTestId("stock-glance-k-1")).toHaveTextContent("cubre una parte de lo que pides")
  })

  it("sin una cantidad escrita no compara: sólo dice cuánto hay", () => {
    renderWithStock(10, { quantity: "" })
    const note = screen.getByTestId("stock-glance-k-1")
    expect(note).toHaveTextContent("Hay 10 unidades en la bodega de Faena Norte")
    expect(note).not.toHaveTextContent("alcanza")
    expect(note).not.toHaveTextContent("cubre")
  })

  it("sin stock, o mientras no se sabe, no agrega ruido", () => {
    renderWithStock(0)
    expect(screen.queryByTestId("stock-glance-k-1")).toBeNull()
    cleanup()
    renderWithStock(null)
    expect(screen.queryByTestId("stock-glance-k-1")).toBeNull()
  })

  it("no aparece en consulta, y los tipos con cotización (repuestos y servicios) no lo usan", () => {
    cleanup()
    render(
      <ItemEditor
        item={itemFor(CASCO)} idx={0} products={[CASCO]} suppliers={[]} workers={WORKERS} worksiteId="ws-1"
        stockAvailable={10} stockWorksiteName="Faena Norte" readOnly requestType="epp" maxFileSizeMb={10}
        onUpdate={vi.fn()} onSelectProduct={vi.fn()} onSelectFreeProduct={vi.fn()} onClearProduct={vi.fn()}
        onUpdateAttr={vi.fn()} onUpdateWorker={vi.fn()} onRemove={vi.fn()} canRemove={false}
      />,
    )
    expect(screen.queryByTestId("stock-glance-k-1")).toBeNull()
    cleanup()
    renderWithStock(10, {}, "servicios")
    expect(screen.queryByTestId("stock-glance-k-1")).toBeNull()
  })
})
