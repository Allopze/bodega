import { describe, expect, it } from "vitest"
import { COMMITTEE_PENDING_MEETINGS_HREF } from "./committee-view"

// La regla de «quién es sólo del comité» (IR-9, F106) ya no es una función pura: sale de los permisos reales y se prueba
// contra la base en `lib/__tests__/incident-committee-only-pglite.test.ts`.
describe("IR-9: la parte del Comité Paritario", () => {
  it("el enlace va a las filas «Reunión post accidente» de Mis pendientes", () => {
    expect(COMMITTEE_PENDING_MEETINGS_HREF).toBe("/pendientes?module=incidentes&estado=reunion")
  })
})
