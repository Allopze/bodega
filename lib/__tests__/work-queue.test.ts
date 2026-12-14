/**
 * Unit tests for work-queue pure functions.
 */

import { describe, it, expect } from "vitest"

import {
  buildRequestProgress,
  buildOcProgress,
  requestStatusLabel,
  itemStatusLabel,
  itemStageLabel,
  requestNextAction,
  PURCHASE_ITEM_STATUSES,
  RECEIVE_ITEM_STATUSES,
  OFFICE_RECEIVABLE_STATUSES,
  FAENA_RECEIVABLE_STATUSES,
  DIRECT_FAENA_RECEIVABLE_STATUSES,
  RECEIVABLE_ORDER_STATUSES,
  orderAwaitsOfficeArrival,
  orderAwaitsReception,
  orderRegistrableReception,
  COMPLETED_RECEIPT_ORDER_STATUSES,
} from "@/lib/work-queue"
import type { OcProgressItem } from "@/lib/work-queue"
import { formatStageNote } from "@/lib/work-queue-labels"

// Estas etiquetas ahora leen del vocabulario canónico de StateBadge
// (components/states/state-badge.tsx) — deben coincidir siempre con el badge.
describe("requestStatusLabel", () => {
  it("returns correct labels", () => {
    expect(requestStatusLabel("draft")).toBe("Borrador")
    expect(requestStatusLabel("submitted")).toBe("Enviada")
    expect(requestStatusLabel("approved")).toBe("Aprobada")
    expect(requestStatusLabel("cancelled")).toBe("Cancelada")
    expect(requestStatusLabel("unknown")).toBe("unknown")
  })
})

describe("itemStatusLabel", () => {
  it("returns correct labels", () => {
    expect(itemStatusLabel("draft")).toBe("Borrador")
    expect(itemStatusLabel("requested")).toBe("Solicitado")
    expect(itemStatusLabel("received")).toBe("Recibido")
    expect(itemStatusLabel("delivered")).toBe("Entregado")
    expect(itemStatusLabel("unknown")).toBe("unknown")
  })
})

describe("itemStageLabel", () => {
  it("maps status to correct stage", () => {
    expect(itemStageLabel("draft")).toBe("Solicitado")
    expect(itemStageLabel("requested")).toBe("Aprobación")
    expect(itemStageLabel("approved")).toBe("Compra")
    expect(itemStageLabel("pending_purchase")).toBe("Compra")
    expect(itemStageLabel("in_purchase_order")).toBe("Compra")
    expect(itemStageLabel("received")).toBe("Recepción")
    expect(itemStageLabel("delivered")).toBe("Entrega")
    expect(itemStageLabel("unknown")).toBe("Solicitado")
  })
})

describe("requestNextAction", () => {
  it("cancelled request", () => {
    expect(requestNextAction("cancelled", ["draft"])).toContain("cancelada")
  })

  it("no items", () => {
    expect(requestNextAction("draft", [])).toContain("Agrega ítems")
  })

  it("all delivered", () => {
    expect(requestNextAction("closed", ["delivered", "delivered"])).toContain("entregado")
  })

  it("all rejected", () => {
    expect(requestNextAction("closed", ["rejected", "rejected"])).toContain("sin ítems aprobados")
  })

  it("has draft items", () => {
    expect(requestNextAction("draft", ["draft", "requested"])).toContain("Adjunta las cotizaciones")
  })

  it("has requested items (needs approval)", () => {
    expect(requestNextAction("submitted", ["requested"])).toBe("Falta aprobar 1 ítem.")
    expect(requestNextAction("submitted", ["requested", "requested", "approved"])).toBe("Falta aprobar 2 ítems.")
    expect(requestNextAction("submitted", ["requested"])).not.toMatch(/debe|Compras|Aprobación/)
  })

  it("has approved items (needs purchase)", () => {
    expect(requestNextAction("approved", ["approved"])).toBe("Falta crear la orden de compra (OC).")
  })

  it("has in_purchase_order items", () => {
    expect(requestNextAction("in_purchasing", ["in_purchase_order"])).toBe("Falta emitir la orden de compra (OC).")
  })

  it("has purchased items (needs receipt)", () => {
    expect(requestNextAction("in_purchasing", ["purchased"])).toContain("Falta que lleguen")
  })

  it("does not require worker delivery to complete a fully received acquisition", () => {
    expect(requestNextAction("in_purchasing", ["received"])).toBe("La adquisición ya fue recibida en faena.")
  })

  it("closed request with received items has no pending action", () => {
    expect(requestNextAction("closed", ["received"])).toContain("Adquisición cerrada")
  })

  it("closed request with all delivered items", () => {
    // "delivered" hits the delivered branch first, not the closed branch
    expect(requestNextAction("closed", ["delivered"])).toContain("entregado")
  })

  it("closed request with no active items", () => {
    // "cancelled" status short-circuits before any item branch is even inspected
    expect(requestNextAction("cancelled", ["pending_purchase"])).toContain("cancelada")
  })

  it("fallback for unknown status", () => {
    // Use a status that doesn't match any specific branch to reach the fallback
    expect(requestNextAction("in_review", [])).toContain("Agrega")
  })
})

describe("buildOcProgress", () => {
  const item = (quantityReceived: number): OcProgressItem => ({
    id: "i-1", productName: "Guante", quantity: 12, unitOfMeasure: "par", quantityReceived,
  })

  it("returns null for cancelled orders (no stepper)", () => {
    expect(buildOcProgress("cancelled", [item(0)])).toBeNull()
  })

  it("keeps a draft order in Compra with Solicitado+Aprobación done", () => {
    const progress = buildOcProgress("draft", [item(0)])
    expect(progress?.currentStage).toBe("Compra")
    expect(progress?.completedStages).toEqual(["Solicitado", "Aprobación"])
  })

  it("marks purchase complete and reception current once the OC is sent", () => {
    const progress = buildOcProgress("sent", [item(0)])

    expect(progress?.currentStage).toBe("Recepción")
    expect(progress?.completedStages).toEqual(["Solicitado", "Aprobación", "Compra"])
    expect(progress?.nextAction).toContain("Registra la recepción")
  })

  it("maps reception statuses to Recepción", () => {
    for (const status of ["partially_office_received", "office_received", "partially_received", "received", "closed"]) {
      expect(buildOcProgress(status, [item(0)])?.currentStage).toBe("Recepción")
    }
  })

  it("marks Recepción as completed once the order has no pending balance", () => {
    for (const status of ["partially_office_received", "office_received", "partially_received"]) {
      expect(buildOcProgress(status, [item(0)])?.completedStages).not.toContain("Recepción")
    }
    for (const status of ["received", "closed"]) {
      expect(buildOcProgress(status, [item(12)])?.completedStages).toContain("Recepción")
    }
  })

  it("labels item status by received vs ordered quantity", () => {
    expect(buildOcProgress("sent", [item(0)])?.items[0]?.statusLabel).toBe("Pendiente de recepción")
    expect(buildOcProgress("partially_received", [item(6)])?.items[0]?.statusLabel).toBe("Recibido parcial")
    expect(buildOcProgress("received", [item(12)])?.items[0]?.statusLabel).toBe("Recibido")
  })

  // ADQ-07: un ítem de una OC aún en Borrador decía "Pendiente recepción".
  it("labels the items of an unsent order as pending emission, not pending receipt", () => {
    expect(buildOcProgress("draft", [item(0)])?.items[0]?.statusLabel).toBe("OC por emitir")
    expect(buildOcProgress("sent", [item(0)])?.items[0]?.statusLabel).toBe("Pendiente de recepción")
  })

  // ADQ-04: con la GDI ya despachada el texto seguía pidiendo despachar.
  it("next step follows the live dispatch guide instead of asking to dispatch again", () => {
    const sinGuia = buildOcProgress("office_received", [item(0)])
    expect(sinGuia?.nextAction).toBe("Despacha los ítems a faena para completar la recepción.")

    for (const audience of ["compras", "recepcion"] as const) {
      const despachada = buildOcProgress("office_received", [item(0)], audience, { activeGuideStatus: "dispatched" })
      expect(despachada?.nextAction).toContain("confirmar la llegada a faena")
      expect(despachada?.nextAction).not.toMatch(/Despacha los ítems/)
      const borrador = buildOcProgress("office_received", [item(0)], audience, { activeGuideStatus: "draft" })
      expect(borrador?.nextAction).toContain("Completa el despacho")
    }
  })

  it("preserves the selected product attributes in the shared progress item", () => {
    const itemWithAttributes = {
      ...item(12),
      attributes: [
        { name: "Talla", value: "M" },
        { name: "Color", value: "Azul" },
      ],
    }

    const progress = buildOcProgress("received", [itemWithAttributes])

    expect(progress?.items[0]?.attributes).toEqual(itemWithAttributes.attributes)
  })

  it("asks for the invoice before closing a received order that has none", () => {
    const pending = buildOcProgress("received", [item(12)], "compras", { invoicePending: true })
    expect(pending?.nextAction).toBe("Adjunta la factura y luego cierra la orden.")

    const reconciled = buildOcProgress("received", [item(12)], "compras")
    expect(reconciled?.nextAction).toContain("Ciérrala")
  })

  it("keeps reception as the next step while there is a balance to receive", () => {
    const progress = buildOcProgress("partially_received", [item(6)], "compras", { invoicePending: true })
    expect(progress?.nextAction).toContain("recepción del saldo pendiente")
  })

  it("never asks the receiving audience for the invoice", () => {
    const progress = buildOcProgress("received", [item(12)], "recepcion", { invoicePending: true })
    expect(progress?.nextAction).toBe("Orden recibida completamente.")
  })
})

describe("buildRequestProgress — desde cuándo y llegada estimada (F42)", () => {
  const item = (id: string, status: string, extra: { statusSince?: string | null; estimatedArrival?: string | null } = {}) =>
    ({ id, productName: id, status, quantity: 1, unitOfMeasure: "unidad", ...extra })

  it("la etapa se mide con el ítem que más espera dentro de ella (la fecha más antigua)", () => {
    const result = buildRequestProgress("approved", [
      item("a", "approved", { statusSince: "2026-12-08" }),
      item("b", "pending_purchase", { statusSince: "2026-12-05" }),
      // Un ítem de una etapa posterior no frena la actual.
      item("c", "purchased", { statusSince: "2026-12-01" }),
    ])
    expect(result.currentStage).toBe("Compra")
    expect(result.stageSince).toBe("2026-12-05")
  })

  it("en Recepción, un ítem ya recibido no adelanta el «desde» de los que siguen esperando", () => {
    const result = buildRequestProgress("in_purchasing", [
      item("a", "received", { statusSince: "2026-12-01" }),
      item("b", "purchased", { statusSince: "2026-12-07" }),
    ])
    expect(result.currentStage).toBe("Recepción")
    expect(result.stageSince).toBe("2026-12-07")
  })

  it("anuncia la llegada estimada más tardía de lo que está en compra o en camino", () => {
    const result = buildRequestProgress("in_purchasing", [
      item("a", "in_purchase_order", { statusSince: "2026-12-05", estimatedArrival: "2026-12-14" }),
      item("b", "in_purchase_order", { statusSince: "2026-12-06", estimatedArrival: "2026-12-22" }),
    ])
    expect(result.estimatedArrival).toBe("2026-12-22")
    expect(result.items.map((i) => i.estimatedArrival)).toEqual(["2026-12-14", "2026-12-22"])
  })

  it("sin llegada estimada mientras el ítem sigue en aprobación", () => {
    const result = buildRequestProgress("submitted", [
      item("a", "requested", { statusSince: "2026-12-05", estimatedArrival: "2026-12-22" }),
    ])
    expect(result.stageSince).toBe("2026-12-05")
    expect(result.estimatedArrival).toBeNull()
  })

  it("no inventa fechas sin dato, ni en borrador, ni con la solicitud cerrada", () => {
    expect(buildRequestProgress("approved", [item("a", "approved")]).stageSince).toBeNull()
    expect(buildRequestProgress("draft", [item("a", "draft", { statusSince: "2026-12-05" })]).stageSince).toBeNull()
    const closed = buildRequestProgress("closed", [item("a", "delivered", { statusSince: "2026-12-05" })])
    expect(closed.stageSince).toBeNull()
    expect(closed.estimatedArrival).toBeNull()
  })
})

describe("formatStageNote", () => {
  it("escribe la nota larga y la corta", () => {
    expect(formatStageNote("2026-12-05", "2026-12-14")).toBe("En esta etapa desde el 05-12-2026 · llegada estimada 14-12-2026")
    expect(formatStageNote("2026-12-05", "2026-12-14", "short")).toBe("Desde 05-12 · llega 14-12")
    expect(formatStageNote("2026-12-05", null)).toBe("En esta etapa desde el 05-12-2026")
    expect(formatStageNote(null, "2026-12-14", "short")).toBe("llega 14-12")
    expect(formatStageNote(null, null)).toBeNull()
  })
})

describe("buildRequestProgress", () => {
  it("returns Solicitado stage for draft", () => {
    const result = buildRequestProgress("draft", [])
    expect(result.currentStage).toBe("Solicitado")
    expect(result.completedStages).toEqual([])
  })

  it("returns correct stage for submitted with requested items", () => {
    const result = buildRequestProgress("submitted", [
      { id: "1", productName: "Casco", status: "requested", quantity: 5, unitOfMeasure: "unidad" },
    ])
    expect(result.currentStage).toBe("Aprobación")
    expect(result.completedStages).toContain("Solicitado")
  })

  it("marks purchase complete and reception current while purchased items await receipt", () => {
    const result = buildRequestProgress("approved", [
      { id: "1", productName: "Casco", status: "purchased", quantity: 5, unitOfMeasure: "unidad" },
    ])

    expect(result.currentStage).toBe("Recepción")
    expect(result.completedStages).toEqual(["Solicitado", "Aprobación", "Compra"])
    expect(result.nextAction).toBe("Falta que lleguen los ítems del proveedor.")
  })

  it("does not let a rejected item hold back another item waiting for receipt", () => {
    const result = buildRequestProgress("in_purchasing", [
      { id: "rejected", productName: "Casco", status: "rejected", quantity: 1, unitOfMeasure: "unidad" },
      { id: "purchased", productName: "Guantes", status: "purchased", quantity: 5, unitOfMeasure: "par" },
    ])

    expect(result.currentStage).toBe("Recepción")
    expect(result.completedStages).toEqual(["Solicitado", "Aprobación", "Compra"])
    expect(result.nextAction).toBe("Falta que lleguen los ítems del proveedor.")
  })

  it("keeps a closed request with only rejected items at the approval stage", () => {
    const result = buildRequestProgress("closed", [
      { id: "rejected", productName: "Casco", status: "rejected", quantity: 1, unitOfMeasure: "unidad" },
    ])

    expect(result.currentStage).toBe("Aprobación")
    expect(result.completedStages).toEqual(["Solicitado", "Aprobación"])
  })

  it("marks reception complete for a closed request with received and rejected items", () => {
    const result = buildRequestProgress("closed", [
      { id: "received", productName: "Guantes", status: "received", quantity: 5, unitOfMeasure: "par" },
      { id: "rejected", productName: "Casco", status: "rejected", quantity: 1, unitOfMeasure: "unidad" },
    ])

    expect(result.currentStage).toBe("Recepción")
    expect(result.completedStages).toEqual(["Solicitado", "Aprobación", "Compra", "Recepción"])
    expect(result.nextAction).toContain("Adquisición cerrada")
  })

  it("returns Entrega stage for closed request", () => {
    const result = buildRequestProgress("closed", [
      { id: "1", productName: "Casco", status: "delivered", quantity: 5, unitOfMeasure: "unidad" },
    ])
    expect(result.currentStage).toBe("Entrega")
    expect(result.completedStages).toContain("Recepción")
  })

  it("marks receipt as complete when a closed request has received items", () => {
    const result = buildRequestProgress("closed", [
      { id: "1", productName: "Casco", status: "received", quantity: 5, unitOfMeasure: "unidad" },
    ])
    expect(result.currentStage).toBe("Recepción")
    expect(result.completedStages).toContain("Recepción")
    expect(result.nextAction).toContain("Adquisición cerrada")
  })

  it("formats items with correct labels", () => {
    const result = buildRequestProgress("submitted", [
      { id: "1", productName: "Casco", status: "requested", quantity: 10, unitOfMeasure: "unidad" },
    ])
    const item = result.items[0]!
    expect(item.quantityLabel).toContain("10")
    expect(item.statusLabel).toBe("Solicitado")
  })

  it("preserves selected attributes for request progress items", () => {
    const itemWithAttributes = {
      id: "1",
      productName: "Guante",
      status: "requested",
      quantity: 10,
      unitOfMeasure: "par",
      attributes: [{ name: "Talla", value: "L" }],
    }

    const result = buildRequestProgress("submitted", [itemWithAttributes])

    expect(result.items[0]?.attributes).toEqual(itemWithAttributes.attributes)
  })
})

// El CTA de la solicitud enlaza a /recepcion/nueva sólo si la OC está en esta
// unión; si divergiera de los sets por etapa, ofrecería un enlace que el
// destino rechaza (o la lista escondería una OC que sí es recibible).
describe("RECEIVABLE_ORDER_STATUSES", () => {
  it("es exactamente la unión de los estados recibibles por etapa", () => {
    const union = new Set([
      ...OFFICE_RECEIVABLE_STATUSES,
      ...FAENA_RECEIVABLE_STATUSES,
      ...DIRECT_FAENA_RECEIVABLE_STATUSES,
    ])
    expect(new Set(RECEIVABLE_ORDER_STATUSES)).toEqual(union)
  })

  it("no se solapa con los estados de OC ya cerrados para recepción", () => {
    for (const closed of ["draft", "received", "closed", "cancelled"]) {
      expect(RECEIVABLE_ORDER_STATUSES).not.toContain(closed)
    }
  })
})

describe("COMPLETED_RECEIPT_ORDER_STATUSES", () => {
  it("separa las OC con recepción finalizada de Compras y de la bandeja activa", () => {
    expect(COMPLETED_RECEIPT_ORDER_STATUSES).toEqual(["received", "closed"])
    for (const status of COMPLETED_RECEIPT_ORDER_STATUSES) {
      expect(RECEIVABLE_ORDER_STATUSES).not.toContain(status)
    }
  })
})

// Un ítem en estos estados espera llegada: es el par de item de una OC
// recibible, y lo que dispara el CTA "Registrar recepción".
describe("RECEIVE_ITEM_STATUSES", () => {
  it("cubre los estados de ítem cuya etapa es Recepción o previa a ella", () => {
    for (const status of RECEIVE_ITEM_STATUSES) {
      expect(["Compra", "Recepción"]).toContain(itemStageLabel(status))
    }
  })

  it("no se solapa con los estados que ya sólo admiten compra", () => {
    for (const status of RECEIVE_ITEM_STATUSES) {
      expect(PURCHASE_ITEM_STATUSES.has(status)).toBe(false)
    }
  })
})

describe("orderRegistrableReception (F41)", () => {
  const both = { office: true, faena: true }

  it("la OC recién enviada por la oficina no se puede registrar en faena", () => {
    expect(orderRegistrableReception({ status: "sent", deliveryMode: "via_oficina" }, both)).toEqual({ office: true, faena: false })
    expect(orderRegistrableReception({ status: "sent", deliveryMode: "via_oficina" }, { office: false, faena: true })).toEqual({ office: false, faena: false })
  })

  it("el despacho directo sólo se registra en faena, y sólo mientras espera", () => {
    expect(orderRegistrableReception({ status: "sent", deliveryMode: "directo_faena" }, both)).toEqual({ office: false, faena: true })
    expect(orderRegistrableReception({ status: "received", deliveryMode: "directo_faena" }, both)).toEqual({ office: false, faena: false })
  })

  it("vía oficina, con algo ya en la oficina sólo queda la faena; con parcial, ambas", () => {
    expect(orderRegistrableReception({ status: "office_received", deliveryMode: "via_oficina" }, both)).toEqual({ office: false, faena: true })
    expect(orderRegistrableReception({ status: "partially_office_received", deliveryMode: "via_oficina" }, both)).toEqual({ office: true, faena: true })
    // Ya parcial en faena puede quedar una línea rezagada por llegar a la oficina: el botón sigue, el formulario decide.
    expect(orderRegistrableReception({ status: "partially_received", deliveryMode: "via_oficina" }, both)).toEqual({ office: true, faena: true })
    expect(orderRegistrableReception({ status: "partially_received", deliveryMode: "directo_faena" }, both)).toEqual({ office: false, faena: true })
    // La cola, sin cantidades, no ofrece «Registrar llegada» en ese estado.
    expect(orderAwaitsOfficeArrival({ status: "partially_received", deliveryMode: "via_oficina" })).toBe(false)
  })

  it("las OC cerradas, canceladas o en borrador no esperan nada", () => {
    for (const status of ["draft", "received", "closed", "cancelled"]) {
      for (const deliveryMode of ["via_oficina", "directo_faena"]) {
        expect(orderAwaitsReception({ status, deliveryMode })).toBe(false)
      }
    }
  })
})
