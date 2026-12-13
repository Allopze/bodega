/**
 * Guardián de la cola (B-COLA): una fuente no puede quedar sin elegibilidad ni desalineada de los repartos
 * de dueño que usan los avisos. Si alguien agrega una fuente o una regla, esto obliga a declarar el permiso.
 */
import { describe, expect, it } from "vitest"
import { QUEUE_OWNER_RULES } from "@/lib/mantencion/queue-owners"
import { WORK_QUEUE_ACTION_PERMISSIONS } from "@/lib/services/work-queue-eligibility"

const queuePermissions = new Set(Object.values(WORK_QUEUE_ACTION_PERMISSIONS).flat())

describe("elegibilidad de la cola", () => {
  it("quien recibe el aviso de un reparto es quien ve la fila: su permiso abre una fuente", () => {
    // `approval` (aprobar notas de pedido) aún no tiene fila en la cola; NP-1 la registra.
    for (const [rule, { permission }] of Object.entries(QUEUE_OWNER_RULES)) {
      if (rule === "approval") continue
      expect(queuePermissions.has(permission), `${rule}: ${permission}`).toBe(true)
    }
  })

  // Hueco previo sin resolver: `prevention:pdtp:manage` no está en ALL_MODULE_PERMISSIONS.
  it.todo("cada permiso de la cola existe en el catálogo de permisos")

  it("el borrador propio se completa con el permiso de enviar de su tipo de solicitud", () => {
    expect(WORK_QUEUE_ACTION_PERMISSIONS.solicitud_borrador).toEqual(["requests:create", "repuestos:submit", "servicios:submit"])
  })
})
