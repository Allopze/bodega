/**
 * Topes de texto del seguimiento del PPA. Los motivos van con `reasonSchema`
 * (10 a 1000); la comprobación de eficacia documenta la verificación y admite
 * hasta 3000. `isValidReason` la cortaba en 1000 y la rechazaba como vacía.
 */
import { describe, expect, it } from "vitest"
import { PPA_EFFECTIVENESS_MAX_LENGTH, ppaVerificationSchema } from "./ppa"

const base = {
  ppaId: "p1",
  expectedPpaVersion: 2,
  expectedCapaVersion: 3,
  accepted: true,
  comment: "Inspección en terreno sin hallazgos.",
  effectivenessStatus: "effective" as const,
}

describe("ppaVerificationSchema", () => {
  it("acepta una comprobación de eficacia de 1500 caracteres", () => {
    expect(ppaVerificationSchema.safeParse({ ...base, effectivenessAssessment: "x".repeat(1500) }).success).toBe(true)
  })

  it("rechaza la eficacia vacía o corta y la que pasa el tope", () => {
    expect(ppaVerificationSchema.safeParse({ ...base, effectivenessAssessment: "ok" }).success).toBe(false)
    expect(ppaVerificationSchema.safeParse({
      ...base, effectivenessAssessment: "x".repeat(PPA_EFFECTIVENESS_MAX_LENGTH + 1),
    }).success).toBe(false)
  })

  it("el comentario de la verificación sigue topado en 1000", () => {
    expect(ppaVerificationSchema.safeParse({
      ...base, comment: "x".repeat(1001), effectivenessAssessment: "Control observado en terreno.",
    }).success).toBe(false)
  })
})
