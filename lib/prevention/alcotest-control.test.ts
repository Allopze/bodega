import { describe, expect, it } from "vitest"
import {
  alcotestControlExtraSchema,
  alcotestControlProblem,
  alcotestSubjectLabel,
  isLegacyAlcotest,
  personInitials,
  shortId,
} from "./alcotest-control"

const paper = { method: "papel" }

describe("coherencia del control de alcohol", () => {
  it("un negativo con consentimiento y firma es válido, con o sin valor medido", () => {
    expect(alcotestControlProblem({ result: "negativo", consent: "otorgado", signature: paper })).toBeNull()
    expect(alcotestControlProblem({ result: "negativo", consent: "otorgado", signature: paper, numericResult: 0, resultUnit: "mg_l" })).toBeNull()
  })

  it("el consentimiento otorgado exige firma efectiva: «no pudo firmar» no basta", () => {
    expect(alcotestControlProblem({ result: "negativo", consent: "otorgado", signature: null })).toMatch(/firma/)
    expect(alcotestControlProblem({ result: "negativo", consent: "otorgado", signature: { method: "no_pudo_firmar" } })).toMatch(/firma/)
    expect(alcotestControlProblem({ result: "negativo", consent: "otorgado", signature: { method: "pantalla" } })).toBeNull()
  })

  it("un positivo exige el valor medido con su unidad", () => {
    expect(alcotestControlProblem({ result: "positivo", consent: "otorgado", signature: paper })).toMatch(/valor medido/)
    expect(alcotestControlProblem({ result: "positivo", consent: "otorgado", signature: paper, numericResult: 0.31, resultUnit: "g_l" })).toBeNull()
  })

  it("el valor y la unidad van juntos", () => {
    expect(alcotestControlProblem({ result: "negativo", consent: "otorgado", signature: paper, numericResult: 0.1 })).toMatch(/unidad/)
    expect(alcotestControlProblem({ result: "negativo", consent: "otorgado", signature: paper, resultUnit: "mg_l" })).toMatch(/unidad/)
  })

  it("un rechazo no tiene medición, ni firma, ni resultado positivo", () => {
    expect(alcotestControlProblem({ result: "negativo", consent: "rechazado" })).toBeNull()
    expect(alcotestControlProblem({ result: "positivo", consent: "rechazado" })).toMatch(/no se midió/)
    expect(alcotestControlProblem({ result: "negativo", consent: "rechazado", numericResult: 0.2, resultUnit: "mg_l" })).toMatch(/no hay valor/)
    expect(alcotestControlProblem({ result: "negativo", consent: "rechazado", signature: paper })).toMatch(/no se registra su firma/)
  })
})

describe("campos nuevos del control", () => {
  it("exige forma de selección y consentimiento", () => {
    expect(alcotestControlExtraSchema.safeParse({}).success).toBe(false)
    expect(alcotestControlExtraSchema.safeParse({ selectionMethod: "sorteo", consent: "rechazado" }).success).toBe(true)
    expect(alcotestControlExtraSchema.safeParse({ selectionMethod: "al_azar", consent: "rechazado" }).success).toBe(false)
  })

  it("rechaza un valor negativo o desmedido y una unidad desconocida", () => {
    const base = { selectionMethod: "sorteo", consent: "otorgado" }
    expect(alcotestControlExtraSchema.safeParse({ ...base, numericResult: -1, resultUnit: "mg_l" }).success).toBe(false)
    expect(alcotestControlExtraSchema.safeParse({ ...base, numericResult: 500, resultUnit: "mg_l" }).success).toBe(false)
    expect(alcotestControlExtraSchema.safeParse({ ...base, numericResult: 0.2, resultUnit: "ppm" }).success).toBe(false)
    expect(alcotestControlExtraSchema.safeParse({ ...base, numericResult: 0.2, resultUnit: "mg_l" }).success).toBe(true)
  })
})

describe("cómo se nombra a la persona", () => {
  it("iniciales e ID corto, nunca el nombre", () => {
    expect(personInitials("Juana Pérez Soto")).toBe("J. P. S.")
    expect(personInitials("  ")).toBe("—")
    expect(shortId("wrk-abcdef12")).toBe("EF12")
    const label = alcotestSubjectLabel({ workerId: "wrk-abcdef12", workerName: "Juana Pérez", testId: "t1" })
    expect(label).toBe("J. P. · EF12")
    expect(label).not.toContain("Juana")
  })

  it("un tercero se identifica como tal, con las iniciales y el ID del control", () => {
    expect(alcotestSubjectLabel({ thirdPartyName: "Luis Rojas", testId: "ctl-9z9z" })).toBe("Tercero L. R. · 9Z9Z")
  })

  it("distingue el control anterior, sin método ni consentimiento", () => {
    expect(isLegacyAlcotest({ selectionMethod: null, consent: null })).toBe(true)
    expect(isLegacyAlcotest({ selectionMethod: "sorteo", consent: "otorgado" })).toBe(false)
  })
})
