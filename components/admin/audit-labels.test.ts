import { describe, expect, it } from "vitest"
import { auditActionLabel, auditActionVariant, auditEntityLabel } from "./audit-labels"

describe("etiquetas del log de auditoría (UIUX-33)", () => {
  it("nombra las acciones en español, incluidas las que no salían", () => {
    expect(auditActionLabel("update")).toBe("Modificación")
    expect(auditActionLabel("status_change")).toBe("Cambio de estado")
    expect(auditActionLabel("cancel")).toBe("Anulación")
    expect(auditActionVariant("cancel")).toBe("danger")
  })
  it("nombra las entidades que antes salían con el nombre de la tabla", () => {
    expect(auditEntityLabel("mant_device_credential")).toBe("Credencial de dispositivo")
    expect(auditEntityLabel("fleet_operation_shift")).toBe("Turno de operación")
    expect(auditEntityLabel("request_item")).toBe("Ítem de solicitud")
    expect(auditEntityLabel("dispatch_guide")).toBe("Guía de despacho")
    expect(auditEntityLabel("mant_record_void_request")).toBe("Pedido de anulación de registro")
  })
  it("nombra los ajustes del correo saliente: pruebas, clave de cada proveedor y ruta", () => {
    expect(auditEntityLabel("smtp_delivery_test")).toBe("Prueba de envío de correo")
    expect(auditEntityLabel("resend_settings")).toBe("Configuración de correo")
    expect(auditEntityLabel("brevo_settings")).toBe("Clave de Brevo")
    expect(auditEntityLabel("email_routing_settings")).toBe("Ruta de envío de correo")
  })
  it("traduce el historial de riesgos y requisitos legales («risk_legal:risk:miper» salía como «Risk legal risk miper»)", () => {
    expect(auditEntityLabel("risk_legal:risk:miper")).toBe("MIPER")
    expect(auditEntityLabel("risk_legal:risk:matrix")).toBe("Matriz de riesgo (MIPER)")
    expect(auditEntityLabel("risk_legal:legal")).toBe("Requisitos legales")
    expect(auditEntityLabel("risk_legal:risk")).not.toMatch(/risk_legal|Risk legal/)
  })
  it("no imprime una clave desconocida en crudo", () => {
    expect(auditEntityLabel("nueva_tabla_interna")).toBe("Nueva tabla interna")
    expect(auditActionLabel("approve")).toBe("Approve")
  })
})
