import { beforeEach, describe, expect, it, vi } from "vitest"

const mockRequirePermission = vi.hoisted(() => vi.fn())
const mockGuardPermission = vi.hoisted(() => vi.fn())
const mockCan = vi.hoisted(() => vi.fn())
const mockIsGlobalRole = vi.hoisted(() => vi.fn())
const mockTransaction = vi.hoisted(() => vi.fn())
const mockPreview = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({
  requirePermission: mockRequirePermission,
  guardPermission: mockGuardPermission,
  can: mockCan,
  isGlobalRole: mockIsGlobalRole,
}))
vi.mock("@/db", () => ({ db: { transaction: mockTransaction } }))
const mockRecordAudit = vi.hoisted(() => vi.fn())
vi.mock("@/lib/audit", () => ({ recordAudit: mockRecordAudit }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/combustibles/statements-preview", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/combustibles/statements-preview")>()),
  previewMonthlyStatement: mockPreview,
}))

const { createMonthlyStatementAction, addPaymentAction, previewMonthlyStatementAction, voidPaymentAction } = await import("./actions-module/statements")

const globalSession = {
  user: {
    id: "finance-user",
    email: "finance@example.test",
    isGlobal: true,
    worksiteIds: [],
    roles: [],
    permissions: ["combustibles:manage_statements", "combustibles:view", "combustibles:view_costs"],
  },
}

function statementForm() {
  const form = new FormData()
  form.set("month", "2026-08")
  form.set("fuelSupplierId", "supplier-1")
  return form
}

function paymentForm() {
  const form = new FormData()
  form.set("statementId", "statement-1")
  form.set("paymentDate", "2026-08-20")
  form.set("amount", "1000")
  return form
}

beforeEach(() => {
  vi.clearAllMocks()
  mockRequirePermission.mockResolvedValue(globalSession)
  // Mismo contrato que `guardPermission` real: sesión o un `{ ok: false, message }` listo para devolver.
  mockGuardPermission.mockImplementation(async (permission: string, operationPathname?: string) => {
    try {
      return { session: await mockRequirePermission(permission, operationPathname), error: null }
    } catch {
      return { session: null, error: { ok: false, message: "No tienes permisos para realizar esta acción" } }
    }
  })
  mockCan.mockReturnValue(true)
  mockIsGlobalRole.mockReturnValue(true)
  mockTransaction.mockResolvedValue({ ok: true, message: "ok" })
})

describe("autorización de estados de cuenta", () => {
  it("creación y pago exigen el permiso explícito de gestión financiera", async () => {
    await createMonthlyStatementAction({ ok: false, message: "" }, statementForm())
    await addPaymentAction({ ok: false, message: "" }, paymentForm())

    expect(mockRequirePermission).toHaveBeenNthCalledWith(1, "combustibles:manage_statements", "/combustibles/pagos")
    expect(mockRequirePermission).toHaveBeenNthCalledWith(2, "combustibles:manage_statements", "/combustibles/pagos")
    expect(mockCan).toHaveBeenNthCalledWith(1, globalSession, "combustibles:view")
    expect(mockCan).toHaveBeenNthCalledWith(2, globalSession, "combustibles:view_costs")
    expect(mockCan).toHaveBeenNthCalledWith(3, globalSession, "combustibles:view")
    expect(mockCan).toHaveBeenNthCalledWith(4, globalSession, "combustibles:view_costs")
    expect(mockTransaction).toHaveBeenCalledTimes(2)
  })

  it("bloquea ambas mutaciones cuando el actor sólo puede leer costos", async () => {
    mockRequirePermission.mockRejectedValue(new Error("forbidden"))

    const create = await createMonthlyStatementAction({ ok: false, message: "" }, statementForm())
    const pay = await addPaymentAction({ ok: false, message: "" }, paymentForm())

    expect(create).toMatchObject({ ok: false })
    expect(pay).toMatchObject({ ok: false })
    expect(mockTransaction).not.toHaveBeenCalled()
  })

  it("bloquea ambas mutaciones si puede gestionar pero no ver costos", async () => {
    mockCan.mockReturnValue(false)

    const create = await createMonthlyStatementAction({ ok: false, message: "" }, statementForm())
    const pay = await addPaymentAction({ ok: false, message: "" }, paymentForm())

    expect(create.message).toMatch(/permisos/i)
    expect(pay.message).toMatch(/permisos/i)
    expect(mockTransaction).not.toHaveBeenCalled()
  })

  it("bloquea ambas mutaciones si tiene costos pero no lectura operacional", async () => {
    mockCan.mockImplementation((_session, permission) => permission === "combustibles:view_costs")

    const create = await createMonthlyStatementAction({ ok: false, message: "" }, statementForm())
    const pay = await addPaymentAction({ ok: false, message: "" }, paymentForm())

    expect(create.message).toMatch(/permisos/i)
    expect(pay.message).toMatch(/permisos/i)
    expect(mockTransaction).not.toHaveBeenCalled()
  })

  it("bloquea ambas mutaciones a un rol scoped aunque conozca los identificadores", async () => {
    mockIsGlobalRole.mockReturnValue(false)

    const create = await createMonthlyStatementAction({ ok: false, message: "" }, statementForm())
    const pay = await addPaymentAction({ ok: false, message: "" }, paymentForm())

    expect(create.message).toMatch(/permisos/i)
    expect(pay.message).toMatch(/permisos/i)
    expect(mockTransaction).not.toHaveBeenCalled()
  })
})

describe("vista previa de un estado de cuenta", () => {
  it("exige el mismo permiso que la acción que confirma y delega en el servicio con la sesión", async () => {
    mockPreview.mockResolvedValue({ loads: 3 })

    const result = await previewMonthlyStatementAction({ month: "2026-08", fuelSupplierId: "supplier-1" })

    expect(mockRequirePermission).toHaveBeenCalledWith("combustibles:manage_statements", "/combustibles/pagos")
    expect(mockPreview).toHaveBeenCalledWith(globalSession, { month: "2026-08", fuelSupplierId: "supplier-1" })
    expect(result).toEqual({ ok: true, data: { preview: { loads: 3 } } })
  })

  it("no consulta nada si falta el permiso, si falta costos o si el rol es acotado", async () => {
    mockRequirePermission.mockRejectedValueOnce(new Error("forbidden"))
    expect(await previewMonthlyStatementAction({ month: "2026-08", fuelSupplierId: "supplier-1" })).toMatchObject({ ok: false })

    mockCan.mockReturnValue(false)
    expect(await previewMonthlyStatementAction({ month: "2026-08", fuelSupplierId: "supplier-1" })).toMatchObject({ ok: false })

    mockCan.mockReturnValue(true)
    mockIsGlobalRole.mockReturnValue(false)
    expect(await previewMonthlyStatementAction({ month: "2026-08", fuelSupplierId: "supplier-1" })).toMatchObject({ ok: false })

    expect(mockPreview).not.toHaveBeenCalled()
  })

  it("rechaza un mes mal formado antes de tocar la base", async () => {
    const result = await previewMonthlyStatementAction({ month: "agosto", fuelSupplierId: "supplier-1" })

    expect(result).toMatchObject({ ok: false })
    expect(mockPreview).not.toHaveBeenCalled()
  })
})

describe("crear un estado de cuenta tras la vista previa", () => {
  const candidateLoads = [
    { id: "l-1", liters: 100, baseAmount: 1000, iecTotal: 100, ivaAmount: 190, totalAmount: 1290 },
  ]
  const insertValues = vi.fn(async () => undefined)

  function runTransactionWith(loads: typeof candidateLoads) {
    const tx = {
      query: { fuelMonthlyStatements: { findFirst: vi.fn(async () => undefined) } },
      select: () => ({ from: () => ({ where: () => ({ for: async () => loads }) }) }),
      insert: () => ({ values: insertValues }),
      update: () => ({ set: () => ({ where: vi.fn(async () => undefined) }) }),
    }
    mockTransaction.mockImplementation(async (callback: (t: typeof tx) => unknown) => callback(tx))
  }

  function confirmedForm(expected: { loads: string; total: string }) {
    const form = statementForm()
    form.set("expectedLoadCount", expected.loads)
    form.set("expectedTotalAmount", expected.total)
    return form
  }

  it("crea el estado de cuenta cuando lo confirmado coincide con lo que hay", async () => {
    runTransactionWith(candidateLoads)

    const result = await createMonthlyStatementAction({ ok: false, message: "" }, confirmedForm({ loads: "1", total: "1290" }))

    expect(result).toMatchObject({ ok: true, message: "Estado de cuenta creado con 1 carga" })
    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({ totalAmount: 1290, totalIec: 100, totalIva: 190 }))
  })

  it("no guarda si las cargas cambiaron desde la vista previa: pide revisarla de nuevo", async () => {
    runTransactionWith(candidateLoads)

    const byCount = await createMonthlyStatementAction({ ok: false, message: "" }, confirmedForm({ loads: "2", total: "1290" }))
    const byTotal = await createMonthlyStatementAction({ ok: false, message: "" }, confirmedForm({ loads: "1", total: "999" }))

    expect(byCount).toMatchObject({ ok: false, message: expect.stringMatching(/cambiaron/i) })
    expect(byTotal).toMatchObject({ ok: false, message: expect.stringMatching(/cambiaron/i) })
    expect(insertValues).not.toHaveBeenCalled()
  })

  it("sin vista previa (otro cliente) sigue creándose como siempre", async () => {
    runTransactionWith(candidateLoads)

    const result = await createMonthlyStatementAction({ ok: false, message: "" }, statementForm())

    expect(result).toMatchObject({ ok: true })
  })
})

/**
 * Anular un pago (UIUX-11) cambia el saldo de un estado de cuenta y no se
 * deshace: la acción exige el mismo permiso y alcance global que registrar el
 * pago, un motivo de 10 caracteres o más, y deja la auditoría con lo anulado
 * dentro de la misma transacción.
 */
describe("anular un pago", () => {
  const REASON = "Pago duplicado por error de digitación"
  const payment = { id: "pay-1", statementId: "statement-1", paymentDate: "2026-08-20", amount: 400, paymentMethod: "transferencia", reference: "TRX-9" }

  /** Un `tx` que responde las lecturas en orden (pago, estado de cuenta, suma) y registra las escrituras. */
  function runVoidWith({ paymentRow = payment as typeof payment | null, statement = { id: "statement-1", status: "paid", totalAmount: 1000 } as Record<string, unknown> | undefined, remainingPaid = 600 } = {}) {
    const reads: unknown[][] = [paymentRow ? [paymentRow] : [], statement ? [statement] : [], [{ paid: remainingPaid }]]
    const writes = { deleted: [] as unknown[], updated: [] as unknown[], forUpdate: 0 }
    const chain = (rows: unknown[]) => {
      const promise = Promise.resolve(rows)
      return { from: () => ({ where: () => Object.assign(promise, { for: (mode: string) => { if (mode === "update") writes.forUpdate += 1; return promise } }) }) }
    }
    const tx = {
      select: () => chain(reads.shift() ?? []),
      delete: () => ({ where: () => ({ returning: async () => { writes.deleted.push(payment.id); return [{ id: payment.id }] } }) }),
      update: () => ({ set: (values: unknown) => ({ where: async () => { writes.updated.push(values) } }) }),
    }
    mockTransaction.mockImplementation(async (callback: (t: typeof tx) => unknown) => callback(tx))
    return { tx, writes }
  }

  it("sin el permiso de gestión, sin costos o con rol acotado no toca la base", async () => {
    mockRequirePermission.mockRejectedValueOnce(new Error("forbidden"))
    expect(await voidPaymentAction("pay-1", REASON)).toMatchObject({ ok: false })

    mockCan.mockReturnValueOnce(true).mockReturnValueOnce(false)
    expect(await voidPaymentAction("pay-1", REASON)).toMatchObject({ ok: false, message: expect.stringMatching(/permisos/i) })

    mockIsGlobalRole.mockReturnValueOnce(false)
    expect(await voidPaymentAction("pay-1", REASON)).toMatchObject({ ok: false, message: expect.stringMatching(/permisos/i) })

    expect(mockRequirePermission).toHaveBeenCalledWith("combustibles:manage_statements", "/combustibles/pagos")
    expect(mockTransaction).not.toHaveBeenCalled()
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })

  it.each([
    ["sin motivo", ""],
    ["con un motivo de menos de 10 caracteres", "  error  "],
    ["con un motivo sobre el tope", "x".repeat(1001)],
  ])("rechaza %s con el error en el campo y sin tocar la base", async (_case, reason) => {
    const result = await voidPaymentAction("pay-1", reason)

    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.reason?.[0]).toBeTruthy()
    expect(mockTransaction).not.toHaveBeenCalled()
  })

  it("borra el pago, recalcula el saldo con el estado bloqueado y audita lo anulado en la misma transacción", async () => {
    const { tx, writes } = runVoidWith()

    const result = await voidPaymentAction("pay-1", `  ${REASON}  `)

    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("anulado") })
    expect(writes.forUpdate).toBe(1)
    expect(writes.deleted).toEqual(["pay-1"])
    expect(writes.updated).toEqual([expect.objectContaining({ paidAmount: 600, status: "partial" })])
    expect(mockRecordAudit).toHaveBeenCalledTimes(1)
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      userId: "finance-user",
      action: "cancel",
      entityType: "fuel_payment",
      entityId: "pay-1",
      oldState: expect.objectContaining({ statementId: "statement-1", amount: 400, reference: "TRX-9" }),
      newState: { statementId: "statement-1", paidAmount: 600, status: "partial" },
      reason: REASON,
    }), tx)
  })

  it("si era el único pago, el estado de cuenta vuelve a abierto", async () => {
    const { writes } = runVoidWith({ remainingPaid: 0 })

    expect(await voidPaymentAction("pay-1", REASON)).toMatchObject({ ok: true })
    expect(writes.updated).toEqual([expect.objectContaining({ paidAmount: 0, status: "open" })])
  })

  it("no anula un pago de un estado de cuenta anulado ni uno que ya no existe, y no audita", async () => {
    let run = runVoidWith({ statement: { id: "statement-1", status: "cancelled", totalAmount: 1000 } })
    expect(await voidPaymentAction("pay-1", REASON)).toMatchObject({ ok: false, message: expect.stringMatching(/anulado/) })
    expect(run.writes.deleted).toEqual([])

    run = runVoidWith({ paymentRow: null })
    expect(await voidPaymentAction("pay-1", REASON)).toMatchObject({ ok: false, message: expect.stringMatching(/ya no existe/) })
    expect(run.writes.deleted).toEqual([])
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })
})
