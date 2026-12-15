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
  // F96: la misma salida que F18 dio al EPP. Quien no sabe qué revisó el equipo no debe tener que inventarlo para pasar.
  it("tarea crítica con preguntas sin responder deja avanzar y advierte (el servidor detiene)", () => {
    const comp = { peligroCritico: "", queCambio: "", revisionEquipo: "", condicionClima: "" }
    const r = validateRiskStep({ ...base, isCriticalTask: true, complementariaKeys: Object.keys(comp), comp })
    expect(r.block).toBeNull()
    expect(r.warnings).toEqual(["Quedan 4 preguntas críticas sin responder"])
    // Sin la respuesta el control sigue ahí: el servidor detiene con su motivo.
    const server = evaluatePpa({
      tipoTrabajo: "operador_maquinaria_pesada", cambioPlanificado: "no", peligroNoControlado: "no",
      controles: ["epp", "herramientas"], seguroComenzar: "si", complementarias: comp,
    })
    expect(server.stop).toBe(true)
    expect(server.reasons).toEqual(expect.arrayContaining(["pregunta_critica_sin_responder", "sin_peligro_en_tarea_critica"]))
  })
  it("cuenta las preguntas críticas que quedan: una respuesta muy corta tampoco alcanza", () => {
    const keys = ["peligroCritico", "queCambio", "revisionEquipo", "condicionClima"]
    const comp = { peligroCritico: "Vuelco del equipo", queCambio: "ok", revisionEquipo: "Frenos y alarma", condicionClima: "Lluvia fuerte" }
    const r = validateRiskStep({ ...base, isCriticalTask: true, complementariaKeys: keys, comp })
    expect(r.block).toBeNull()
    expect(r.warnings).toEqual(["Queda 1 pregunta crítica sin responder"])
  })
  it("tarea crítica con las preguntas respondidas: sin avisos", () => {
    const keys = ["peligroCritico", "queCambio", "revisionEquipo", "condicionClima"]
    const comp = { peligroCritico: "Vuelco del equipo", queCambio: "Terreno húmedo", revisionEquipo: "Frenos y alarma", condicionClima: "Lluvia fuerte" }
    expect(validateRiskStep({ ...base, isCriticalTask: true, complementariaKeys: keys, comp })).toEqual({ block: null, warnings: [] })
  })
  it("una tarea que no es crítica no avisa por preguntas que no se le hacen", () => {
    expect(validateRiskStep({ ...base, isCriticalTask: false, complementariaKeys: ["peligroCritico"], comp: {} }).warnings).toEqual([])
  })
  it("las dos respuestas de riesgo sin contestar siguen bloqueando aunque la tarea sea crítica", () => {
    const r = validateRiskStep({ ...base, isCriticalTask: true, cambioPlanificado: "" })
    expect(r.block?.targetId).toBe("cambio-si")
  })
  it("todo en orden: sin bloqueo ni avisos", () => {
    expect(validateRiskStep(base)).toEqual({ block: null, warnings: [] })
  })
})
