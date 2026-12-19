// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PadronMaintenance } from "@/lib/mantencion/padron-identity"

/**
 * El formulario del padrón con un vehículo que está en Mantención (crítica 2026-11-15, paso 4b):
 * la identidad se edita sólo aquí, con las reglas de Mantención. Lo que el servidor exige lo
 * fija `padron-identidad-mantencion-pglite.test.ts`; aquí, que el formulario lo ofrezca.
 */

// El formulario navega con `useHighlightSaved` (router.replace) al guardar; aquí no hay App Router montado.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
const update = vi.hoisted(() => vi.fn())
vi.mock("../actions", () => ({ createFuelVehicleAction: vi.fn(), updateFuelVehicleAction: update }))
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import { VehicleForm, type VehicleForEdit } from "./vehicle-form"

const VEHICLE: VehicleForEdit = {
  id: "veh-1", plate: "RSTV-12", code: "KA-800", type: "camion", equipmentTypeId: "t-km", meterType: "odometer", performanceUnit: "km_per_liter",
  tankCapacityLiters: null, comparisonGroup: null, usualFuelSupplierId: null, compatibleProductIds: ["fuel-diesel"], operatingSchedule: null,
  brand: "VOLVO FH", model: "FH 460", year: 2020, serialNumber: null, worksiteId: "ws-1", responsibleUserId: null, operationalStatus: "operativo",
  soapExpiresAt: null, technicalReviewExpiresAt: null, circulationPermitExpiresAt: null, insurancePolicyNumber: null, insuranceExpiresAt: null, notes: null,
}

const MAINTENANCE: PadronMaintenance = { brandId: "b-volvo", noPlate: false, unit: "km", unitFixedBy: { kind: "registros" }, canChangeProfile: true }

function renderForm(maintenance: PadronMaintenance | null) {
  return render(
    <VehicleForm
      open
      onClose={vi.fn()}
      worksites={[{ id: "ws-1", name: "Arauco" }]}
      users={[]}
      equipmentTypes={[{ id: "t-km", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter", isActive: true }]}
      suppliers={[]}
      products={[{ id: "fuel-diesel", name: "Diésel", unit: "L", isActive: true }]}
      editVehicle={{ ...VEHICLE, maintenance }}
      maintenanceBrands={[{ id: "b-volvo", name: "Volvo", isActive: true }, { id: "b-old", name: "Marca vieja", isActive: false }]}
    />,
  )
}

const hidden = (name: string) => document.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`)

afterEach(cleanup)

describe("padrón: vehículo en Mantención", () => {
  it("la marca es de la lista y el código es obligatorio; dice que sigue las reglas de Mantención", () => {
    renderForm(MAINTENANCE)
    expect(screen.getByText(/Está en Mantención: estos datos siguen sus reglas/)).toBeDefined()
    expect(screen.getByRole("combobox", { name: /^Marca/ })).toBeDefined()
    expect(document.querySelector('input[name="brand"]')).toBeNull()
    expect((screen.getByLabelText(/^Código interno/) as HTMLInputElement).value).toBe("KA-800")
    expect(screen.getByText(/ya tiene registros de mantención/)).toBeDefined()
  })

  it("«Sin patente» deja la patente en el código y lo envía", () => {
    renderForm(MAINTENANCE)
    expect(hidden("noPlate")?.value).toBe("0")
    fireEvent.click(screen.getByLabelText("Sin patente"))
    const plate = screen.getByLabelText(/^Patente/) as HTMLInputElement
    expect(plate.disabled).toBe(true)
    expect(plate.value).toBe("KA-800")
    expect(plate.getAttribute("name")).toBeNull()
    expect(hidden("noPlate")?.value).toBe("1")
  })

  it("sin permiso de Mantención la marca y «Sin patente» se ven pero no se cambian", () => {
    renderForm({ ...MAINTENANCE, canChangeProfile: false })
    expect((screen.getByLabelText("Sin patente") as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole("combobox", { name: /^Marca/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText("La cambia quien administra los equipos de Mantención.")).toBeDefined()
  })
})

describe("padrón: vehículo que no está en Mantención", () => {
  it("la marca sigue en texto libre y no hay «Sin patente»", () => {
    renderForm(null)
    expect((document.querySelector('input[name="brand"]') as HTMLInputElement).value).toBe("VOLVO FH")
    expect(screen.queryByLabelText("Sin patente")).toBeNull()
    expect(screen.queryByText(/Está en Mantención/)).toBeNull()
  })
})

describe("un error de otra pestaña no queda escondido", () => {
  it("al volver con errores abre la pestaña que los tiene y la marca", async () => {
    update.mockResolvedValue({ ok: false, message: "Revisa los datos", fieldErrors: { compatibleProductIds: ["Selecciona al menos un producto compatible"] } })
    renderForm(MAINTENANCE)
    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe("true")
    await act(async () => { fireEvent.submit(document.querySelector("form")!) })
    const fuel = screen.getByRole("tab", { name: /^Combustible\s*\(con errores\)$/ })
    expect(fuel.getAttribute("aria-selected")).toBe("true")
    expect(screen.getByRole("alert").textContent).toBe("Selecciona al menos un producto compatible")
    // Después se puede volver a «General» sin que la devuelvan.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "General" }))
    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe("true")
  })
})

describe("un guardado rechazado no borra lo escrito (CatalogFormSheet)", () => {
  it("el modelo nuevo sigue ahí después de que el servidor pide los productos", async () => {
    update.mockResolvedValue({ ok: false, message: "Revisa los datos", fieldErrors: { compatibleProductIds: ["Selecciona al menos un producto compatible"] } })
    renderForm(MAINTENANCE)
    fireEvent.change(screen.getByLabelText(/^Modelo/), { target: { value: "FH 540" } })
    // Con clic en el botón, como la persona: es el camino en que React vaciaba un `<form action>`.
    await act(async () => { screen.getByRole("button", { name: "Guardar cambios" }).click() })
    expect(update).toHaveBeenCalled()
    expect((screen.getByLabelText(/^Modelo/) as HTMLInputElement).value).toBe("FH 540")
    const sent = update.mock.calls.at(-1)![1] as FormData
    expect(sent.get("model")).toBe("FH 540")
  })
})

// La faena de un equipo existente ya no se elige en el padrón: sólo cambia por «Trasladar equipos».
vi.mock("@/components/fleet/transfer/transfer-button", () => ({
  TransferButton: ({ initialVehicleId, label }: { initialVehicleId?: string; label?: string }) => (
    <button type="button" data-vehicle={initialVehicleId}>{label}</button>
  ),
}))

describe("padrón: la faena es de sólo lectura al editar", () => {
  function renderWith(maintenance: PadronMaintenance | null, canTransfer: boolean) {
    return render(
      <VehicleForm
        open
        onClose={vi.fn()}
        worksites={[{ id: "ws-1", name: "Arauco" }]}
        users={[]}
        equipmentTypes={[{ id: "t-km", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter", isActive: true }]}
        suppliers={[]}
        products={[{ id: "fuel-diesel", name: "Diésel", unit: "L", isActive: true }]}
        editVehicle={{ ...VEHICLE, maintenance }}
        maintenanceBrands={[{ id: "b-volvo", name: "Volvo", isActive: true }]}
        canTransfer={canTransfer}
      />,
    )
  }

  for (const [label, maintenance] of [["en Mantención", MAINTENANCE], ["fuera de Mantención", null]] as const) {
    it(`${label}: muestra el nombre, no envía la faena (puede quedar vieja tras un traslado) y no ofrece un selector`, () => {
      renderWith(maintenance, false)
      expect(screen.getByText("Arauco")).toBeDefined()
      expect(hidden("worksiteId")).toBeNull()
      expect(document.querySelector('[name="worksiteId"]')).toBeNull()
      expect(screen.queryByRole("combobox", { name: /Faena/ })).toBeNull()
      expect(screen.queryByRole("button", { name: "Trasladar" })).toBeNull()
    })

    it(`${label}: con permiso de traslado ofrece «Trasladar» con el equipo marcado`, () => {
      renderWith(maintenance, true)
      expect(screen.getByRole("button", { name: "Trasladar" }).getAttribute("data-vehicle")).toBe("veh-1")
    })
  }
})

/**
 * Decisión del usuario (2026-11-26): la unidad de un equipo se elige al darlo de alta y no depende de su faena. El
 * selector de tipo bloquea sólo lo que el servidor rechazaría: un tipo de otra unidad que la del equipo cuando
 * éste ya tiene registros o pauta. Un tipo que mide como el actual nunca mueve la unidad y no se bloquea.
 */
describe("tipo de equipo según la unidad del equipo", () => {
  const WORKSITES = [{ id: "ws-1", name: "Arauco" }, { id: "ws-bio", name: "Biodiversa" }]
  const TYPES = [
    { id: "t-camion", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter", isActive: true },
    { id: "t-tracto", name: "Tractocamión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter", isActive: true },
    { id: "t-excavadora", name: "Excavadora", category: "heavy", defaultMeterType: "hour_meter", defaultPerformanceUnit: "liters_per_hour", isActive: true },
  ]
  const camion = (worksiteId: string, code: string): VehicleForEdit => ({ ...VEHICLE, id: `veh-${code}`, code, plate: `${code}-P`, equipmentTypeId: "t-camion", worksiteId })

  function renderCamion(vehicle: VehicleForEdit, maintenance: PadronMaintenance) {
    return render(
      <VehicleForm
        open
        onClose={vi.fn()}
        worksites={WORKSITES}
        users={[]}
        equipmentTypes={TYPES}
        suppliers={[]}
        products={[{ id: "fuel-diesel", name: "Diésel", unit: "L", isActive: true }]}
        editVehicle={{ ...vehicle, maintenance }}
        maintenanceBrands={[{ id: "b-volvo", name: "Volvo", isActive: true }]}
      />,
    )
  }

  function openTypes() {
    fireEvent.click(screen.getByRole("combobox", { name: /Tipo de equipo/ }))
  }

  it("un camión dado de alta en horas, con registros, puede pasar a Tractocamión (mismo medidor de odómetro): el tipo no aparece bloqueado", () => {
    renderCamion({ ...camion("ws-1", "KA-910") }, { brandId: "b-volvo", noPlate: false, unit: "h", typeUnit: "km", unitFixedBy: { kind: "registros" }, canChangeProfile: true })
    expect(screen.getByText(/sólo puede pasar a un tipo que también se mida así/)).toBeDefined()
    openTypes()
    expect(screen.getByRole("option", { name: /Tractocamión/ }).getAttribute("aria-disabled")).not.toBe("true")
  })

  it("un camión en km con registros: Tractocamión sigue disponible, en cualquier faena, y una excavadora (horas) queda bloqueada", () => {
    renderCamion(camion("ws-bio", "KA-911"), { brandId: "b-volvo", noPlate: false, unit: "km", typeUnit: "km", unitFixedBy: { kind: "registros" }, canChangeProfile: true })
    openTypes()
    expect(screen.getByRole("option", { name: /Tractocamión/ }).getAttribute("aria-disabled")).not.toBe("true")
    expect(screen.getByRole("option", { name: /Excavadora.*se mide en horas/ }).getAttribute("aria-disabled")).toBe("true")
  })
})
