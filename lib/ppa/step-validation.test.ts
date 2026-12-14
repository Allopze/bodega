import { describe, expect, it } from "vitest"
import { validateRiskStep, type PpaRiskStepInput } from "./step-validation"
import { evaluatePpa } from "./evaluation"

const base: PpaRiskStepInput = {
  cambioPlanificado: "no", cambioDescripcion: "",
  peligroNoControlado: "no", peligroDescripcion: "",
  controles: ["epp", "herramientas"],
  isCriticalTask: false, complementariaKeys: ["peligroCritico"], comp: {},
}

describe("validateRiskStep", () => {
  it("sin controles mínimos deja avanzar y advierte (el servidor detiene)", () => {
    const r = validateRiskStep({ ...base, controles: [] })
    expect(r.block).toBeNull()
    expect(r.warnings.join(" ")).toContain("Elementos de protección personal")
    expect(evaluatePpa({
      tipoTrabajo: "conductor_batea", cambioPlanificado: "no", peligroNoControlado: "no",
      controles: [], seguroComenzar: "si", complementarias: {},
    }).reasons).toContain("faltan_controles")
  })
  it("cambio o peligro sin texto advierten, no bloquean", () => {
    const r = validateRiskStep({ ...base, cambioPlanificado: "si", peligroNoControlado: "si" })
    expect(r.block).toBeNull()
    expect(r.warnings).toHaveLength(2)
  })
  it("una pregunta sin responder sí bloquea", () => {
    expect(validateRiskStep({ ...base, cambioPlanificado: "" }).block?.targetId).toBe("cambio-si")
    expect(validateRiskStep({ ...base, peligroNoControlado: "" }).block?.targetId).toBe("peligro-si")
  })
  it("tarea crítica con preguntas incompletas bloquea", () => {
    expect(validateRiskStep({ ...base, isCriticalTask: true }).block?.targetId).toBe("comp-peligroCritico")
  })
  it("todo en orden: sin bloqueo ni avisos", () => {
    expect(validateRiskStep(base)).toEqual({ block: null, warnings: [] })
  })
})
