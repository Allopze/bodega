/**
 * F35 / D36: la cola de aprobaciones muestra el monto y marca «monto alto» con los tramos que
 * gerencia ya configuró en /admin/parametros/compras (no un umbral nuevo).
 */
import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }))

import {
  approvalFlowPermission,
  highAmountMark,
  itemAmountClp,
  mostRestrictiveHighAmountMark,
  type ApprovalTier,
} from "@/lib/settings/approvals"

function tier(overrides: Partial<ApprovalTier>): ApprovalTier {
  return {
    id: "t-1",
    requestType: "*",
    minAmountClp: 500_000,
    maxAmountClp: 5_000_000,
    requiredPermission: "repuestos:approve",
    active: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("itemAmountClp", () => {
  it("multiplica cantidad por precio estimado y redondea a CLP entero", () => {
    expect(itemAmountClp({ quantity: 10, estimatedUnitPrice: 76_361 })).toBe(763_610)
    expect(itemAmountClp({ quantity: 3, estimatedUnitPrice: 333.33 })).toBe(1_000)
  })

  it("usa la cantidad modificada cuando se aprueba menos de lo pedido", () => {
    expect(itemAmountClp({ quantity: 10, estimatedUnitPrice: 1_000 }, 4)).toBe(4_000)
  })

  it("sin precio estimado no hay monto", () => {
    expect(itemAmountClp({ quantity: 10, estimatedUnitPrice: null })).toBeNull()
  })
})

describe("highAmountMark", () => {
  const permissions = ["approvals:approve"]

  it("marca el monto que cae en un tramo que exige un permiso más allá del flujo", () => {
    const mark = highAmountMark([tier({})], "epp", 763_610, permissions)
    expect(mark).toEqual({ rangeLabel: "$500.000 – $5.000.000", allowed: false })
  })

  it("dice que quien tiene el permiso del tramo sí puede aprobarlo", () => {
    const mark = highAmountMark([tier({})], "epp", 763_610, [...permissions, "repuestos:approve"])
    expect(mark?.allowed).toBe(true)
  })

  it("no marca el monto que no cae en ningún tramo", () => {
    expect(highAmountMark([tier({})], "epp", 100_000, permissions)).toBeNull()
    expect(highAmountMark([tier({})], "epp", 6_000_000, permissions)).toBeNull()
  })

  it("no marca un tramo que exige lo mismo que el flujo: no distingue una compra de otra", () => {
    const sameAsFlow = tier({ requiredPermission: "approvals:approve", minAmountClp: 0 })
    expect(highAmountMark([sameAsFlow], "epp", 763_610, permissions)).toBeNull()
    const quotationFlow = tier({ requiredPermission: "repuestos:approve", requestType: "repuestos" })
    expect(highAmountMark([quotationFlow], "repuestos", 763_610, ["repuestos:approve"])).toBeNull()
  })

  it("sin monto, sin tramos o con el tramo inactivo no marca nada", () => {
    expect(highAmountMark([tier({})], "epp", null, permissions)).toBeNull()
    expect(highAmountMark([], "epp", 763_610, permissions)).toBeNull()
    expect(highAmountMark([tier({ active: false })], "epp", 763_610, permissions)).toBeNull()
  })

  it("un tramo de otro tipo de solicitud no marca", () => {
    expect(highAmountMark([tier({ requestType: "servicios", requiredPermission: "servicios:approve" })], "epp", 763_610, permissions)).toBeNull()
  })
})

describe("approvalFlowPermission", () => {
  it("cada flujo exige su propio permiso", () => {
    expect(approvalFlowPermission("epp")).toBe("approvals:approve")
    expect(approvalFlowPermission("otro")).toBe("approvals:approve")
    expect(approvalFlowPermission("repuestos")).toBe("repuestos:approve")
    expect(approvalFlowPermission("servicios")).toBe("servicios:approve")
  })
})

describe("mostRestrictiveHighAmountMark", () => {
  const ok = { rangeLabel: "$500.000 – $5.000.000", allowed: true }
  const blocked = { rangeLabel: "Más de $5.000.000", allowed: false }

  it("entre varias cotizaciones prefiere la que quien mira no puede aprobar", () => {
    expect(mostRestrictiveHighAmountMark([ok, null, blocked])).toBe(blocked)
    expect(mostRestrictiveHighAmountMark([blocked, ok])).toBe(blocked)
  })

  it("sin ninguna bloqueada devuelve la primera marca, y sin marcas nada", () => {
    expect(mostRestrictiveHighAmountMark([null, ok])).toBe(ok)
    expect(mostRestrictiveHighAmountMark([null, null])).toBeNull()
    expect(mostRestrictiveHighAmountMark([])).toBeNull()
  })
})
