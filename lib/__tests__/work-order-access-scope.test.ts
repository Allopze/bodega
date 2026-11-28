import { describe, expect, it } from "vitest"
import {
  canActOnWorkOrder, canEditExecution, canReclassifyWorkOrder, managesWorkOrder, type AccessViewer, type WorkOrderAccessFacts,
} from "@/lib/services/mantencion/work-orders/access"
import { OT_PERMISSIONS } from "@/lib/mantencion/work-order-states"

/**
 * OT-3: `mant:ot:manage` gobierna sólo las OT de SU faena (la faena ACTUAL del equipo). Fuera de ella, la jefatura de
 * otra faena no asigna, no anula, no reabre y no corrige. El mecánico asignado y quien creó la OT no se acotan por faena.
 */

const WS_BIO = "ws-bio"
const WS_CHO = "ws-cho"

const jefeCho: AccessViewer = {
  userId: "u-jefe-cho", permissions: [OT_PERMISSIONS.manage, OT_PERMISSIONS.viewWorksite], worksiteIds: [WS_CHO], isGlobal: false,
}
const jefeGlobal: AccessViewer = {
  userId: "u-jefe", permissions: [OT_PERMISSIONS.manage, OT_PERMISSIONS.viewAll], worksiteIds: [], isGlobal: true,
}
const mecanicoBio: AccessViewer = { userId: "u-mec-bio", permissions: [OT_PERMISSIONS.execute], worksiteIds: [WS_BIO], isGlobal: false }
const adminCho: AccessViewer = { userId: "u-admin-cho", permissions: [OT_PERMISSIONS.create], worksiteIds: [WS_CHO], isGlobal: false }

/** Una OT de Biodiversa: la imputación y la faena del equipo son de Biodiversa. */
const otBio = (overrides: Partial<WorkOrderAccessFacts> = {}): WorkOrderAccessFacts => ({
  status: "asignada", worksiteId: WS_BIO, requestedByUserId: "u-admin-bio", assignedToUserId: "u-mec-bio", vehicleWorksiteId: WS_BIO, ...overrides,
})

describe("OT-3: la jefatura de otra faena no actúa sobre la OT", () => {
  it("no asigna, no desasigna, no anula ni reabre una OT de la faena del equipo", () => {
    expect(canActOnWorkOrder(jefeCho, otBio(), "assign")).toMatchObject({ ok: false, code: "forbidden" })
    expect(canActOnWorkOrder(jefeCho, otBio(), "unassign")).toMatchObject({ ok: false, code: "forbidden" })
    expect(canActOnWorkOrder(jefeCho, otBio(), "void")).toMatchObject({ ok: false, code: "forbidden" })
    expect(canActOnWorkOrder(jefeCho, otBio({ status: "cerrada" }), "reopen")).toMatchObject({ ok: false, code: "forbidden" })
  })

  it("el aviso dice que la OT es de otra faena, no que falta un permiso", () => {
    const refusal = canActOnWorkOrder(jefeCho, otBio(), "assign")
    expect(refusal.ok).toBe(false)
    if (!refusal.ok) expect(refusal.message).toContain("otra faena")
  })

  it("no corrige la clasificación ni el ingreso de una OT de otra faena", () => {
    expect(canReclassifyWorkOrder(jefeCho, otBio({ status: "en_ejecucion" })).ok).toBe(false)
    expect(canEditExecution(jefeCho, otBio({ status: "en_ejecucion" })).ok).toBe(false)
  })

  it("con el equipo ahora en su faena, la misma jefatura sí actúa: cuenta la faena ACTUAL del equipo", () => {
    const movedToCho = otBio({ vehicleWorksiteId: WS_CHO })
    expect(managesWorkOrder(jefeCho, movedToCho)).toBe(true)
    expect(canActOnWorkOrder(jefeCho, movedToCho, "assign").ok).toBe(true)
  })

  it("sin faena de equipo registrada se toma la de imputación", () => {
    expect(managesWorkOrder(jefeCho, otBio({ worksiteId: WS_CHO, vehicleWorksiteId: null }))).toBe(true)
  })

  it("la jefatura global actúa en cualquier faena", () => {
    expect(canActOnWorkOrder(jefeGlobal, otBio(), "assign").ok).toBe(true)
    expect(canActOnWorkOrder(jefeGlobal, otBio({ status: "cerrada" }), "reopen").ok).toBe(true)
  })
})

describe("OT-3: lo que no se acota por faena sigue igual", () => {
  it("el mecánico asignado inicia aunque el equipo esté en otra faena", () => {
    expect(canActOnWorkOrder(mecanicoBio, otBio({ vehicleWorksiteId: WS_CHO }), "start").ok).toBe(true)
  })

  it("quien creó la OT la anula mientras está por asignar, aunque su faena no sea la del equipo", () => {
    const created = otBio({ status: "solicitada", requestedByUserId: adminCho.userId, assignedToUserId: null })
    expect(canActOnWorkOrder(adminCho, created, "void").ok).toBe(true)
  })
})
