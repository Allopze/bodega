import { beforeEach, describe, expect, it, vi } from "vitest"

const mockRequirePermission = vi.fn()
const mockCanAccessWorksite = vi.fn()
const mockFindLoad = vi.fn()
const mockFindVehicle = vi.fn(async () => ({ id: "v-1", worksiteId: "ws-1", plate: "XX-XX-01", worksite: { name: "Faena Test" } }))
// update/delete devuelven la fila escrita: la precondición "sin estado de cuenta"
// se reafirma en el WHERE, así que 0 filas significa que otro proceso la asignó.
const mockDeleteReturning = vi.fn(async () => [{ id: "load-1" }])
const mockDeleteWhere = vi.fn(() => ({ returning: mockDeleteReturning }))
const mockUpdateReturning = vi.fn(async () => [{ id: "load-1" }])
const mockUpdateWhere = vi.fn(() => ({ returning: mockUpdateReturning }))
const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere }))
const mockInsertValues = vi.fn(async () => undefined)
const mockRecordAudit = vi.fn()
const mockRedirect = vi.fn()
const mockReevaluateFuelLoadAnomalies = vi.fn()
const mockResolveCorrectedMeterCases = vi.fn()
const mockNotifyAfterCommit = vi.fn((thunk: () => unknown) => thunk())
const mockFindDte = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined)

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect: (...args: unknown[]) => mockRedirect(...args) }))
type TestSession = { user: { permissions: string[]; isGlobal?: boolean } } | null

// `assertFuelCostAccess` (lib/operational-control/capabilities.ts) decide con
// `can`/`canAny`/`isGlobalRole` de este mismo módulo, así que se simulan sobre
// `session.user.permissions` igual que el real: el gate de costos se ejercita de
// verdad y no queda mockeado junto con el módulo.
vi.mock("@/lib/auth/can", () => ({
  requirePermission: (...args: unknown[]) => mockRequirePermission(...args),
  can: (session: TestSession, permission: string) => session?.user?.permissions?.includes(permission) ?? false,
  canAny: (session: TestSession, ...permissions: string[]) => permissions.some((p) => session?.user?.permissions?.includes(p)),
  isGlobalRole: (session: TestSession) => session?.user?.isGlobal === true,
}))
vi.mock("@/lib/auth/scope", () => ({
  canAccessWorksite: (...args: unknown[]) => mockCanAccessWorksite(...args),
}))
vi.mock("@/db", () => {
  // `select` devuelve una cadena vacía: la validación de medidor consulta la
  // última lectura conocida del equipo y sin historial no tiene nada que objetar,
  // que es lo que estas pruebas necesitan para ejercitar el resto de la acción.
  const emptySelect = () => {
    const chain = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: async () => [] as unknown[],
    }
    return chain
  }
  const db = {
    select: emptySelect,
    // `lockVehicleSeries` (pg_advisory_xact_lock) corre dentro de la transacción.
    execute: vi.fn(async () => undefined),
    delete: () => ({ where: mockDeleteWhere }),
    update: () => ({ set: mockUpdateSet }),
    insert: () => ({ values: mockInsertValues }),
    // Auditoría dentro de la misma transacción que la mutación (CO-025): el tx
    // pasado al callback es el mismo `db` mockeado, mismas cadenas de arriba.
    transaction: vi.fn(async <T,>(fn: (tx: typeof db) => T): Promise<T> => fn(db)),
    query: {
      fuelLoads: {
        findFirst: (...args: unknown[]) => mockFindLoad(...args),
      },
      fuelVehicles: {
        findFirst: (...args: unknown[]) => mockFindVehicle(...(args as [])),
      },
      // El vínculo DTE↔carga vive en dte_documents: borrar o cambiar la
      // identidad de una carga con documento encima tiene que consultarlo.
      dteDocuments: { findFirst: (...args: unknown[]) => mockFindDte(...args) },
      systemSettings: { findFirst: vi.fn(async () => null) },
    },
  }
  return { db }
})
vi.mock("@/lib/audit", () => ({ recordAudit: (...args: unknown[]) => mockRecordAudit(...args) }))
vi.mock("@/lib/id", () => ({ nanoid: () => "id-new" }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }))
vi.mock("@/lib/combustibles/fuel-load-anomaly-reevaluation", () => ({
  reevaluateFuelLoadAnomalies: (...args: unknown[]) => mockReevaluateFuelLoadAnomalies(...args),
  resolveCorrectedMeterCases: (...args: unknown[]) => mockResolveCorrectedMeterCases(...args),
}))
vi.mock("@/lib/services/notifications", () => ({
  notifyAfterCommit: (thunk: () => unknown) => mockNotifyAfterCommit(thunk),
}))

import {
  correctFuelLoadMeterAction,
  createFuelLoadAction,
  deleteFuelLoadAction,
  registerFuelLoadAction,
  updateFuelLoadAction,
} from "./actions"
import { dbErrMsg } from "./actions-module/fuel-action-helpers"

// Vehículo por defecto de cada caso: sin esto, un test que lo redefine filtraría
// su vehículo al resto del archivo (clearAllMocks no revierte implementaciones).
beforeEach(() => {
  mockFindVehicle.mockResolvedValue({ id: "v-1", worksiteId: "ws-1", plate: "XX-XX-01", worksite: { name: "Faena Test" } })
})

// Alta, edición, registro y borrado de una carga facturada exigen el permiso de la
// acción Y el contrato monetario de combustible (`view` + `view_costs`).
const COST_PERMISSIONS = ["combustibles:view", "combustibles:view_costs"]
const globalSession = {
  user: { id: "user-1", roles: ["administrador"], worksiteIds: [], isGlobal: true, permissions: ["combustibles:delete", "combustibles:create", ...COST_PERMISSIONS] },
}
const scopedSession = {
  user: { id: "user-2", roles: ["solicitante_faena"], worksiteIds: ["ws-mine"], isGlobal: false, permissions: ["combustibles:delete", "combustibles:create", ...COST_PERMISSIONS] },
}
// Rol operativo real (jefe_mantencion): crea y corrige cargas en terreno pero no ve costos.
const noCostsSession = {
  user: { id: "user-3", roles: ["jefe_mantencion"], worksiteIds: ["ws-mine"], isGlobal: false, permissions: ["combustibles:delete", "combustibles:create", "combustibles:view"] },
}

describe("deleteFuelLoadAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(scopedSession)
    mockCanAccessWorksite.mockReturnValue(false)
  })

  it("returns error when session cannot access the load worksite", async () => {
    mockFindLoad.mockResolvedValue({ id: "load-1", worksiteId: "ws-other", statementId: null, status: "registered" })
    mockCanAccessWorksite.mockReturnValue(false)

    const result = await deleteFuelLoadAction("load-1")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/faena|acceso/i)
    expect(mockDeleteWhere).not.toHaveBeenCalled()
  })

  it("deletes when session has access to the load worksite", async () => {
    mockFindLoad.mockResolvedValue({ id: "load-1", worksiteId: "ws-mine", statementId: null, status: "registered" })
    mockCanAccessWorksite.mockReturnValue(true)

    const result = await deleteFuelLoadAction("load-1")

    expect(result.ok).toBe(true)
    expect(mockDeleteWhere).toHaveBeenCalled()
  })

  // La FK dte_documents → fuel_loads es ON DELETE NO ACTION: sin la guarda el
  // DELETE llegaba a Postgres y el toast mostraba el 23503 con el nombre de la
  // constraint.
  it("no borra una carga que es la contraparte de un DTE vinculado", async () => {
    mockFindLoad.mockResolvedValue({ id: "load-1", worksiteId: "ws-mine", statementId: null, status: "registered" })
    mockCanAccessWorksite.mockReturnValue(true)
    mockFindDte.mockResolvedValueOnce({ id: "dte-1", tipoDte: "33", folio: 88123 } as never)

    const result = await deleteFuelLoadAction("load-1")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/DTE tipo 33 folio 88123/)
    expect(mockDeleteWhere).not.toHaveBeenCalled()
  })

  it("falla si la carga pasó a un estado de cuenta entre la lectura y el DELETE", async () => {
    mockFindLoad.mockResolvedValue({ id: "load-1", worksiteId: "ws-mine", statementId: null, status: "registered" })
    mockCanAccessWorksite.mockReturnValue(true)
    mockDeleteReturning.mockResolvedValueOnce([])   // el WHERE guardado ya no calza

    const result = await deleteFuelLoadAction("load-1")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/estado de cuenta/i)
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })
})

describe("registerFuelLoadAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(scopedSession)
  })

  it("returns error when session cannot access the load worksite", async () => {
    mockFindLoad.mockResolvedValue({ id: "load-1", worksiteId: "ws-other", status: "draft" })
    mockCanAccessWorksite.mockReturnValue(false)

    const result = await registerFuelLoadAction("load-1")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/faena|acceso/i)
    expect(mockUpdateWhere).not.toHaveBeenCalled()
  })

  // CO-025: la transición draft→registered no auditaba en absoluto.
  it("audita la transición a registered dentro de la misma transacción", async () => {
    mockFindLoad.mockResolvedValue({ id: "load-1", worksiteId: "ws-mine", status: "draft" })
    mockCanAccessWorksite.mockReturnValue(true)

    const result = await registerFuelLoadAction("load-1")

    expect(result.ok).toBe(true)
    expect(mockRecordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "update", entityType: "fuel_load", entityId: "load-1" }),
      expect.anything(),
    )
  })
})

describe("updateFuelLoadAction — statement guard (H5)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(globalSession)
    mockCanAccessWorksite.mockReturnValue(true)
  })

  it("blocks edit when load is assigned to a statement", async () => {
    mockFindLoad.mockResolvedValue({
      id: "load-1", worksiteId: "ws-1", statementId: "stmt-1", status: "registered",
      loadDate: "2026-01-15", month: "2026-01", serviceType: "TCT",
      vehicleId: "v-1", fuelSupplierId: "s-1", product: "PETROLEO DIESEL",
      receiptNumber: null, odometerReading: null, hourMeterReading: null,
      liters: 100, iecFixed: 0, iecVariable: 0, baseAmount: 1000, iecTotal: 0, ivaAmount: 190, totalAmount: 1190,
      notes: null,
    })

    const fd = new FormData()
    fd.set("id", "load-1")
    fd.set("liters", "200")
    fd.set("baseAmount", "2000")
    fd.set("iecFixed", "0")
    fd.set("iecVariable", "0")
    fd.set("iecTotal", "0")
    fd.set("ivaAmount", "380")
    fd.set("totalAmount", "2380")
    fd.set("loadDate", "2026-01-15")
    fd.set("serviceType", "TCT")
    fd.set("vehicleId", "v-1")
    fd.set("fuelSupplierId", "s-1")
    fd.set("worksiteId", "ws-1")
    fd.set("product", "PETROLEO DIESEL")

    const result = await updateFuelLoadAction({ ok: false, message: "" }, fd)

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/estado de cuenta/i)
    expect(mockUpdateWhere).not.toHaveBeenCalled()
  })

  it("programa la reevaluación de anomalías después de editar una carga", async () => {
    mockFindLoad.mockResolvedValue({
      id: "load-1", worksiteId: "ws-1", statementId: null, status: "registered",
      loadDate: "2026-01-15", month: "2026-01", serviceType: "TCT",
      vehicleId: "v-1", fuelSupplierId: "s-1", product: "PETROLEO DIESEL",
      receiptNumber: null, odometerReading: null, hourMeterReading: null,
      liters: 100, iecFixed: 0, iecVariable: 0, baseAmount: 1000, iecTotal: 0, ivaAmount: 190, totalAmount: 1190,
      notes: null,
    })
    mockReevaluateFuelLoadAnomalies.mockResolvedValue({ created: 0, reopened: 0, resolved: 1 })

    const fd = new FormData()
    for (const [key, value] of Object.entries({
      id: "load-1", loadDate: "2026-01-15", serviceType: "TCT", vehicleId: "v-1", fuelSupplierId: "s-1", worksiteId: "ws-1", product: "PETROLEO DIESEL",
      receiptNumber: "", notes: "", liters: "100", baseAmount: "1000", iecFixed: "0", iecVariable: "0", iecTotal: "0", ivaAmount: "190", totalAmount: "1190",
    })) fd.set(key, value)

    const result = await updateFuelLoadAction({ ok: false, message: "" }, fd)
    expect(result.message).toBe("Carga actualizada")
    expect(mockNotifyAfterCommit).toHaveBeenCalled()
    expect(mockReevaluateFuelLoadAnomalies).toHaveBeenCalledWith("load-1", "user-1")
  })

  it("falla si la carga pasó a un estado de cuenta entre la lectura y el UPDATE", async () => {
    mockFindLoad.mockResolvedValue({
      id: "load-1", worksiteId: "ws-1", statementId: null, status: "registered",
      loadDate: "2026-01-15", month: "2026-01", serviceType: "TCT",
      vehicleId: "v-1", fuelSupplierId: "s-1", product: "PETROLEO DIESEL",
      receiptNumber: null, odometerReading: null, hourMeterReading: null,
      liters: 100, iecFixed: 0, iecVariable: 0, baseAmount: 1000, iecTotal: 0, ivaAmount: 190, totalAmount: 1190,
      notes: null,
    })
    mockUpdateReturning.mockResolvedValueOnce([])   // el WHERE guardado ya no calza

    const fd = new FormData()
    for (const [key, value] of Object.entries({
      id: "load-1", loadDate: "2026-01-15", serviceType: "TCT", vehicleId: "v-1", fuelSupplierId: "s-1", worksiteId: "ws-1", product: "PETROLEO DIESEL",
      receiptNumber: "", notes: "", liters: "100", baseAmount: "1000", iecFixed: "0", iecVariable: "0", iecTotal: "0", ivaAmount: "190", totalAmount: "1190",
    })) fd.set(key, value)

    const result = await updateFuelLoadAction({ ok: false, message: "" }, fd)

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/estado de cuenta/i)
    expect(mockRecordAudit).not.toHaveBeenCalled()
    expect(mockNotifyAfterCommit).not.toHaveBeenCalled()
  })
})

describe("updateFuelLoadAction — guarda del vínculo DTE", () => {
  const linkedLoad = {
    id: "load-1", worksiteId: "ws-1", statementId: null, status: "registered",
    loadDate: "2026-01-15", month: "2026-01", serviceType: "TCT",
    vehicleId: "v-1", fuelSupplierId: "s-1", product: "PETROLEO DIESEL",
    receiptNumber: "88123", odometerReading: null, hourMeterReading: null,
    liters: 100, iecFixed: 0, iecVariable: 0, baseAmount: 1000, iecTotal: 0, ivaAmount: 190, totalAmount: 1190,
    notes: null,
  }
  const form = (overrides: Record<string, string> = {}) => {
    const fd = new FormData()
    for (const [key, value] of Object.entries({
      id: "load-1", loadDate: "2026-01-15", serviceType: "TCT", vehicleId: "v-1", fuelSupplierId: "s-1",
      worksiteId: "ws-1", product: "PETROLEO DIESEL", receiptNumber: "88123", notes: "",
      liters: "100", baseAmount: "1000", iecFixed: "0", iecVariable: "0", iecTotal: "0", ivaAmount: "190", totalAmount: "1190",
      ...overrides,
    })) fd.set(key, value)
    return fd
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(globalSession)
    mockCanAccessWorksite.mockReturnValue(true)
    mockFindLoad.mockResolvedValue(linkedLoad)
  })

  // Vincular un DTE no cambia el status de la carga: sin esta guarda, corregir
  // factura/proveedor/monto dejaba el documento tributario describiendo datos
  // que ya no existen.
  it("rechaza cambiar la factura cuando la carga tiene un DTE vinculado", async () => {
    mockFindDte.mockResolvedValueOnce({ id: "dte-1", tipoDte: "33", folio: 88123 } as never)

    const result = await updateFuelLoadAction({ ok: false, message: "" }, form({ receiptNumber: "88124" }))

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/DTE tipo 33 folio 88123/)
    expect(mockUpdateWhere).not.toHaveBeenCalled()
  })

  it("deja editar campos que no definen la identidad del vínculo", async () => {
    const result = await updateFuelLoadAction({ ok: false, message: "" }, form({ notes: "corrijo la observación" }))

    expect(result.ok).toBe(true)
    expect(mockFindDte).not.toHaveBeenCalled()
  })
})

describe("updateFuelLoadAction — alcance de la faena destino (H9)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(scopedSession)
    mockCanAccessWorksite.mockImplementation((_s: unknown, ws: string) => ws === "ws-mine")
  })

  it("rechaza mover una carga a una faena fuera del alcance", async () => {
    // El vehículo destino SÍ pertenece a la faena destino: la validación cruzada
    // vehículo↔faena pasa, así que sólo el chequeo de alcance puede rechazarlo.
    mockFindVehicle.mockResolvedValue({ id: "v-2", worksiteId: "ws-otra", plate: "XX-XX-02", worksite: { name: "Faena Ajena" } })
    mockFindLoad.mockResolvedValue({
      id: "load-1", worksiteId: "ws-mine", statementId: null, status: "registered",
      loadDate: "2026-01-15", month: "2026-01", serviceType: "TCT",
      vehicleId: "v-1", fuelSupplierId: "s-1", product: "PETROLEO DIESEL",
      receiptNumber: null, odometerReading: null, hourMeterReading: null,
      liters: 100, iecFixed: 0, iecVariable: 0, baseAmount: 1000, iecTotal: 0, ivaAmount: 190, totalAmount: 1190,
      notes: null,
    })

    const fd = new FormData()
    for (const [key, value] of Object.entries({
      id: "load-1", loadDate: "2026-01-15", serviceType: "TCT", vehicleId: "v-2", fuelSupplierId: "s-1", worksiteId: "ws-otra", product: "PETROLEO DIESEL",
      liters: "100", baseAmount: "1000", iecFixed: "0", iecVariable: "0", iecTotal: "0", ivaAmount: "190", totalAmount: "1190",
    })) fd.set(key, value)

    const result = await updateFuelLoadAction({ ok: false, message: "" }, fd)

    expect(result.ok).toBe(false)
    expect(result.message).toBe("No puedes mover cargas a esta faena")
    expect(mockUpdateWhere).not.toHaveBeenCalled()
  })
})

// -- Audit logging (H8) --

describe("createFuelLoadAction — audit logging", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(globalSession)
    mockCanAccessWorksite.mockReturnValue(true)
    mockInsertValues.mockResolvedValue(undefined)
    mockRecordAudit.mockResolvedValue(undefined)
  })

  it("records an audit entry and redirects to /combustibles/pagos after successful create", async () => {
    const fd = new FormData()
    fd.set("loadDate", "2026-01-15")
    fd.set("serviceType", "TCT")
    fd.set("vehicleId", "v-1")
    fd.set("fuelSupplierId", "s-1")
    fd.set("worksiteId", "ws-1")
    fd.set("product", "PETROLEO DIESEL")
    fd.set("liters", "100")
    fd.set("baseAmount", "1000")
    fd.set("iecFixed", "10")
    fd.set("iecVariable", "8")
    fd.set("iecTotal", "18")
    fd.set("ivaAmount", "190")
    fd.set("totalAmount", "1208")

    // En éxito, createFuelLoadAction navega server-side vía redirect() en vez
    // de devolver { ok: true } (ver su comentario: hasta 2026-09-24 el
    // re-render de la ruta actual que trae la respuesta de la action volvía a
    // montar la plataforma entera antes de que un useEffect alcanzara a
    // disparar router.push).
    await createFuelLoadAction({ ok: false, message: "" }, fd)

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ productId: "fuel-diesel" }))
    // Segundo argumento: el `tx` de la transacción que envuelve insert+audit (CO-025).
    expect(mockRecordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "create", entityType: "fuel_load" }),
      expect.anything(),
    )
    // Con el gate de costos, quien crea una carga siempre puede ver «Pagos ›
    // Facturas»: es la pantalla natural, no «Consumo y rendimiento».
    expect(mockRedirect).toHaveBeenCalledWith("/combustibles/pagos")
  })
})

// CMB-3 y CMB-4: el equipo se valida dentro de la transacción, bajo el candado de su serie,
// y un equipo fuera del alcance nunca devuelve patente, faena ni lectura ajenas.
describe("createFuelLoadAction — candado de la serie y equipo fuera de alcance", () => {
  function createForm() {
    const fd = new FormData()
    fd.set("loadDate", "2026-01-15")
    fd.set("serviceType", "TCT")
    fd.set("vehicleId", "v-ajeno")
    fd.set("fuelSupplierId", "s-1")
    fd.set("worksiteId", "ws-mine")
    fd.set("product", "PETROLEO DIESEL")
    fd.set("liters", "100")
    fd.set("baseAmount", "1000")
    fd.set("iecFixed", "10")
    fd.set("iecVariable", "8")
    fd.set("iecTotal", "18")
    fd.set("ivaAmount", "190")
    fd.set("totalAmount", "1208")
    return fd
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(scopedSession)
    mockRecordAudit.mockResolvedValue(undefined)
  })

  it("un equipo de otra faena responde con un mensaje genérico, sin patente, faena ni lectura", async () => {
    mockFindVehicle.mockResolvedValue({ id: "v-ajeno", worksiteId: "ws-otra", plate: "SECRETA-9", worksite: { name: "Faena Reservada" } })
    mockCanAccessWorksite.mockImplementation((_session: unknown, worksiteId: string) => worksiteId === "ws-mine")

    const result = await createFuelLoadAction({ ok: false, message: "" }, createForm())

    expect(result).toEqual({ ok: false, message: "El equipo no pertenece a esta faena" })
    expect(JSON.stringify(result)).not.toMatch(/SECRETA|Reservada|última lectura/)
    expect(mockInsertValues).not.toHaveBeenCalled()
    expect(mockRedirect).not.toHaveBeenCalled()
  })

  it("un equipo que no existe da el mismo mensaje que uno ajeno (no revela cuál es cuál)", async () => {
    mockFindVehicle.mockResolvedValue(undefined as never)
    mockCanAccessWorksite.mockReturnValue(true)

    const result = await createFuelLoadAction({ ok: false, message: "" }, createForm())

    expect(result).toEqual({ ok: false, message: "El equipo no pertenece a esta faena" })
  })

  it("la faena de la carga se valida antes de leer el equipo", async () => {
    mockCanAccessWorksite.mockReturnValue(false)

    const result = await createFuelLoadAction({ ok: false, message: "" }, createForm())

    expect(result.ok).toBe(false)
    expect(mockFindVehicle).not.toHaveBeenCalled()
  })
})

// CMB-3: la edición y la corrección de medidor también validan bajo el candado de la serie.
describe("edición y corrección de medidor — candado de la serie (CMB-3)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(globalSession)
    mockCanAccessWorksite.mockReturnValue(true)
    mockRecordAudit.mockResolvedValue(undefined)
    mockFindLoad.mockResolvedValue({
      id: "load-1", worksiteId: "ws-1", vehicleId: "v-1", loadDate: "2026-01-15", status: "registered", statementId: null,
      odometerReading: 12_000, hourMeterReading: null, meterReplaced: false, meterReplacementReason: null,
      serviceType: "TCT", fuelSupplierId: "s-1", product: "PETROLEO DIESEL", receiptNumber: "F-1", liters: 100,
      iecFixed: 10, iecVariable: 8, baseAmount: 1000, iecTotal: 18, ivaAmount: 190, totalAmount: 1208, notes: "",
    })
  })

  it("corregir la lectura toma el candado antes de chequear el retroceso", async () => {
    const { db } = await import("@/db")
    const fd = new FormData()
    fd.set("id", "load-1")
    fd.set("odometerReading", "12500")
    const order: string[] = []
    vi.mocked(db.execute).mockImplementationOnce((async () => { order.push("lock") }) as never)
    mockUpdateReturning.mockImplementationOnce(async () => { order.push("update"); return [{ id: "load-1" }] })

    const result = await correctFuelLoadMeterAction({ ok: false, message: "" }, fd)

    expect(result.ok).toBe(true)
    expect(order).toEqual(["lock", "update"])
  })

  it("editar una carga toma el candado del equipo antes de actualizarla", async () => {
    const { db } = await import("@/db")
    const fd = new FormData()
    fd.set("id", "load-1")
    fd.set("odometerReading", "12500")
    fd.set("liters", "100")
    const order: string[] = []
    vi.mocked(db.execute).mockImplementation((async () => { order.push("lock") }) as never)
    mockUpdateReturning.mockImplementationOnce(async () => { order.push("update"); return [{ id: "load-1" }] })

    const result = await updateFuelLoadAction({ ok: false, message: "" }, fd)

    expect(result).toMatchObject({ ok: true })
    expect(order[0]).toBe("lock")
    expect(order.at(-1)).toBe("update")
  })
})

/**
 * `COM-002` (auditoría 2026-09-14): «La casilla "el medidor fue reemplazado"
 * desactiva la validación de lectura y no queda registrada» (S2/P1).
 *
 * Las tres rutas que graban una lectura validaban la coherencia con la anterior
 * sólo si la casilla no venía marcada —`if (!formData.get("meterReplaced"))`— y
 * el valor no se persistía en ninguna parte: no había columna y el insert/update
 * no lo incluían. Cualquiera podía apagar el control de regresión del
 * odómetro/horómetro con un clic, y la declaración que lo justificaba no
 * quedaba en ningún lado: la carga aparecía después como una lectura normal,
 * aunque el rendimiento por equipo, el consumo por kilómetro y las reglas de
 * anomalía se calculan sobre esa serie.
 */
describe("COM-002 — declaración de medidor reemplazado", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(globalSession)
    mockCanAccessWorksite.mockReturnValue(true)
    mockInsertValues.mockResolvedValue(undefined)
    mockRecordAudit.mockResolvedValue(undefined)
  })

  function loadFormData() {
    const fd = new FormData()
    fd.set("loadDate", "2026-01-15")
    fd.set("serviceType", "TCT")
    fd.set("vehicleId", "v-1")
    fd.set("fuelSupplierId", "s-1")
    fd.set("worksiteId", "ws-1")
    fd.set("product", "PETROLEO DIESEL")
    fd.set("odometerReading", "12000")
    fd.set("liters", "100")
    fd.set("baseAmount", "1000")
    fd.set("iecFixed", "10")
    fd.set("iecVariable", "8")
    fd.set("iecTotal", "18")
    fd.set("ivaAmount", "190")
    fd.set("totalAmount", "1208")
    return fd
  }

  it("no deja apagar el control de regresión sin explicar el reemplazo", async () => {
    const fd = loadFormData()
    fd.set("meterReplaced", "1")

    const result = await createFuelLoadAction({ ok: false, message: "" }, fd)

    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.meterReplacementReason?.[0]).toContain("al menos 10 caracteres")
    // Antes bastaba la casilla: la carga se creaba igual y sin rastro alguno.
    expect(mockInsertValues).not.toHaveBeenCalled()
    expect(mockRedirect).not.toHaveBeenCalled()
  })

  it("un motivo de relleno no alcanza: rige el umbral único de la plataforma", async () => {
    const fd = loadFormData()
    fd.set("meterReplaced", "1")
    fd.set("meterReplacementReason", "  se  ")

    const result = await createFuelLoadAction({ ok: false, message: "" }, fd)

    expect(result.ok).toBe(false)
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it("guarda la declaración y su motivo junto con la carga", async () => {
    const fd = loadFormData()
    fd.set("meterReplaced", "1")
    fd.set("meterReplacementReason", "Odómetro nuevo instalado por el taller, acta 4471")

    await createFuelLoadAction({ ok: false, message: "" }, fd)

    // Antes esto no existía en ninguna parte: la fila no decía que la serie del
    // equipo estaba partida en esta carga.
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({
      meterReplaced: true,
      meterReplacementReason: "Odómetro nuevo instalado por el taller, acta 4471",
    }))
    expect(mockRecordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ newState: expect.objectContaining({ meterReplaced: true }) }),
      expect.anything(),
    )
  })

  it("una carga normal se graba con la declaración en falso, no en nulo", async () => {
    await createFuelLoadAction({ ok: false, message: "" }, loadFormData())

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({
      meterReplaced: false,
      meterReplacementReason: null,
    }))
  })

  it("un motivo escrito con la casilla desmarcada no declara un reemplazo", async () => {
    const fd = loadFormData()
    fd.set("meterReplacementReason", "Cambiamos el odómetro la semana pasada")

    await createFuelLoadAction({ ok: false, message: "" }, fd)

    // La fila no puede afirmar un reemplazo que nadie declaró.
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({
      meterReplaced: false,
      meterReplacementReason: null,
    }))
  })

  it("corregir la lectura tampoco deja saltarse el control sin motivo", async () => {
    mockFindLoad.mockResolvedValue({
      id: "load-1", worksiteId: "ws-1", vehicleId: "v-1", loadDate: "2026-01-15",
      status: "registered", statementId: null, odometerReading: 12_000, hourMeterReading: null,
      meterReplaced: false, meterReplacementReason: null,
    })
    const fd = new FormData()
    fd.set("id", "load-1")
    fd.set("odometerReading", "5000")
    fd.set("meterReplaced", "1")

    const result = await correctFuelLoadMeterAction({ ok: false, message: "" }, fd)

    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.meterReplacementReason?.[0]).toContain("al menos 10 caracteres")
    expect(mockUpdateSet).not.toHaveBeenCalled()
  })

  it("la corrección con motivo marca la fila y no sólo la lectura", async () => {
    mockFindLoad.mockResolvedValue({
      id: "load-1", worksiteId: "ws-1", vehicleId: "v-1", loadDate: "2026-01-15",
      status: "registered", statementId: null, odometerReading: 12_000, hourMeterReading: null,
      meterReplaced: false, meterReplacementReason: null,
    })
    mockUpdateReturning.mockResolvedValue([{ id: "load-1" }])
    const fd = new FormData()
    fd.set("id", "load-1")
    fd.set("odometerReading", "5000")
    fd.set("meterReplaced", "1")
    fd.set("meterReplacementReason", "Horómetro reiniciado tras cambio de tablero")

    const result = await correctFuelLoadMeterAction({ ok: false, message: "" }, fd)

    expect(result.ok).toBe(true)
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({
      meterReplaced: true,
      meterReplacementReason: "Horómetro reiniciado tras cambio de tablero",
    }))
  })
})

/**
 * Hueco de autorización de costos: `/combustibles/nueva` (hoy `/combustibles/pagos/nueva`)
 * exigía sólo `combustibles:create` y la ficha de la carga sólo `combustibles:view`, pero las
 * dos muestran y editan boleta, IEC, IVA y total. Y las acciones que invocan
 * (crear, editar, registrar, eliminar) sólo comprobaban su permiso propio, así
 * que un rol operativo sin `view_costs` —p. ej. jefe_mantencion, que sí tiene
 * `create`— podía grabar y borrar cifras que «Pagos» le oculta. La
 * frontera es la acción, no la pantalla: cada una exige además el contrato
 * monetario de combustible (`view` + `view_costs`).
 */
describe("acciones de carga — contrato de costos", () => {
  function newLoadForm() {
    const fd = new FormData()
    fd.set("loadDate", "2026-01-15")
    fd.set("serviceType", "TCT")
    fd.set("vehicleId", "v-1")
    fd.set("fuelSupplierId", "s-1")
    fd.set("worksiteId", "ws-1")
    fd.set("product", "PETROLEO DIESEL")
    fd.set("liters", "100")
    fd.set("baseAmount", "1000")
    fd.set("iecFixed", "10")
    fd.set("iecVariable", "8")
    fd.set("iecTotal", "18")
    fd.set("ivaAmount", "190")
    fd.set("totalAmount", "1208")
    return fd
  }

  function editLoadForm() {
    const fd = new FormData()
    for (const [key, value] of Object.entries({
      id: "load-1", loadDate: "2026-01-15", serviceType: "TCT", vehicleId: "v-1", fuelSupplierId: "s-1", worksiteId: "ws-1", product: "PETROLEO DIESEL",
      receiptNumber: "", notes: "", liters: "100", baseAmount: "1000", iecFixed: "0", iecVariable: "0", iecTotal: "0", ivaAmount: "190", totalAmount: "1190",
    })) fd.set(key, value)
    return fd
  }

  const registeredLoad = {
    id: "load-1", worksiteId: "ws-1", vehicleId: "v-1", loadDate: "2026-01-15", statementId: null, status: "registered",
    odometerReading: 12_000, hourMeterReading: null, meterReplaced: false, meterReplacementReason: null,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(noCostsSession)
    mockCanAccessWorksite.mockReturnValue(true)
    mockInsertValues.mockResolvedValue(undefined)
    mockRecordAudit.mockResolvedValue(undefined)
    mockFindLoad.mockResolvedValue(registeredLoad)
  })

  it("crear una carga exige view_costs además de create: sin él no se inserta ni se redirige", async () => {
    const result = await createFuelLoadAction({ ok: false, message: "" }, newLoadForm())

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/Sin permisos/)
    expect(mockInsertValues).not.toHaveBeenCalled()
    expect(mockRecordAudit).not.toHaveBeenCalled()
    expect(mockRedirect).not.toHaveBeenCalled()
  })

  it("editar una carga exige view_costs: no se lee la fila ni se actualiza", async () => {
    const result = await updateFuelLoadAction({ ok: false, message: "" }, editLoadForm())

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/Sin permisos/)
    // El gate corre antes de tocar la base: ni siquiera confirma si la carga existe.
    expect(mockFindLoad).not.toHaveBeenCalled()
    expect(mockUpdateWhere).not.toHaveBeenCalled()
  })

  it("registrar una carga (borrador → registrada) exige view_costs", async () => {
    mockFindLoad.mockResolvedValue({ ...registeredLoad, status: "draft" })

    const result = await registerFuelLoadAction("load-1")

    expect(result.ok).toBe(false)
    expect(mockFindLoad).not.toHaveBeenCalled()
    expect(mockUpdateWhere).not.toHaveBeenCalled()
  })

  it("eliminar una carga exige view_costs además de delete", async () => {
    const result = await deleteFuelLoadAction("load-1")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/Sin permisos/)
    expect(mockFindLoad).not.toHaveBeenCalled()
    expect(mockDeleteWhere).not.toHaveBeenCalled()
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })

  it("ver costos sin el permiso operativo de combustible tampoco alcanza", async () => {
    mockRequirePermission.mockResolvedValue({
      user: { id: "user-4", roles: [], worksiteIds: [], isGlobal: true, permissions: ["combustibles:create", "combustibles:delete", "combustibles:view_costs"] },
    })

    const created = await createFuelLoadAction({ ok: false, message: "" }, newLoadForm())
    const deleted = await deleteFuelLoadAction("load-1")

    expect(created.ok).toBe(false)
    expect(deleted.ok).toBe(false)
    expect(mockInsertValues).not.toHaveBeenCalled()
    expect(mockDeleteWhere).not.toHaveBeenCalled()
  })

  it("cada acción sigue pidiendo su permiso propio, no sólo el de costos", async () => {
    mockRequirePermission.mockRejectedValue(new Error("Forbidden"))

    await createFuelLoadAction({ ok: false, message: "" }, newLoadForm())
    await updateFuelLoadAction({ ok: false, message: "" }, editLoadForm())
    await registerFuelLoadAction("load-1")
    await deleteFuelLoadAction("load-1")

    expect(mockRequirePermission.mock.calls.map((call) => call[0])).toEqual([
      "combustibles:create",
      "combustibles:create",
      "combustibles:create",
      "combustibles:delete",
    ])
  })

  it("corregir la lectura del medidor NO exige costos: no toca ni devuelve montos", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: "load-1" }])
    const fd = new FormData()
    fd.set("id", "load-1")
    fd.set("odometerReading", "5000")
    fd.set("meterReplaced", "1")
    fd.set("meterReplacementReason", "Odómetro reiniciado tras cambio de tablero")

    const result = await correctFuelLoadMeterAction({ ok: false, message: "" }, fd)

    // La ficha de la carga se ofrece sin montos a quien no
    // ve costos; esta corrección es lo único editable ahí.
    expect(result.ok).toBe(true)
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ odometerReading: 5_000 }))
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.not.objectContaining({ totalAmount: expect.anything() }))
  })
})

// Un camino olvidado que cambie `fuel_vehicles.worksite_id` por su cuenta lo frena el trigger diferido
// al confirmar; la acción lo convierte en la regla de negocio, no en «Error al actualizar».
describe("dbErrMsg: faena cambiada sin traslado", () => {
  const USE_TRANSFER = "Para cambiar de faena usa «Trasladar equipos»."

  it("traduce el error del trigger", async () => {
    expect(await dbErrMsg(new Error("FLEET_STAY_INVARIANT: el vehículo veh-1 ..."), "x")).toBe(USE_TRANSFER)
  })

  it("lo reconoce cuando Drizzle lo envuelve en `cause`", async () => {
    const wrapped = new Error("Failed query: update ...", { cause: new Error("FLEET_STAY_INVARIANT: ...") })
    expect(await dbErrMsg(wrapped, "Error al actualizar")).toBe(USE_TRANSFER)
  })

  it("el resto de los errores conserva su fallback", async () => {
    expect(await dbErrMsg(new Error("Failed query: x", { cause: new Error("boom") }), "Error al actualizar")).toBe("Error al actualizar")
  })
})
