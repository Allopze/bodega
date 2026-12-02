import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockRequirePermission = vi.fn()
const mockCan = vi.fn((..._args: unknown[]) => false)
const mockDecommission = vi.fn(async (..._args: unknown[]) => ({ ok: true, message: "Equipo dado de baja desde hoy." }))
const mockReactivate = vi.fn(async (..._args: unknown[]) => ({ ok: true, message: "Equipo volvió a estar operativo." }))
const mockCanAccessWorksite = vi.fn()
const mockInsertValues = vi.fn(async (..._args: unknown[]) => undefined)
// `.returning(...)` sólo lo usan los tres toggles (control optimista, CO-025);
// updateFuelVehicleAction ignora el resuelto de `.where(...)` igual que antes.
const mockUpdateReturning = vi.fn(async () => [{ id: "veh-1" }])
const mockUpdateWhere = vi.fn(() => ({ returning: mockUpdateReturning }))
const mockUpdateSet = vi.fn((..._args: unknown[]) => ({ where: mockUpdateWhere }))
const mockFindVehicle = vi.fn()
const mockFindEquipmentType = vi.fn()
const mockFindProducts = vi.fn()
const mockDeleteWhere = vi.fn(async () => undefined)
const mockRecordAudit = vi.fn(async (..._args: unknown[]) => undefined)

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}))

vi.mock("@/lib/auth/can", () => ({
  requirePermission: (...args: unknown[]) => mockRequirePermission(...args),
  can: (...args: unknown[]) => mockCan(...args),
}))

vi.mock("@/lib/services/fleet-decommission", () => ({
  decommissionVehicle: (...args: unknown[]) => mockDecommission(...args),
  reactivateVehicle: (...args: unknown[]) => mockReactivate(...args),
}))

// Los vehículos de esta prueba no están en Mantención: el padrón sigue con sus propias reglas.
// La resolución con las reglas de Mantención la cubre `padron-identidad-mantencion-pglite.test.ts`.
vi.mock("@/lib/services/mantencion/equipment", () => ({
  resolveFleetIdentity: vi.fn(async () => null),
  applyFleetIdentity: vi.fn(),
  recordFleetActivation: vi.fn(async () => false),
}))
vi.mock("@/lib/services/mantencion/access", () => ({
  equipmentScope: () => ({ kind: "all" }),
  isWorksiteInScope: () => true,
  viewerFromSession: () => ({}),
}))

vi.mock("@/lib/auth/scope", () => ({
  canAccessWorksite: (...args: unknown[]) => mockCanAccessWorksite(...args),
}))

vi.mock("@/db", () => ({
  db: {
    insert: () => ({ values: mockInsertValues }),
    update: () => ({ set: mockUpdateSet }),
    query: {
      fuelVehicles: {
        findFirst: (...args: unknown[]) => mockFindVehicle(...args),
        findMany: vi.fn(async () => []),
      },
      fuelEquipmentTypes: {
        findFirst: (...args: unknown[]) => mockFindEquipmentType(...args),
        findMany: vi.fn(async () => []),
      },
      fuelProducts: {
        findMany: (...args: unknown[]) => mockFindProducts(...args),
      },
    },
    transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({
      insert: () => ({ values: mockInsertValues }),
      update: () => ({ set: mockUpdateSet }),
      delete: () => ({ where: mockDeleteWhere }),
    }),
  },
}))

vi.mock("@/lib/audit", () => ({
  recordAudit: (...args: unknown[]) => mockRecordAudit(...args),
}))

vi.mock("@/lib/id", () => ({
  nanoid: () => "veh-new",
}))

const mockMoveProviderMappings = vi.fn(async (..._args: unknown[]) => 0)
vi.mock("@/lib/combustibles/provider-mappings", () => ({
  moveProviderMappingsWithVehicleTx: (...args: unknown[]) => mockMoveProviderMappings(...args),
}))

const mockGetFleetAdminSettings = vi.fn(async () => ({ warningDays: 30, defaultVehicleStatus: "mantencion" }))
vi.mock("@/lib/services/system-settings", () => ({
  getFleetAdminSettings: () => mockGetFleetAdminSettings(),
}))

import {
  createFuelVehicleAction,
  toggleFuelVehicleActiveAction,
  updateFuelVehicleAction,
} from "./actions"

const session = {
  user: {
    id: "user-1",
    roles: ["solicitante_faena"],
    worksiteIds: ["ws-1"],
  },
}

function vehicleForm(overrides: Record<string, string> = {}) {
  const fd = new FormData()
  fd.set("plate", "AA-BB-11")
  fd.set("type", "camioneta")
  fd.set("equipmentTypeId", "fet-camioneta")
  fd.set("meterType", "odometer")
  fd.set("performanceUnit", "km_per_liter")
  fd.set("worksiteId", "ws-1")
  fd.append("compatibleProductIds", "fuel-diesel")
  for (const [key, value] of Object.entries(overrides)) fd.set(key, value)
  return fd
}

beforeEach(() => {
  vi.clearAllMocks()
  mockRequirePermission.mockResolvedValue(session)
  mockCanAccessWorksite.mockReturnValue(true)
  mockFindVehicle.mockResolvedValue({
    id: "veh-1", worksiteId: "ws-1", equipmentTypeId: "fet-camioneta", operationalStatus: "operativo",
    // Campos canónicos del equipo: sin ellos, un formulario que no los cambia
    // parecía un cambio de unidad/medidor y disparaba el recálculo de la serie.
    meterType: "odometer", performanceUnit: "km_per_liter", tankCapacityLiters: null,
  })
  mockFindEquipmentType.mockResolvedValue({ id: "fet-camioneta", slug: "camioneta", isActive: true })
  mockFindProducts.mockResolvedValue([{ id: "fuel-diesel", isActive: true }])
})

describe("fuel vehicle actions worksite scope", () => {
  it("rejects creating a vehicle for a worksite outside the user's scope", async () => {
    mockCanAccessWorksite.mockReturnValue(false)

    const result = await createFuelVehicleAction({ ok: false }, vehicleForm({ worksiteId: "ws-2" }))

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/faena/i)
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it("ignores a submitted worksite on update: the scope check is on the vehicle's own faena", async () => {
    mockCanAccessWorksite.mockReturnValue(true)

    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({ id: "veh-1", worksiteId: "ws-2" }))

    expect(result.ok).toBe(true)
    expect(mockCanAccessWorksite).not.toHaveBeenCalledWith(expect.anything(), "ws-2")
    expect(mockUpdateSet).toHaveBeenCalled()
    expect(mockUpdateSet.mock.calls[0]![0]).not.toHaveProperty("worksiteId")
  })

  it("rejects deactivating a vehicle outside the user's scope", async () => {
    mockFindVehicle.mockResolvedValue({ id: "veh-1", worksiteId: "ws-2" })
    mockCanAccessWorksite.mockReturnValue(false)

    const result = await toggleFuelVehicleActiveAction("veh-1", false, "Sale de operación por revisión")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/faena/i)
    expect(mockUpdateSet).not.toHaveBeenCalled()
  })
})

describe("createFuelVehicleAction default status", () => {
  it("un equipo nuevo nace operativo: el estado lo deriva la OT (2026-12-02)", async () => {
    const result = await createFuelVehicleAction({ ok: false }, vehicleForm())

    expect(result.ok).toBe(true)
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ operationalStatus: "operativo" }))
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "create", entityType: "fuel_vehicle" }), expect.anything())
  })

  it("ignora un estado enviado por el formulario: el alta siempre nace operativa", async () => {
    const result = await createFuelVehicleAction({ ok: false }, vehicleForm({ operationalStatus: "mantencion" }))

    expect(result.ok).toBe(true)
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ operationalStatus: "operativo" }))
  })
})

describe("updateFuelVehicleAction governance fields", () => {
  it("persists responsable y vigencias; el estado no se cambia desde el formulario", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({
      id: "veh-1",
      responsibleUserId: "user-9",
      soapExpiresAt: "2026-12-01",
      technicalReviewExpiresAt: "2026-11-01",
      circulationPermitExpiresAt: "2026-10-01",
      insurancePolicyNumber: "POL-123",
      insuranceExpiresAt: "2026-09-01",
    }))

    expect(result.ok).toBe(true)
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({
      responsibleUserId: "user-9",
      soapExpiresAt: "2026-12-01",
      technicalReviewExpiresAt: "2026-11-01",
      circulationPermitExpiresAt: "2026-10-01",
      insurancePolicyNumber: "POL-123",
      insuranceExpiresAt: "2026-09-01",
    }))
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "update", entityType: "fuel_vehicle" }), expect.anything())
  })

  it("rejects a status change from the form: the OT derives it, baja lives in the ficha", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({
      id: "veh-1",
      operationalStatus: "baja",
      operationalStatusReason: "Venta a un tercero",
    }))

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/orden de trabajo/i)
    expect(mockUpdateSet).not.toHaveBeenCalled()
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it("does not create another interval when the operational status is unchanged", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({
      id: "veh-1",
      operationalStatus: "operativo",
    }))

    expect(result.ok).toBe(true)
    expect(mockInsertValues).not.toHaveBeenCalledWith(expect.objectContaining({ vehicleId: "veh-1", status: "operativo" }))
  })
})

// La sincronización atribuye el consumo por la faena de la asignación de
// proveedor, no por la del vehículo: trasladar el vehículo tiene que llevarla.
describe("updateFuelVehicleAction worksite transfer", () => {
  it("ignores a different worksite: the padrón edit never writes the faena", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({ id: "veh-1", worksiteId: "ws-2" }))

    expect(result.ok).toBe(true)
    expect(mockUpdateSet).toHaveBeenCalled()
    expect(mockUpdateSet.mock.calls[0]![0]).not.toHaveProperty("worksiteId")
    expect(mockMoveProviderMappings).not.toHaveBeenCalled()
  })

  it("leaves the provider mappings alone when the worksite does not change", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({ id: "veh-1", worksiteId: "ws-1" }))

    expect(result.ok).toBe(true)
    expect(mockMoveProviderMappings).not.toHaveBeenCalled()
  })
})

describe("toggleFuelVehicleActiveAction", () => {
  afterEach(() => {
    mockCan.mockImplementation(() => false)
    mockDecommission.mockClear()
    mockReactivate.mockClear()
  })

  it("reactivates a vehicle within the user's scope and audits within the transaction", async () => {
    mockFindVehicle.mockResolvedValue({ id: "veh-1", worksiteId: "ws-1", isActive: false })

    const result = await toggleFuelVehicleActiveAction("veh-1", true, "Vuelve de mantención programada")

    expect(result.ok).toBe(true)
    expect(result.message).toMatch(/activado/i)
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ isActive: true }))
    expect(mockRecordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "update", entityType: "fuel_vehicle", entityId: "veh-1" }),
      expect.anything(),
    )
  })

  // Desactivar es dar de baja (2026-12-02): la baja la hace el servicio, con su permiso y su motivo.
  it("deactivates a vehicle by giving it a baja, with flota:decommission", async () => {
    mockFindVehicle.mockResolvedValue({ id: "veh-1", worksiteId: "ws-1", isActive: true, operationalStatus: "operativo" })
    mockCan.mockImplementation((_session: unknown, permission: unknown) => permission === "flota:decommission")

    const result = await toggleFuelVehicleActiveAction("veh-1", false, "Se da de baja por fin de contrato de arriendo")

    expect(result.ok).toBe(true)
    expect(mockDecommission).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1" }),
      expect.objectContaining({ vehicleId: "veh-1", reason: "Se da de baja por fin de contrato de arriendo" }),
      expect.anything(),
    )
    expect(mockUpdateSet).not.toHaveBeenCalledWith(expect.objectContaining({ isActive: false }))
  })

  it("rejects deactivating without flota:decommission, and writes nothing", async () => {
    mockFindVehicle.mockResolvedValue({ id: "veh-1", worksiteId: "ws-1", isActive: true, operationalStatus: "operativo" })

    const result = await toggleFuelVehicleActiveAction("veh-1", false, "Se da de baja por fin de contrato de arriendo")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/permiso/i)
    expect(mockDecommission).not.toHaveBeenCalled()
  })

  it("reactivating a vehicle that is dado de baja needs flota:reactivate", async () => {
    mockFindVehicle.mockResolvedValue({ id: "veh-1", worksiteId: "ws-1", isActive: false, operationalStatus: "baja" })

    const refused = await toggleFuelVehicleActiveAction("veh-1", true, "Vuelve a la flota por compra de la faena")
    expect(refused.ok).toBe(false)
    expect(refused.message).toMatch(/administrador/i)
    expect(mockReactivate).not.toHaveBeenCalled()

    mockCan.mockImplementation((_session: unknown, permission: unknown) => permission === "flota:reactivate")
    const result = await toggleFuelVehicleActiveAction("veh-1", true, "Vuelve a la flota por compra de la faena")
    expect(result.ok).toBe(true)
    expect(mockReactivate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1" }),
      expect.objectContaining({ vehicleId: "veh-1", reason: "Vuelve a la flota por compra de la faena" }),
      expect.anything(),
    )
  })

  // CO-025/CO-028: antes ninguna baja pedía motivo.
  it("rejects a toggle without an explained reason", async () => {
    mockFindVehicle.mockResolvedValue({ id: "veh-1", worksiteId: "ws-1", isActive: true })

    const result = await toggleFuelVehicleActiveAction("veh-1", false, "no")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/motivo/i)
    expect(mockUpdateSet).not.toHaveBeenCalled()
  })
})

describe("fuel vehicle serial number (llave de VisionLink)", () => {
  it("saves the serial in uppercase so it matches the telemetry feed", async () => {
    mockFindVehicle
      .mockResolvedValueOnce({
        id: "veh-1", worksiteId: "ws-1", equipmentTypeId: "fet-camioneta", operationalStatus: "operativo",
        meterType: "odometer", performanceUnit: "km_per_liter", tankCapacityLiters: null,
      })
      .mockResolvedValueOnce(undefined)

    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({ id: "veh-1", serialNumber: " dkj30153 " }))

    expect(result.ok).toBe(true)
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ serialNumber: "DKJ30153" }))
  })

  it("rejects a serial already assigned to another vehicle and names it", async () => {
    mockFindVehicle
      .mockResolvedValueOnce({
        id: "veh-1", worksiteId: "ws-1", equipmentTypeId: "fet-camioneta", operationalStatus: "operativo",
        meterType: "odometer", performanceUnit: "km_per_liter", tankCapacityLiters: null,
      })
      .mockResolvedValueOnce({ plate: "GR-10", code: "GR-10" })

    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({ id: "veh-1", serialNumber: "DKJ30153" }))

    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.serialNumber?.[0]).toMatch(/GR-10/)
    expect(mockUpdateSet).not.toHaveBeenCalled()
  })

  it("rejects a serial with spaces or symbols in the middle", async () => {
    const result = await createFuelVehicleAction({ ok: false }, vehicleForm({ serialNumber: "DKJ 30153" }))

    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.serialNumber).toBeDefined()
    expect(mockInsertValues).not.toHaveBeenCalled()
  })
})

describe("fuel vehicle serial number can be cleared", () => {
  it("stores null when the field is submitted empty, so a wrong link can be undone", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({ id: "veh-1", serialNumber: "" }))

    expect(result.ok).toBe(true)
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ serialNumber: null }))
  })

  it("leaves the serial untouched when the form does not send the field", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({ id: "veh-1" }))

    expect(result.ok).toBe(true)
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.not.objectContaining({ serialNumber: expect.anything() }))
  })
})

// Carros y bateas no tienen medidor ni cargan combustible: no hay producto que habilitar.
describe("vehículo sin medidor (carro, batea)", () => {
  function carroForm(overrides: Record<string, string> = {}) {
    const fd = vehicleForm({ equipmentTypeId: "fet-carro", meterType: "none", performanceUnit: "not_applicable", ...overrides })
    fd.delete("compatibleProductIds")
    return fd
  }

  beforeEach(() => {
    mockFindEquipmentType.mockResolvedValue({ id: "fet-carro", slug: "carro", isActive: true })
  })

  it("se crea sin productos compatibles, sin consultarlos ni insertar una lista vacía", async () => {
    const result = await createFuelVehicleAction({ ok: false }, carroForm())

    expect(result.ok).toBe(true)
    expect(mockFindProducts).not.toHaveBeenCalled()
    // Drizzle rechaza `values([])`: el alta no puede intentar guardar la lista vacía.
    expect(mockInsertValues).not.toHaveBeenCalledWith([])
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ meterType: "none", performanceUnit: "not_applicable" }))
  })

  it("un equipo con medidor sigue necesitando un producto compatible", async () => {
    const withMeter = vehicleForm()
    withMeter.delete("compatibleProductIds")

    const result = await createFuelVehicleAction({ ok: false }, withMeter)

    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.compatibleProductIds?.[0]).toMatch(/producto compatible/i)
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it("se edita sin productos: se vacía la lista y no se inserta una lista vacía", async () => {
    mockFindVehicle.mockResolvedValue({
      id: "veh-1", worksiteId: "ws-1", equipmentTypeId: "fet-carro", operationalStatus: "operativo",
      meterType: "none", performanceUnit: "not_applicable", tankCapacityLiters: null,
    })

    const result = await updateFuelVehicleAction({ ok: false }, carroForm({ id: "veh-1" }))

    expect(result.ok).toBe(true)
    expect(mockDeleteWhere).toHaveBeenCalled()
    expect(mockInsertValues).not.toHaveBeenCalledWith([])
  })

  it("si el formulario no informa el medidor rige el guardado: con medidor, vaciar los productos se rechaza", async () => {
    const fd = new FormData()
    fd.set("id", "veh-1")
    fd.set("model", "FH")

    const result = await updateFuelVehicleAction({ ok: false }, fd)

    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.compatibleProductIds?.[0]).toMatch(/producto compatible/i)
    expect(mockUpdateSet).not.toHaveBeenCalled()
  })
})

describe("campos de vehículo que se pueden borrar al editar", () => {
  it("un código o una fecha de vencimiento enviados vacíos se guardan como null", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({
      id: "veh-1", code: "", soapExpiresAt: "", insuranceExpiresAt: "", insurancePolicyNumber: "", notes: "", brand: "", model: "",
    }))

    expect(result.ok).toBe(true)
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({
      code: null, soapExpiresAt: null, insuranceExpiresAt: null, insurancePolicyNumber: null, notes: null, brand: null, model: null,
    }))
  })

  it("lo que el formulario no envía no se toca", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({ id: "veh-1", soapExpiresAt: "2027-03-31" }))

    expect(result.ok).toBe(true)
    const patch = mockUpdateSet.mock.calls[0]?.[0] as Record<string, unknown>
    expect(patch.soapExpiresAt).toBe("2027-03-31")
    // `undefined` (no tocar) y no `null` (quitar): Drizzle omite lo primero del UPDATE.
    for (const untouched of ["code", "brand", "model", "technicalReviewExpiresAt", "circulationPermitExpiresAt", "insuranceExpiresAt", "notes"]) {
      expect(patch[untouched], untouched).toBeUndefined()
    }
  })

  it("rechaza una fecha de vencimiento que no existe en el calendario", async () => {
    const result = await updateFuelVehicleAction({ ok: false }, vehicleForm({ id: "veh-1", technicalReviewExpiresAt: "2026-02-31" }))

    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.technicalReviewExpiresAt?.[0]).toMatch(/revisión técnica/i)
    expect(mockUpdateSet).not.toHaveBeenCalled()
  })

  it("al crear, vacío sigue siendo «sin dato»: no escribe null ni falla", async () => {
    const result = await createFuelVehicleAction({ ok: false }, vehicleForm({ code: "", soapExpiresAt: "" }))

    expect(result.ok).toBe(true)
    const inserted = mockInsertValues.mock.calls.map((call) => call[0] as Record<string, unknown>).find((values) => values?.plate)
    expect(inserted).toBeDefined()
    expect(inserted!.code).toBeUndefined()
    expect(inserted!.soapExpiresAt).toBeUndefined()
  })
})
