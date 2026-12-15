// @vitest-environment jsdom
/**
 * Estado del formulario de solicitudes: el vínculo del ítem con el equipo de flota
 * y la OT, y el despacho por defecto de los tipos con cotización.
 */
import { describe, it, expect, vi, afterEach } from "vitest"
import { act, cleanup, renderHook } from "@testing-library/react"
import { startTransition } from "react"
import { INITIAL_STATE } from "@/lib/form-state"
import type { SparePartOption, VehicleOption, WorksiteOption } from "./request-form.types"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  // Como el de Next: sólo relanza sus errores de control (`redirect()`); uno de red no lo es.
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

import { useRequestForm } from "./use-request-form"
import { toast } from "@/lib/toast"
import { suggestedRequiredDate } from "./request-form.helpers"

afterEach(() => cleanup())

const WORKSITES: WorksiteOption[] = [{ id: "ws-1", name: "Biodiversa" }, { id: "ws-2", name: "Cholguán" }]

const VEHICLES: VehicleOption[] = [
  {
    id: "v-1", code: "KA-135", plate: "RBYD-98", label: "KA-135 · RBYD-98", hint: "Camión · Biodiversa",
    worksiteId: "ws-1", brand: "Scania", model: "R450", operationalStatus: "operativo",
    openWorkOrders: [{ id: "ot-1", folio: "OT-BIO-0007", status: "en_ejecucion" }],
  },
  {
    id: "v-2", code: "MQ-01", plate: "MQ-01", label: "MQ-01", hint: "Excavadora · Biodiversa",
    worksiteId: "ws-1", brand: null, model: null, operationalStatus: "mantencion",
    openWorkOrders: [{ id: "ot-2", folio: "OT-BIO-0011", status: "asignada" }],
  },
]

const PERMISSIONS = ["repuestos:create", "servicios:create", "requests:create"]

function setup(overrides: Partial<Parameters<typeof useRequestForm>[0]> = {}) {
  return renderHook(() => useRequestForm({
    worksites: WORKSITES, products: [], suppliers: [], maxFileSizeMb: 10,
    userPermissions: PERMISSIONS, initialRequestType: "repuestos", vehicles: VEHICLES,
    ...overrides,
  }))
}

/** El ítem tal como viajará al servidor. */
function serializedItem(form: ReturnType<typeof setup>["result"]) {
  const itemsJson = form.current.buildDraftFormData().get("itemsJson") as string
  return (JSON.parse(itemsJson) as Record<string, unknown>[])[0]!
}

describe("useRequestForm — equipo de flota y OT del ítem", () => {
  it("elegir un equipo fija su etiqueta y suelta la OT que tuviera", () => {
    const { result } = setup()
    const key = result.current.items[0]!._key
    act(() => result.current.selectVehicle(key, "v-1"))
    act(() => result.current.selectWorkOrder(key, "ot-1"))
    expect(result.current.items[0]).toMatchObject({
      vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007",
    })

    // Otro equipo: la OT era del anterior.
    act(() => result.current.selectVehicle(key, "v-2"))
    expect(result.current.items[0]).toMatchObject({ vehicleId: "v-2", vehicleLabel: "MQ-01", workOrderId: "", workOrderFolio: "" })

    // «Otro equipo (no está en flota)» limpia el vínculo.
    act(() => result.current.selectVehicle(key, ""))
    expect(result.current.items[0]).toMatchObject({ vehicleId: "", vehicleLabel: "", workOrderId: "", workOrderFolio: "" })
  })

  it("ignora un equipo que no está en el catálogo y una OT que no es de ese equipo", () => {
    const { result } = setup()
    const key = result.current.items[0]!._key
    act(() => result.current.selectVehicle(key, "v-inexistente"))
    expect(result.current.items[0]!.vehicleId).toBe("")

    act(() => result.current.selectVehicle(key, "v-1"))
    act(() => result.current.selectWorkOrder(key, "ot-2"))
    expect(result.current.items[0]).toMatchObject({ vehicleId: "v-1", workOrderId: "", workOrderFolio: "" })
  })

  it("cambiar la faena limpia vehículo y OT del ítem", () => {
    const { result } = setup({ initialWorksiteId: "ws-1" })
    const key = result.current.items[0]!._key
    act(() => result.current.selectVehicle(key, "v-1"))
    act(() => result.current.selectWorkOrder(key, "ot-1"))
    expect(result.current.items[0]).toMatchObject({ vehicleId: "v-1", workOrderId: "ot-1" })

    act(() => result.current.setWorksiteId("ws-2"))
    expect(result.current.worksiteId).toBe("ws-2")
    expect(result.current.items[0]).toMatchObject({ vehicleId: "", vehicleLabel: "", workOrderId: "", workOrderFolio: "" })
    // Y lo que viaja al servidor tampoco los lleva.
    expect(serializedItem(result)).toMatchObject({ vehicleId: null, workOrderId: null })
  })

  it("elegir la misma faena no toca el vínculo", () => {
    const { result } = setup({ initialWorksiteId: "ws-1" })
    const key = result.current.items[0]!._key
    act(() => result.current.selectVehicle(key, "v-1"))
    act(() => result.current.setWorksiteId("ws-1"))
    expect(result.current.items[0]!.vehicleId).toBe("v-1")
  })

  it("con equipo de flota manda vehículo, OT y precio, y no los campos libres", () => {
    const { result } = setup({ initialWorksiteId: "ws-1" })
    const key = result.current.items[0]!._key
    act(() => result.current.updateItem(key, {
      productNameFree: "Manguera hidráulica", equipmentName: "Camión viejo", patent: "ZZZZ-99",
      brand: "Otra", model: "X1", partNumber: "OEM-77", estimatedUnitPrice: "35000",
    }))

    // Sin equipo de flota: los campos libres viajan como siempre y el vínculo va vacío.
    expect(serializedItem(result)).toMatchObject({
      vehicleId: null, workOrderId: null, estimatedUnitPrice: 35_000,
      equipmentName: "Camión viejo", patent: "ZZZZ-99", brand: "Otra", model: "X1", partNumber: "OEM-77",
    })

    act(() => result.current.selectVehicle(key, "v-1"))
    act(() => result.current.selectWorkOrder(key, "ot-1"))
    expect(serializedItem(result)).toMatchObject({
      vehicleId: "v-1", workOrderId: "ot-1", estimatedUnitPrice: 35_000,
      equipmentName: null, patent: null, brand: null, model: null, partNumber: "OEM-77",
    })

    // Volver a «otro equipo» recupera lo que se había escrito.
    act(() => result.current.selectVehicle(key, ""))
    expect(serializedItem(result)).toMatchObject({ vehicleId: null, equipmentName: "Camión viejo", patent: "ZZZZ-99" })
  })

  it("un precio estimado en blanco viaja como «sin precio», no como cero", () => {
    const { result } = setup()
    expect(serializedItem(result).estimatedUnitPrice).toBeNull()
  })

  it("abre con el equipo, la OT y la urgencia que trae el enlace", () => {
    const { result } = setup({
      initialWorksiteId: "ws-1", initialUrgency: "high",
      prefillItems: [{
        productId: null, productNameFree: "", quantity: 1, unitOfMeasure: "unidad", urgency: "high", notes: "",
        vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007",
      }],
    })
    expect(result.current.urgency).toBe("high")
    expect(result.current.items[0]).toMatchObject({
      vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007",
    })
  })

  it("al editar un borrador hidrata equipo, OT y precio estimado", () => {
    const { result } = setup({
      editRequest: {
        id: "req-1", code: "REP-1", worksiteId: "ws-1", requestType: "repuestos", urgency: "normal",
        deliveryMode: "directo_faena", requiredDate: "2099-12-01", status: "draft", notes: null,
        items: [{
          id: "it-1", productId: null, productNameFree: "Filtro", quantity: 2, unitOfMeasure: "unidad", urgency: "normal",
          suggestedSupplierId: null, supplierHint: null, notes: null, status: "draft", workerId: null, workerName: null,
          equipmentCode: null, equipmentLabel: null, attributes: [],
          vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007",
          estimatedUnitPrice: 12_500.5,
        }],
      },
    })
    expect(result.current.items[0]).toMatchObject({
      vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007",
      estimatedUnitPrice: "12500.5",
    })
  })
})

describe("useRequestForm — líneas de una nota de pedido (?np=)", () => {
  const NOTE_ITEM = {
    productId: null, productNameFree: "Manguera hidráulica 1/2", quantity: 2, unitOfMeasure: "unidad", urgency: "critical",
    notes: "N° de parte: MH-12", vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007",
    partsNoteItemId: "npi-1",
  }

  it("abre con la línea de la nota y la manda oculta al guardar", () => {
    const { result } = setup({ initialWorksiteId: "ws-1", initialUrgency: "critical", prefillItems: [NOTE_ITEM] })
    expect(result.current.items[0]).toMatchObject({ partsNoteItemId: "npi-1", workOrderId: "ot-1", vehicleId: "v-1" })
    expect(serializedItem(result)).toMatchObject({ vehicleId: "v-1", workOrderId: "ot-1", partsNoteItemId: "npi-1" })
  })

  it("una línea de una nota SIN OT manda su vínculo, con equipo de cargo o sin él (sin OT ni equipo el ítem sigue atado a la nota)", () => {
    const withCharge = { ...NOTE_ITEM, workOrderId: "", workOrderFolio: "", partsNoteItemId: "npi-2" }
    const free = { ...withCharge, productNameFree: "Correa sin catalogar", vehicleId: "", vehicleLabel: "", partsNoteItemId: "npi-3" }
    const { result } = setup({ initialWorksiteId: "ws-1", prefillItems: [withCharge, free] })
    const serialized = JSON.parse(result.current.buildDraftFormData().get("itemsJson") as string) as Array<Record<string, unknown>>
    expect(serialized[0]).toMatchObject({ vehicleId: "v-1", workOrderId: null, partsNoteItemId: "npi-2" })
    expect(serialized[1]).toMatchObject({ vehicleId: null, workOrderId: null, partsNoteItemId: "npi-3" })
  })

  it("un ítem sin línea de nota manda null", () => {
    const { result } = setup()
    expect(serializedItem(result).partsNoteItemId).toBeNull()
  })

  it("cambiar de equipo o de OT suelta la línea de la nota: es de esa OT", () => {
    const { result } = setup({ initialWorksiteId: "ws-1", prefillItems: [NOTE_ITEM] })
    const key = result.current.items[0]!._key

    // Elegir la misma OT no la suelta.
    act(() => result.current.selectWorkOrder(key, "ot-1"))
    expect(result.current.items[0]).toMatchObject({ workOrderId: "ot-1", partsNoteItemId: "npi-1" })

    act(() => result.current.selectVehicle(key, "v-2"))
    expect(result.current.items[0]).toMatchObject({ vehicleId: "v-2", workOrderId: "", partsNoteItemId: "" })
    expect(serializedItem(result).partsNoteItemId).toBeNull()
  })

  it("cambiar la faena suelta el vínculo con la nota junto con el equipo y la OT", () => {
    const { result } = setup({ initialWorksiteId: "ws-1", prefillItems: [NOTE_ITEM] })
    act(() => result.current.setWorksiteId("ws-2"))
    expect(result.current.items[0]).toMatchObject({ vehicleId: "", workOrderId: "", partsNoteItemId: "" })
  })

  it("al editar un borrador hidrata la línea de la nota para no perderla al guardar de nuevo", () => {
    const { result } = setup({
      editRequest: {
        id: "req-1", code: "REP-1", worksiteId: "ws-1", requestType: "repuestos", urgency: "critical",
        deliveryMode: "directo_faena", requiredDate: "2099-12-01", status: "draft", notes: null,
        items: [{
          id: "it-1", productId: null, productNameFree: "Manguera hidráulica 1/2", quantity: 2, unitOfMeasure: "unidad", urgency: "critical",
          suggestedSupplierId: null, supplierHint: null, notes: null, status: "draft", workerId: null, workerName: null,
          equipmentCode: null, equipmentLabel: null, attributes: [],
          vehicleId: "v-1", vehicleLabel: "KA-135 · RBYD-98", workOrderId: "ot-1", workOrderFolio: "OT-BIO-0007",
          partsNoteItemId: "npi-1",
        }],
      },
    })
    expect(result.current.items[0]).toMatchObject({ partsNoteItemId: "npi-1" })
    expect(serializedItem(result)).toMatchObject({ id: "it-1", workOrderId: "ot-1", partsNoteItemId: "npi-1" })
  })
})

describe("useRequestForm — despacho por defecto", () => {
  it("repuestos nace con despacho directo a faena", () => {
    expect(setup({ initialRequestType: "repuestos" }).result.current.deliveryMode).toBe("directo_faena")
    expect(setup({ initialRequestType: "servicios" }).result.current.deliveryMode).toBe("directo_faena")
  })

  it("EPP y otros siguen vía oficina", () => {
    expect(setup({ initialRequestType: "epp" }).result.current.deliveryMode).toBe("via_oficina")
  })

  it("al cambiar el tipo, el despacho sigue al tipo mientras nadie lo haya elegido", () => {
    const { result } = setup({ initialRequestType: "epp" })
    expect(result.current.deliveryMode).toBe("via_oficina")
    act(() => result.current.setRequestType("repuestos"))
    expect(result.current.deliveryMode).toBe("directo_faena")
    act(() => result.current.setRequestType("epp"))
    expect(result.current.deliveryMode).toBe("via_oficina")
  })

  it("una elección explícita del despacho no se pisa al cambiar el tipo", () => {
    const { result } = setup({ initialRequestType: "epp" })
    act(() => result.current.setDeliveryMode("via_oficina"))
    act(() => result.current.setRequestType("repuestos"))
    expect(result.current.deliveryMode).toBe("via_oficina")
  })

  it("un borrador editado conserva el despacho que ya tenía", () => {
    const { result } = setup({
      editRequest: {
        id: "req-1", code: "REP-1", worksiteId: "ws-1", requestType: "repuestos", urgency: "normal",
        deliveryMode: "via_oficina", requiredDate: "2099-12-01", status: "draft", notes: null, items: [],
      },
    })
    expect(result.current.deliveryMode).toBe("via_oficina")
  })
})

describe("useRequestForm — repuesto del catálogo", () => {
  const FILTRO: SparePartOption = {
    id: "rpt-1", sku: "RPT-001", name: "Filtro de aceite", partNumber: "1R-0750", partBrand: "Caterpillar",
    unitOfMeasure: "juego", lastPrice: 35_000.4, preferredSupplierId: "sup-1", purchasedForVehicleIds: ["v-1"],
  }
  const PASTILLA: SparePartOption = {
    id: "rpt-2", sku: "RPT-002", name: "Pastilla de freno", partNumber: "PF-200", partBrand: null,
    unitOfMeasure: "unidad", lastPrice: 18_900, preferredSupplierId: null, purchasedForVehicleIds: [],
  }
  const SIN_PRECIO: SparePartOption = {
    id: "rpt-3", sku: "RPT-003", name: "O-ring", partNumber: null, partBrand: null,
    unitOfMeasure: "unidad", lastPrice: null, preferredSupplierId: null, purchasedForVehicleIds: [],
  }
  const SPARE_PARTS = [FILTRO, PASTILLA, SIN_PRECIO]

  function setupCatalog(overrides: Partial<Parameters<typeof useRequestForm>[0]> = {}) {
    return setup({ initialWorksiteId: "ws-1", spareParts: SPARE_PARTS, ...overrides })
  }

  it("elegir un repuesto fija producto, unidad y proveedor, y precarga el último precio en pesos enteros", () => {
    const { result } = setupCatalog()
    const key = result.current.items[0]!._key
    act(() => result.current.updateItem(key, { productNameFree: "filtro", partNumber: "OEM-77" }))

    act(() => result.current.selectProduct(key, "rpt-1"))
    expect(result.current.items[0]).toMatchObject({
      productId: "rpt-1", productName: "Filtro de aceite", productNameFree: "", unitOfMeasure: "juego",
      estimatedUnitPrice: "35000", suggestedSupplierId: "sup-1", isEpp: false,
      // El N° de parte lo dice el repuesto: lo escrito antes no viaja.
      partNumber: "",
    })
    // Lo que viaja al servidor: el producto, sin nombre libre ni N° de parte.
    expect(serializedItem(result)).toMatchObject({
      productId: "rpt-1", productNameFree: null, partNumber: null, estimatedUnitPrice: 35_000,
    })
  })

  it("no pisa un precio que la persona ya escribió", () => {
    const { result } = setupCatalog()
    const key = result.current.items[0]!._key
    act(() => result.current.updateItem(key, { estimatedUnitPrice: "12000" }))
    act(() => result.current.selectProduct(key, "rpt-1"))
    expect(result.current.items[0]!.estimatedUnitPrice).toBe("12000")
  })

  it("un repuesto sin precio conocido deja el estimado como estaba", () => {
    const { result } = setupCatalog()
    const key = result.current.items[0]!._key
    act(() => result.current.selectProduct(key, "rpt-3"))
    expect(result.current.items[0]).toMatchObject({ productId: "rpt-3", estimatedUnitPrice: "", suggestedSupplierId: "" })
    expect(serializedItem(result).estimatedUnitPrice).toBeNull()
  })

  it("no pisa el proveedor que la persona eligió antes", () => {
    const { result } = setupCatalog()
    const key = result.current.items[0]!._key
    act(() => result.current.updateItem(key, { suggestedSupplierId: "sup-9" }))
    act(() => result.current.selectProduct(key, "rpt-1"))
    expect(result.current.items[0]!.suggestedSupplierId).toBe("sup-9")

    // Ni el que escribió a mano.
    const second = setupCatalog()
    const secondKey = second.result.current.items[0]!._key
    act(() => second.result.current.updateItem(secondKey, { supplierHint: "treck" }))
    act(() => second.result.current.selectProduct(secondKey, "rpt-1"))
    expect(second.result.current.items[0]).toMatchObject({ supplierHint: "treck", suggestedSupplierId: "" })
  })

  it("cambiar de repuesto reemplaza el precio que había precargado el anterior, no uno escrito a mano", () => {
    const { result } = setupCatalog()
    const key = result.current.items[0]!._key
    act(() => result.current.selectProduct(key, "rpt-1"))
    expect(result.current.items[0]!.estimatedUnitPrice).toBe("35000")
    act(() => result.current.selectProduct(key, "rpt-2"))
    expect(result.current.items[0]!.estimatedUnitPrice).toBe("18900")
    // Al pasar a uno sin precio, el del anterior no se queda como si fuera suyo.
    act(() => result.current.selectProduct(key, "rpt-3"))
    expect(result.current.items[0]!.estimatedUnitPrice).toBe("")

    act(() => result.current.selectProduct(key, "rpt-1"))
    act(() => result.current.updateItem(key, { estimatedUnitPrice: "41000" }))
    act(() => result.current.selectProduct(key, "rpt-2"))
    expect(result.current.items[0]!.estimatedUnitPrice).toBe("41000")
  })

  it("«Cambiar» suelta el precio y el proveedor precargados, y conserva los escritos", () => {
    const { result } = setupCatalog()
    const key = result.current.items[0]!._key
    act(() => result.current.selectProduct(key, "rpt-1"))
    act(() => result.current.clearProduct(key))
    expect(result.current.items[0]).toMatchObject({
      productId: null, productName: "", productNameFree: "", estimatedUnitPrice: "", suggestedSupplierId: "",
    })

    act(() => result.current.selectProduct(key, "rpt-1"))
    act(() => result.current.updateItem(key, { estimatedUnitPrice: "41000", suggestedSupplierId: "sup-9" }))
    act(() => result.current.clearProduct(key))
    expect(result.current.items[0]).toMatchObject({ productId: null, estimatedUnitPrice: "41000", suggestedSupplierId: "sup-9" })
  })

  it("el texto libre sigue viajando como descripción, sin producto", () => {
    const { result } = setupCatalog()
    const key = result.current.items[0]!._key
    act(() => result.current.selectProduct(key, "rpt-1"))
    act(() => result.current.clearProduct(key))
    act(() => result.current.updateItem(key, { productNameFree: "Manguera hidráulica", productId: null, partNumber: "MH-9" }))
    expect(serializedItem(result)).toMatchObject({ productId: null, productNameFree: "Manguera hidráulica", partNumber: "MH-9" })
    expect(result.current.missingItems.some((issue) => issue.includes("selecciona o describe"))).toBe(false)
  })

  it("el umbral de cotizaciones usa el precio precargado", () => {
    const { result } = setupCatalog({ quotationThresholdClp: 100_000 })
    const key = result.current.items[0]!._key
    act(() => result.current.updateItem(key, { quantity: "4" }))
    // 4 × $35.000 = $140.000 supera el umbral: sin cotizaciones no se puede enviar.
    act(() => result.current.selectProduct(key, "rpt-1"))
    expect(result.current.missingItems.some((issue) => /cotizaci/i.test(issue))).toBe(true)

    act(() => result.current.updateItem(key, { quantity: "2" }))
    expect(result.current.missingItems.some((issue) => /cotizaci/i.test(issue))).toBe(false)
  })

  it("al editar un borrador hidrata el nombre del repuesto desde el catálogo", () => {
    const { result } = setupCatalog({
      editRequest: {
        id: "req-1", code: "REP-1", worksiteId: "ws-1", requestType: "repuestos", urgency: "normal",
        deliveryMode: "directo_faena", requiredDate: "2099-12-01", status: "draft", notes: null,
        items: [{
          id: "it-1", productId: "rpt-1", productNameFree: null, quantity: 2, unitOfMeasure: "juego", urgency: "normal",
          suggestedSupplierId: null, supplierHint: null, notes: null, status: "draft", workerId: null, workerName: null,
          equipmentCode: null, equipmentLabel: null, attributes: [], estimatedUnitPrice: 33_000,
        }],
      },
    })
    expect(result.current.items[0]).toMatchObject({
      productId: "rpt-1", productName: "Filtro de aceite", productNameFree: "", estimatedUnitPrice: "33000",
    })
  })

  it("un id que no es del catálogo de repuestos se busca en el catálogo general, como siempre", () => {
    const casco = {
      id: "prod-casco", sku: "EPP-1", name: "Casco", isEpp: true, isService: false, requiresWorker: false, equipmentKind: null,
      unitOfMeasure: "unidad", categoryName: "cat", referencePrice: null, familyId: null, preferredSupplierId: null, attributes: [],
    }
    const { result } = setupCatalog({ products: [casco], initialRequestType: "epp" })
    const key = result.current.items[0]!._key
    act(() => result.current.selectProduct(key, "prod-casco"))
    expect(result.current.items[0]).toMatchObject({ productId: "prod-casco", productName: "Casco", isEpp: true })
  })
})

// M12: guardar el borrador no es idempotente al crearlo (sin `id`, cada envío
// abre una solicitud nueva). Si la red cae con el envío en vuelo, el aviso no
// puede invitar a reintentar a secas: el borrador pudo quedar guardado.
describe("useRequestForm — borrador enviado sin respuesta", () => {
  const MAY_HAVE_SAVED = /El borrador pudo haberse guardado: revisa tus solicitudes antes de volver a guardarlo/

  async function saveDraftFailing(form: ReturnType<typeof setup>["result"], error: unknown) {
    const { saveDraft } = await import("./actions")
    vi.mocked(saveDraft).mockImplementationOnce(async () => { throw error })
    await act(async () => {
      startTransition(() => form.current.draftAction(form.current.buildDraftFormData()))
    })
  }

  afterEach(() => { vi.mocked(toast.error).mockClear() })

  it("un borrador nuevo que cae por red avisa que revise antes de volver a guardar", async () => {
    const { result } = setup()
    await saveDraftFailing(result, new TypeError("Failed to fetch"))
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(MAY_HAVE_SAVED))
  })

  it("un borrador ya guardado y sin cotizaciones se sobrescribe: no avisa duplicado", async () => {
    const { result } = setup({
      editRequest: {
        id: "req-1", code: "REP-1", worksiteId: "ws-1", requestType: "repuestos", urgency: "normal",
        deliveryMode: "directo_faena", requiredDate: "2099-12-01", status: "draft", notes: null,
        items: [{
          id: "it-1", productId: null, productNameFree: "Filtro", quantity: 2, unitOfMeasure: "unidad", urgency: "normal",
          suggestedSupplierId: null, supplierHint: null, notes: null, status: "draft", workerId: null, workerName: null,
          equipmentCode: null, equipmentLabel: null, attributes: [],
        }],
      },
    })
    await saveDraftFailing(result, new TypeError("Failed to fetch"))
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalledWith(expect.stringMatching(MAY_HAVE_SAVED))
  })
})

describe("useRequestForm — cancelar la solicitud (A7)", () => {
  const SUBMITTED = {
    id: "req-1", code: "REP-2026-0001", worksiteId: "ws-1", requestType: "repuestos", urgency: "normal",
    deliveryMode: "directo_faena", requiredDate: "2099-12-01", status: "submitted", notes: null, canCancel: true,
    items: [{
      id: "it-1", productId: null, productNameFree: "Filtro", quantity: 2, unitOfMeasure: "unidad", urgency: "normal",
      suggestedSupplierId: null, supplierHint: null, notes: null, status: "requested", workerId: null, workerName: null,
      equipmentCode: null, equipmentLabel: null, attributes: [],
    }],
  } satisfies NonNullable<Parameters<typeof useRequestForm>[0]["editRequest"]>

  afterEach(() => { vi.mocked(toast.success).mockClear(); vi.mocked(toast.error).mockClear() })

  async function cancel(form: ReturnType<typeof setup>["result"]) {
    const data = new FormData()
    data.set("requestId", "req-1")
    data.set("reason", "La necesidad fue anulada por la faena")
    // El redirect de Next llega como rechazo de la acción: en la prueba no hay error boundary que lo reciba.
    try {
      await act(async () => { startTransition(() => form.current.cancelAction(data)) })
    } catch { /* sin boundary en la prueba */ }
  }

  it("cancelar sale con un redirect al listado: la persona recibe la confirmación antes de aterrizar ahí", async () => {
    const { cancelRequest } = await import("./actions")
    vi.mocked(cancelRequest).mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/solicitudes;307;" }))
    const { result } = setup({ editRequest: SUBMITTED })
    await cancel(result)
    expect(toast.success).toHaveBeenCalledWith("Solicitud REP-2026-0001 cancelada")
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("si el servidor la rechaza no hay confirmación: se queda el error", async () => {
    const { cancelRequest } = await import("./actions")
    vi.mocked(cancelRequest).mockResolvedValueOnce({ ok: false, message: "Solo puedes cancelar tus propias solicitudes" })
    const { result } = setup({ editRequest: SUBMITTED })
    await cancel(result)
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith("Solo puedes cancelar tus propias solicitudes")
  })
})

describe("useRequestForm — fecha sugerida", () => {
  it("la solicitud nueva parte con la fecha sugerida por la urgencia", () => {
    const { result } = setup({ initialRequestType: "epp" })
    expect(result.current.requiredDate).toBe(suggestedRequiredDate("normal"))
    expect(result.current.requiredDateSuggested).toBe(true)
    expect(setup({ initialRequestType: "epp", initialUrgency: "critical" }).result.current.requiredDate)
      .toBe(suggestedRequiredDate("critical"))
  })

  it("sigue a la urgencia mientras nadie haya elegido la fecha", () => {
    const { result } = setup({ initialRequestType: "epp" })
    act(() => result.current.setUrgency("critical"))
    expect(result.current.requiredDate).toBe(suggestedRequiredDate("critical"))
    expect(result.current.requiredDateSuggested).toBe(true)
  })

  it("una fecha elegida no se pisa al cambiar la urgencia", () => {
    const { result } = setup({ initialRequestType: "epp" })
    act(() => result.current.setRequiredDate("2099-01-05"))
    act(() => result.current.setUrgency("critical"))
    expect(result.current.requiredDate).toBe("2099-01-05")
    expect(result.current.requiredDateSuggested).toBe(false)
  })

  it("un borrador editado conserva su fecha aunque cambie la urgencia", () => {
    const { result } = setup({
      editRequest: {
        id: "req-1", code: "REP-1", worksiteId: "ws-1", requestType: "repuestos", urgency: "normal",
        deliveryMode: "directo_faena", requiredDate: "2099-12-01", status: "draft", notes: null, items: [],
      },
    })
    act(() => result.current.setUrgency("critical"))
    expect(result.current.requiredDate).toBe("2099-12-01")
    expect(result.current.requiredDateSuggested).toBe(false)
  })

  it("un borrador editado sin fecha la deja vacía: la sugerencia es sólo para solicitudes nuevas", () => {
    const { result } = setup({
      editRequest: {
        id: "req-1", code: "EPP-1", worksiteId: "ws-1", requestType: "epp", urgency: "normal",
        deliveryMode: "via_oficina", requiredDate: null, status: "draft", notes: null, items: [],
      },
    })
    expect(result.current.requiredDate).toBe("")
    expect(result.current.requiredDateSuggested).toBe(false)
    expect(result.current.buildDraftFormData().get("requiredDate")).toBe("")
    act(() => result.current.setUrgency("critical"))
    expect(result.current.requiredDate).toBe("")
  })

  it("precargar la fecha no marca cambios sin guardar", () => {
    expect(setup({ initialRequestType: "epp" }).result.current.dirty).toBe(false)
  })
})

describe("useRequestForm — despacho de EPP", () => {
  it("un borrador EPP con despacho directo a faena no se reescribe al editarlo", () => {
    const { result } = setup({
      initialRequestType: "epp",
      editRequest: {
        id: "req-2", code: "EPP-2", worksiteId: "ws-1", requestType: "epp", urgency: "normal",
        deliveryMode: "directo_faena", requiredDate: "2099-12-01", status: "draft", notes: null, items: [],
      },
    })
    expect(result.current.deliveryMode).toBe("directo_faena")
    expect(result.current.buildDraftFormData().get("deliveryMode")).toBe("directo_faena")
  })

  it("al pasar a EPP el despacho vuelve a vía oficina aunque se hubiera elegido otro (el campo se oculta)", () => {
    const { result } = setup({ initialRequestType: "repuestos" })
    act(() => result.current.setDeliveryMode("directo_faena"))
    act(() => result.current.setRequestType("epp"))
    expect(result.current.deliveryMode).toBe("via_oficina")
    // Y al volver a repuestos, parte otra vez de su valor por defecto.
    act(() => result.current.setRequestType("repuestos"))
    expect(result.current.deliveryMode).toBe("directo_faena")
  })
})

describe("useRequestForm — todos los problemas juntos", () => {
  it("antes de intentar enviar no hay errores a la vista", () => {
    const { result } = setup({ initialRequestType: "epp", worksites: [] })
    act(() => result.current.setRequiredDate(""))
    expect(result.current.visibleIssues).toEqual([])
    expect(result.current.worksiteError).toBeUndefined()
    expect(result.current.requiredDateError).toBeUndefined()
  })

  it("al intentar enviar lista todo lo que falta y marca cada campo, no sólo el primero", () => {
    const { result } = setup({ initialRequestType: "epp", worksites: [] })
    act(() => result.current.setRequiredDate(""))
    act(() => result.current.revealIssues())
    expect(result.current.visibleIssues).toEqual([
      "Selecciona una faena.",
      "Indica la fecha requerida.",
      "Ítem 1: selecciona o describe un producto.",
    ])
    expect(result.current.worksiteError).toBe("Selecciona una faena.")
    expect(result.current.requiredDateError).toBe("Indica la fecha requerida.")

    // Cada problema se va al corregirlo.
    act(() => result.current.setRequiredDate("2099-12-01"))
    expect(result.current.requiredDateError).toBeUndefined()
    expect(result.current.visibleIssues).toHaveLength(2)
  })

  it("lleva el foco al primer campo con error", () => {
    const worksiteField = document.createElement("button")
    worksiteField.id = "worksiteId"
    document.body.append(worksiteField)
    const { result } = setup({ initialRequestType: "epp", worksites: [] })
    act(() => result.current.revealIssues())
    expect(document.activeElement).toBe(worksiteField)
    worksiteField.remove()
  })
})

describe("useRequestForm — stock a la vista (SRE-4)", () => {
  const EPP_ITEM_REQUEST = {
    id: "req-epp", code: "SOL-EPP", worksiteId: "ws-1", requestType: "epp" as const, urgency: "normal",
    deliveryMode: "via_oficina", requiredDate: "2099-12-01", status: "draft" as const, notes: null,
    items: [{
      id: "it-epp", productId: "prod-casco", productNameFree: null, quantity: 2, unitOfMeasure: "unidad", urgency: "normal",
      suggestedSupplierId: null, supplierHint: null, notes: null, status: "draft", workerId: null, workerName: null,
      equipmentCode: null, equipmentLabel: null, attributes: [],
    }],
  }

  it("consulta la bodega de la faena y devuelve la cifra para la fila del ítem", async () => {
    const { getStockGlanceAction } = await import("./actions")
    vi.mocked(getStockGlanceAction).mockReset()
    vi.mocked(getStockGlanceAction).mockResolvedValue({ ok: true, worksiteName: "Biodiversa", byProduct: { "prod-casco": 10 } })

    const { result } = setup({ initialRequestType: "epp", editRequest: EPP_ITEM_REQUEST })

    await vi.waitFor(() => expect(result.current.stockGlance).toEqual(expect.objectContaining({ worksiteName: "Biodiversa", byProduct: { "prod-casco": 10 } })))
    expect(getStockGlanceAction).toHaveBeenCalledWith({ worksiteId: "ws-1", productIds: ["prod-casco"] })
  })

  it("teclear en el ítem (cantidad, observación) no vuelve a consultar: sólo cambiar de faena o de producto", async () => {
    const { getStockGlanceAction } = await import("./actions")
    vi.mocked(getStockGlanceAction).mockReset()
    vi.mocked(getStockGlanceAction).mockResolvedValue({ ok: true, worksiteName: "Biodiversa", byProduct: { "prod-casco": 10 } })
    const { result } = setup({ initialRequestType: "epp", editRequest: EPP_ITEM_REQUEST })
    await vi.waitFor(() => expect(result.current.stockGlance).not.toBeNull())
    const key = result.current.items[0]!._key

    act(() => result.current.updateItem(key, { quantity: "3" }))
    act(() => result.current.updateItem(key, { quantity: "35" }))
    act(() => result.current.updateItem(key, { notes: "talla grande" }))

    expect(getStockGlanceAction).toHaveBeenCalledTimes(1)

    // Cambiar de faena sí vuelve a preguntar, y la cifra de la faena anterior se descarta mientras llega la nueva.
    act(() => result.current.setWorksiteId("ws-2"))
    expect(result.current.stockGlance).toBeNull()
    await vi.waitFor(() => expect(getStockGlanceAction).toHaveBeenCalledTimes(2))
    expect(getStockGlanceAction).toHaveBeenLastCalledWith({ worksiteId: "ws-2", productIds: ["prod-casco"] })
  })

  it("no consulta en repuestos y servicios (tipos con cotización), ni sin producto elegido", async () => {
    const { getStockGlanceAction } = await import("./actions")
    vi.mocked(getStockGlanceAction).mockReset()
    vi.mocked(getStockGlanceAction).mockResolvedValue({ ok: true, worksiteName: "Biodiversa", byProduct: {} })

    const quotation = setup({ initialRequestType: "repuestos" })
    const blankEpp = setup({ initialRequestType: "epp" })

    expect(quotation.result.current.stockGlance).toBeNull()
    expect(blankEpp.result.current.stockGlance).toBeNull()
    expect(getStockGlanceAction).not.toHaveBeenCalled()
  })
})
