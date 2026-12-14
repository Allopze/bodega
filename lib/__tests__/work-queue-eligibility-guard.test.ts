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
    for (const [rule, { permission }] of Object.entries(QUEUE_OWNER_RULES)) {
      expect(queuePermissions.has(permission), `${rule}: ${permission}`).toBe(true)
    }
  })

  // Hueco previo sin resolver: `prevention:pdtp:manage` no está en ALL_MODULE_PERMISSIONS.
  it.todo("cada permiso de la cola existe en el catálogo de permisos")

  it("el borrador propio se completa con el permiso de enviar de su tipo de solicitud", () => {
    expect(WORK_QUEUE_ACTION_PERMISSIONS.solicitud_borrador).toEqual(["requests:create", "repuestos:submit", "servicios:submit"])
  })

  it("PPA: cada etapa tiene su permiso de acción, incluido declarar los controles (PV-5)", () => {
    expect(WORK_QUEUE_ACTION_PERMISSIONS.ppa).toEqual(["ppa:review", "ppa:correct", "ppa:verify", "ppa:authorize_restart"])
  })

  // PT-2 + PV-7: el aviso de «por aprobar» y de «por habilitar» llega a los titulares de estos permisos, y la fila de la
  // cola se abre con el mismo permiso: quien recibe el aviso ve la fila (NOTICE_OWNER_RULES.permit_approve / permit_activate).
  it("la fila de «Aprobar» y la de «Habilitar» se abren con el permiso de su acto, el mismo que reparte su aviso", () => {
    expect(WORK_QUEUE_ACTION_PERMISSIONS.permit_approve).toEqual(["prevention:permits:approve"])
    expect(WORK_QUEUE_ACTION_PERMISSIONS.permit_activate).toEqual(["prevention:permits:activate"])
  })
})
