import { describe, expect, it } from "vitest"
import { COMMITTEE_PENDING_MEETINGS_HREF, isCommitteeMemberView } from "./committee-view"

describe("IR-9: quién abre el expediente en la parte del Comité Paritario", () => {
  it("el rol cphs a secas sí", () => {
    expect(isCommitteeMemberView({ roles: ["cphs"], canTriage: false, canReviewQuality: false })).toBe(true)
  })

  it("quien además clasifica o revisa la calidad conserva el primer paso pendiente", () => {
    expect(isCommitteeMemberView({ roles: ["cphs", "prevencionista"], canTriage: true, canReviewQuality: false })).toBe(false)
    expect(isCommitteeMemberView({ roles: ["cphs"], canTriage: false, canReviewQuality: true })).toBe(false)
  })

  it("sin el rol cphs no aplica", () => {
    expect(isCommitteeMemberView({ roles: ["jefe_terreno"], canTriage: false, canReviewQuality: false })).toBe(false)
    expect(isCommitteeMemberView({ roles: [], canTriage: false, canReviewQuality: false })).toBe(false)
  })

  it("el enlace va a las filas «Reunión post accidente» de Mis pendientes", () => {
    expect(COMMITTEE_PENDING_MEETINGS_HREF).toBe("/pendientes?module=incidentes&estado=reunion")
  })
})
