// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PpaIdentityStep, PpaRiskControlsStep } from "./ppa-form-steps"

const noop = () => {}

function renderStep(over: Partial<React.ComponentProps<typeof PpaRiskControlsStep>> = {}) {
  return render(
    <PpaRiskControlsStep
      cambioPlanificado="no" setCambioPlanificado={noop}
      cambioDescripcion="" setCambioDescripcion={noop}
      peligroNoControlado="no" setPeligroNoControlado={noop}
      peligroDescripcion="" setPeligroDescripcion={noop}
      controles={[]} toggleControl={noop}
      comp={{}} setComp={noop}
      controlOptions={[{ value: "epp", label: "EPP" }, { value: "herramientas", label: "Herramientas" }]}
      complementarias={[]} isCriticalTask={false} err={() => undefined}
      {...over}
    />,
  )
}

describe("PpaRiskControlsStep (lenguaje de terreno)", () => {
  it("pide marcar lo que sí se tiene y avisa que se puede continuar", () => {
    renderStep()
    expect(screen.getByText("Marca lo que sí tienes hoy")).toBeTruthy()
    expect(screen.getByText(/igual puedes continuar/)).toBeTruthy()
    expect(screen.queryByText(/Tengo todos los controles/)).toBeNull()
  })
  it("F96: en una tarea crítica dice que las preguntas son obligatorias pero que igual se puede continuar", () => {
    renderStep({
      isCriticalTask: true,
      complementarias: [{ key: "peligroCritico", label: "¿Cuál es el peligro más crítico de la tarea que realizarás?" }],
    })
    expect(screen.getByText("Para, Piensa y Actúa")).toBeTruthy()
    expect(screen.getByText(/Obligatorias para tareas críticas.*igual puedes continuar, pero el trabajo se detiene/)).toBeTruthy()
  })
  it("las preguntas de riesgo no usan «peligro no controlado»", () => {
    renderStep()
    expect(screen.getByText("¿Hay algo peligroso que todavía no está resuelto?")).toBeTruthy()
    expect(screen.getByText("¿Cambió algo respecto a lo planificado?")).toBeTruthy()
  })
})

describe("PpaIdentityStep (PPA-3/PPA-4)", () => {
  const props = (over: Partial<React.ComponentProps<typeof PpaIdentityStep>> = {}) => ({
    manualAllowed: false, lockWorksite: false,
    worksiteId: "", setWorksiteId: noop, workPermitId: "", setWorkPermitId: noop,
    rutSearch: "12345678-5", setRutSearch: noop, searchingWorker: false, matchedWorker: null,
    manual: false, workerName: "", setWorkerName: noop, workerRut: "", setWorkerRut: noop,
    workerCompany: "", setWorkerCompany: noop, tipoTrabajo: "", setTipoTrabajo: noop,
    worksites: [], eligiblePermits: [], hasFaenaParam: false, resolvedWorksiteName: "",
    tipoTrabajoOptions: [], err: () => undefined,
    handleVerifyRut: async () => true, toggleManual: noop, resetIdentity: noop,
    ...over,
  })
  it("sin enlace acreditado no ofrece el modo manual y dice cómo seguir", () => {
    render(<PpaIdentityStep {...props()} />)
    expect(screen.queryByText(/No estoy en la lista/)).toBeNull()
    expect(screen.getByText(/Abre el PPA desde el enlace o QR de tu faena/)).toBeTruthy()
  })
  it("con enlace acreditado ofrece el modo manual", () => {
    render(<PpaIdentityStep {...props({ manualAllowed: true })} />)
    expect(screen.getByText(/No estoy en la lista/)).toBeTruthy()
  })
  it("PPA-7: dice a quién aplica justo antes de «¿Qué trabajo voy a realizar?»", () => {
    render(<PpaIdentityStep {...props()} />)
    const notice = screen.getByText("Este PPA es para conductores y operadores de maquinaria pesada.")
    const question = screen.getByText("¿Qué trabajo voy a realizar?")
    // El aviso precede a la pregunta en el documento.
    expect(notice.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
  it("Enter en el RUT verifica", () => {
    let calls = 0
    render(<PpaIdentityStep {...props({ handleVerifyRut: async () => { calls++; return true } })} />)
    fireEvent.keyDown(screen.getByPlaceholderText("12345678-9"), { key: "Enter" })
    expect(calls).toBe(1)
  })
})
