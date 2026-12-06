import { describe, expect, it } from "vitest"
import { addPaymentSchema } from "./validation"

const base = { statementId: "st-1", paymentDate: "2026-12-06", paymentMethod: "transferencia" as const }

/*
 * El monto se guarda en numeric(14,2) y un estado de cuenta puede traer
 * centavos. Redondearlo a pesos dejaba los $0,45 finales impagables: el pago se
 * convertía en 0 y lo rechazaba el CHECK `fuel_payments_amount_positive`.
 */
describe("addPaymentSchema · monto", () => {
  it("conserva los centavos de un saldo", () => {
    expect(addPaymentSchema.parse({ ...base, amount: "0.45" }).amount).toBe(0.45)
    expect(addPaymentSchema.parse({ ...base, amount: "1234567.45" }).amount).toBe(1234567.45)
  })
  it("acepta pesos enteros escritos con decimales", () => {
    expect(addPaymentSchema.parse({ ...base, amount: "1000.00" }).amount).toBe(1000)
  })
  it("redondea al centavo", () => {
    expect(addPaymentSchema.parse({ ...base, amount: "10.456" }).amount).toBe(10.46)
  })
  it("rechaza lo que al centavo queda en cero", () => {
    expect(addPaymentSchema.safeParse({ ...base, amount: "0.004" }).success).toBe(false)
    expect(addPaymentSchema.safeParse({ ...base, amount: "0" }).success).toBe(false)
  })
})
