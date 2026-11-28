import { describe, it, expect, vi, beforeEach } from "vitest"
import ExcelJS from "exceljs"

const mockRequirePermission = vi.fn()
const mockIsGlobalRole = vi.fn()
const mockFindManyWorksites = vi.fn()
const mockFindManyFuelSuppliers = vi.fn()
const mockFindManyFuelVehicles = vi.fn()
const mockTransaction = vi.fn()
const mockRecordAudit = vi.fn()
const mockMkdirp = vi.fn()
const mockWriteBuffer = vi.fn()
const mockRemoveFile = vi.fn()
const mockProjectOperationRecords = vi.fn()

vi.mock("@/lib/auth/can", () => ({ requirePermission: (...a: unknown[]) => mockRequirePermission(...a) }))
vi.mock("@/lib/auth/scope", () => ({ isGlobalRole: (...a: unknown[]) => mockIsGlobalRole(...a) }))
vi.mock("@/lib/id", () => ({ nanoid: () => "batch-new" }))
vi.mock("@/lib/audit", () => ({ recordAudit: (...a: unknown[]) => mockRecordAudit(...a) }))
vi.mock("@/lib/storage/helpers", () => ({
  mkdirp: (...a: unknown[]) => mockMkdirp(...a),
  writeBuffer: (...a: unknown[]) => mockWriteBuffer(...a),
  removeFile: (...a: unknown[]) => mockRemoveFile(...a),
}))
vi.mock("@/lib/combustibles/control/projection", () => ({
  projectOperationRecords: (...a: unknown[]) => mockProjectOperationRecords(...a),
  removeProjectionsForOperationBatch: vi.fn(),
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/db", () => ({
  db: {
    query: {
      worksites: { findMany: (...a: unknown[]) => mockFindManyWorksites(...a) },
      fuelSuppliers: { findMany: (...a: unknown[]) => mockFindManyFuelSuppliers(...a) },
      fuelVehicles: { findMany: (...a: unknown[]) => mockFindManyFuelVehicles(...a) },
    },
    transaction: (...a: unknown[]) => mockTransaction(...a),
  },
}))

const { confirmOperationsImportAction } = await import("../actions-operaciones")

const session = { user: { id: "user-1", email: "u@test.cl", isGlobal: true, worksiteIds: [] as string[], permissions: ["combustibles:import"] } }

async function makeXlsxFile(rows: Record<string, unknown>[], name = "operaciones.xlsx") {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet("Log")
  const headers = Object.keys(rows[0] ?? {})
  sheet.addRow(headers)
  for (const row of rows) sheet.addRow(headers.map((h) => row[h] ?? null))
  const buffer = await workbook.xlsx.writeBuffer()
  return new File([buffer as unknown as BlobPart], name, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
}

function makeFormData(file: File, overrides: Record<string, string> = {}) {
  const fd = new FormData()
  fd.set("file", file)
  if (overrides.confirmDuplicates) fd.set("confirmDuplicates", overrides.confirmDuplicates)
  if (overrides.autoCreateVehicles) fd.set("autoCreateVehicles", overrides.autoCreateVehicles)
  return fd
}

// Sin "Hora Carga": el parser sólo la reconoce cuando la celda es un valor
// Date de Excel (`rawHora instanceof Date`), no un string plano — con un
// string queda `null`, así que se omite para no desalinear operationRowKey.
const validRows = [
  { "Patente": "ABCD12", "Fecha": "2026-06-01", "LT": 50 },
]

function makeTx() {
  const insertedRows: Array<{ table: string; values: unknown }> = []
  const tx = {
    execute: vi.fn().mockResolvedValue(undefined),
    query: {
      fuelOperationBatches: { findFirst: vi.fn().mockResolvedValue(undefined) },
    },
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        // C8: la acción relee los ids persistidos para contar los que el
        // `on conflict do nothing` descartó. Se devuelven los ids reales de las
        // filas que el mock de insert recibió, para que la proyección las vea.
        where: vi.fn(async () => insertedRows.flatMap((row) =>
          (Array.isArray(row.values) ? row.values : [row.values]).map((value) => ({ id: (value as { id: string }).id })),
        )),
        innerJoin: vi.fn(() => ({
          where: vi.fn().mockResolvedValue([]),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn((vals: unknown) => {
        insertedRows.push({ table: "?", values: vals })
        // C8: las operaciones se insertan con `on conflict do nothing` y el
        // llamador cuenta las filas devueltas para distinguir duplicados.
        const promise = Promise.resolve() as Promise<void> & {
          onConflictDoNothing?: () => { returning: () => Promise<Array<{ id: string }>> }
        }
        promise.onConflictDoNothing = () => ({
          returning: async () => (Array.isArray(vals) ? vals : [vals]).map((value, index) => ({
            id: (value as { id?: string }).id ?? `inserted-${index}`,
          })),
        })
        return promise
      }),
    })),
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) })) })),
    _insertedRows: insertedRows,
  }
  return tx
}

describe("confirmOperationsImportAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue(session)
    mockIsGlobalRole.mockReturnValue(true)
    mockFindManyWorksites.mockResolvedValue([])
    mockFindManyFuelSuppliers.mockResolvedValue([])
    mockProjectOperationRecords.mockResolvedValue({ projected: 0, skipped: [], vehicleIds: [], resetLoadIds: [] })
    mockFindManyFuelVehicles.mockResolvedValue([{ id: "veh-1", plate: "ABCD12", code: null, type: "camion", brand: null, model: null, year: null }])
  })

  it("imports valid rows, audits within the transaction and writes the file", async () => {
    const tx = makeTx()
    mockTransaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx))

    const file = await makeXlsxFile(validRows)
    const res = await confirmOperationsImportAction(makeFormData(file))

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.imported).toBe(1)
    expect(res.data.duplicateRows).toBe(0)
    expect(res.data.batchId).toBe("batch-new")
    expect(mockWriteBuffer).toHaveBeenCalledOnce()
    expect(mockRecordAudit).toHaveBeenCalledOnce()
    expect(mockRecordAudit.mock.calls[0]![0]).toMatchObject({ action: "create", entityType: "fuel_operation_batch" })
    expect(mockRecordAudit.mock.calls[0]![1]).toBe(tx)
    expect(mockRemoveFile).not.toHaveBeenCalled()
    // Cada carga importada entra a la serie canónica en la misma transacción.
    expect(mockProjectOperationRecords).toHaveBeenCalledOnce()
    expect(mockProjectOperationRecords.mock.calls[0]![0]).toBe(tx)
    expect(mockProjectOperationRecords.mock.calls[0]![1]).toHaveLength(1)
  })

  // CMB-13: completar un equipo desde la planilla es un cambio de maestro y deja rastro en la misma transacción.
  it("audita con la transacción el equipo que completa (marca, modelo) y el que crea", async () => {
    const tx = makeTx()
    mockTransaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx))
    mockFindManyWorksites.mockResolvedValue([{ id: "ws-1", name: "Faena Uno" }])

    const file = await makeXlsxFile([
      { "Patente": "ABCD12", "Fecha": "2026-06-01", "LT": 50, "Marca": "VOLVO", "Modelo": "FH", "Tipo": null, "Faena": null },
      { "Patente": "NEWW99", "Fecha": "2026-06-01", "LT": 40, "Marca": "SCANIA", "Modelo": null, "Tipo": "camion", "Faena": "Faena Uno" },
    ])
    const fd = makeFormData(file, { autoCreateVehicles: "true" })
    const res = await confirmOperationsImportAction(fd)

    expect(res.ok).toBe(true)
    const vehicleAudits = mockRecordAudit.mock.calls.filter(([params]) => (params as { entityType: string }).entityType === "fuel_vehicle")
    expect(vehicleAudits.map(([params]) => (params as { action: string }).action).sort()).toEqual(["create", "update"])
    expect(vehicleAudits.every(([, client]) => client === tx)).toBe(true)
    expect(vehicleAudits.find(([params]) => (params as { action: string }).action === "update")![0]).toMatchObject({
      entityId: "veh-1", newState: { brand: "VOLVO", model: "FH" },
    })
  })

  const rejectionRowsOf = (tx: ReturnType<typeof makeTx>) =>
    tx._insertedRows.flatMap((entry) => Array.isArray(entry.values) ? entry.values : [entry.values])
      .filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null && (row as { batchKind?: string }).batchKind === "operations")

  it("rechaza con motivo las fechas de relleno y los litros en cero, y persiste cada rechazo con su fila original", async () => {
    const tx = makeTx()
    mockTransaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx))

    const file = await makeXlsxFile([
      { "Patente": "ABCD12", "Fecha": "2026-06-01", "LT": 50 },
      { "Patente": "ABCD12", "Fecha": "1899-12-30", "LT": 40 },
      { "Patente": "ABCD12", "Fecha": "2026-06-02", "LT": 0 },
    ])
    const res = await confirmOperationsImportAction(makeFormData(file))

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.imported).toBe(1)
    expect(res.data.rejected).toBe(2)
    expect(res.data.errors.map((e) => e.field).sort()).toEqual(["Fecha", "LT"])
    // Al cliente no viaja la fila original: puede pesar mucho en 8.000 filas.
    expect(res.data.errors[0]).not.toHaveProperty("rawRow")

    const rejections = rejectionRowsOf(tx)
    expect(rejections).toHaveLength(2)
    expect(rejections).toEqual(expect.arrayContaining([
      expect.objectContaining({ batchId: "batch-new", batchKind: "operations", rowIndex: 3, field: "Fecha", message: expect.stringContaining("relleno") }),
      expect.objectContaining({ batchKind: "operations", rowIndex: 4, field: "LT", message: expect.stringContaining("mayores que cero"), rawRow: expect.objectContaining({ Patente: "ABCD12" }) }),
    ]))
    expect(mockRecordAudit.mock.calls[0]![0]).toMatchObject({ newState: expect.objectContaining({ filasRechazadas: 2, rechazadasEnArchivo: 2 }) })
  })

  it("guarda también las filas que la proyección no pudo convertir en carga", async () => {
    const tx = makeTx()
    mockTransaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx))
    mockProjectOperationRecords.mockImplementation(async (_tx: unknown, ids: string[]) => ({
      projected: 0,
      skipped: [{ recordId: ids[0], reason: "La carga no tiene faena reconocida" }],
      vehicleIds: [],
      resetLoadIds: [],
    }))

    const res = await confirmOperationsImportAction(makeFormData(await makeXlsxFile(validRows)))

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.rejected).toBe(1)
    expect(rejectionRowsOf(tx)).toEqual([expect.objectContaining({ rowIndex: 2, field: null, message: "La carga no tiene faena reconocida" })])
  })

  // CO-026: el recheck de duplicado por hash de archivo se movió DENTRO de la
  // transacción, bajo el lock — antes corría antes de escribir el archivo y
  // sin protección de carrera.
  it("rejects a duplicate file hash under the lock and compensates the written file", async () => {
    const tx = makeTx()
    tx.query.fuelOperationBatches.findFirst.mockResolvedValueOnce({ id: "batch-existing" })
    mockTransaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx))

    const file = await makeXlsxFile(validRows)
    const res = await confirmOperationsImportAction(makeFormData(file))

    expect(res.ok).toBe(false)
    if (res.ok) return
    expect(res.message).toMatch(/ya fue importado/)
    expect(tx.insert).not.toHaveBeenCalled()
    expect(mockRemoveFile).toHaveBeenCalledOnce()
  })

  // Dedupe secundario por fila (operationRowKey): antes corría fuera de la
  // transacción; ahora se recalcula bajo el mismo lock que el resto (CO-026).
  it("excludes rows that already exist as a real operation record", async () => {
    const tx = makeTx()
    tx.select.mockReturnValue({
      from: vi.fn(() => ({
        // La relectura de ids persistidos no se usa en este caso; el dedupe
        // existente se resuelve por el innerJoin de abajo.
        where: vi.fn().mockResolvedValue([]),
        innerJoin: vi.fn(() => ({
          where: vi.fn().mockResolvedValue([
            { plate: "ABCD12", fecha: "2026-06-01", horaCarga: null, liters: 50, horometro: null },
          ]),
        })),
      })),
    })
    mockTransaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(tx))

    const file = await makeXlsxFile(validRows)
    const res = await confirmOperationsImportAction(makeFormData(file))

    expect(res.ok).toBe(false)
    if (res.ok) return
    expect(res.message).toMatch(/ya estaban importadas/)
    expect(tx.insert).not.toHaveBeenCalled()
    expect(mockRemoveFile).toHaveBeenCalledOnce()
  })

  it("rejects a non-.xlsx file before touching the database", async () => {
    const file = new File(["hola"], "operaciones.csv", { type: "text/csv" })
    const res = await confirmOperationsImportAction(makeFormData(file))
    expect(res.ok).toBe(false)
    if (res.ok) return
    expect(res.message).toMatch(/\.xlsx/)
    expect(mockTransaction).not.toHaveBeenCalled()
  })

  it("requires a global role", async () => {
    mockIsGlobalRole.mockReturnValue(false)
    const file = await makeXlsxFile(validRows)
    const res = await confirmOperationsImportAction(makeFormData(file))
    expect(res.ok).toBe(false)
    if (res.ok) return
    expect(res.message).toMatch(/global/)
  })
})
