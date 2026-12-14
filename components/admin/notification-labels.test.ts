import { describe, expect, it } from "vitest"
import { notificationTypeLabel } from "./notification-labels"

describe("etiquetas de tipo de notificación (UIUX-33)", () => {
  it("nombra los tipos que la tabla imprimía en crudo", () => {
    expect(notificationTypeLabel("system_alert")).toBe("Alerta del sistema")
    expect(notificationTypeLabel("request_submitted")).toBe("Solicitud enviada")
    expect(notificationTypeLabel("feedback_sla_overdue")).toBe("Soporte: SLA vencido")
  })
  it("humaniza un tipo nuevo en vez de imprimirlo en crudo", () => {
    expect(notificationTypeLabel("nuevo_aviso_de_prueba")).toBe("Nuevo aviso de prueba")
  })
})

describe("tipos de aviso de B-AV", () => {
  it("tienen etiqueta propia", () => {
    expect(notificationTypeLabel("mant_record_observed")).toBe("Registro observado")
    expect(notificationTypeLabel("request_item_stock_covered")).toBe("Línea cubierta con stock")
    expect(notificationTypeLabel("request_stock_delivery_asked")).toBe("Piden una entrega desde bodega")
  })
})
