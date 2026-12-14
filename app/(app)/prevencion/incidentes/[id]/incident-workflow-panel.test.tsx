// @vitest-environment jsdom

import type * as React from "react"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({
  addPreventionIncidentEvidenceAction: vi.fn(async () => ({ ok: false, message: "La referencia no es verificable." })),
  addPreventionIncidentMandanteLaneAction: vi.fn(async () => ({ ok: true })),
  authorizePreventionIncidentRestartAction: vi.fn(async () => ({ ok: true })),
  classifyIncidentPersonForIndicatorsAction: vi.fn(async () => ({ ok: true })),
  createPreventionIncidentCapaAction: vi.fn(async () => ({ ok: true })),
  recordPreventionIncidentNotificationAction: vi.fn(async () => ({ ok: true })),
  transitionPreventionIncidentAction: vi.fn(async () => ({ ok: true })),
  triagePreventionIncidentAction: vi.fn(async () => ({ ok: true })),
}))
vi.mock("../actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { IncidentWorkflowPanel } from "./incident-workflow-panel"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function renderPanel(overrides: Partial<React.ComponentProps<typeof IncidentWorkflowPanel>> = {}) {
  return render(
    <IncidentWorkflowPanel
      incident={{
        id: "inc-1", status: "pending_capa", version: 7, actualSeverity: "serious", potentialSeverity: "critical",
        isFatalOrSerious: false, operationsSuspended: false, evacuated: false, immediateMeasures: null,
      }}
      notifications={[]}
      capa={[]}
      people={[]}
      responsibles={[]}
      permissions={["prevention:incidents:investigate"]}
      defaultTargetDate="2026-10-01"
      {...overrides}
    />,
  )
}

const field = (container: HTMLElement, name: string) =>
  container.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLTextAreaElement

describe("IncidentWorkflowPanel — un envío rechazado", () => {
  /*
   * `<form action={fn}>` reinicia el formulario al terminar, también cuando el
   * servidor rechaza: se perdía lo tecleado y las `Select` no controladas
   * quedaban mostrando una opción y enviando la del montaje.
   */
  it("conserva lo tecleado en la evidencia", async () => {
    const { container, getByRole } = renderPanel()
    fireEvent.change(field(container, "reference"), { target: { value: "DOC-2026-0042" } })
    fireEvent.change(field(container, "description"), { target: { value: "Foto del anclaje" } })
    await act(async () => { getByRole("button", { name: "Agregar evidencia", hidden: true }).click() })

    await waitFor(() => expect(actions.addPreventionIncidentEvidenceAction).toHaveBeenCalledTimes(1))
    expect(field(container, "reference").value).toBe("DOC-2026-0042")
    expect(field(container, "description").value).toBe("Foto del anclaje")
  })
})

describe("IncidentWorkflowPanel — fechas con el DatePicker del sistema (A6)", () => {
  const person = {
    id: "p-1", displayLabel: "Persona uno", absenceAtLeastNormalShift: true, absenceDays: 0,
    absenceStartDate: "2026-09-02", returnToWorkDate: null, chargeDays: 0, administratorQualification: null,
    indicatorInclusionStatus: "pending", version: 1,
  }

  it("el reposo se envía con los mismos nombres y formato ISO que el `<input type=date>`", async () => {
    const { container } = renderPanel({ people: [person] })
    expect(container.querySelector('input[type="date"]')).toBeNull()
    expect(field(container, "absenceStartDate")).toMatchObject({ type: "hidden", value: "2026-09-02" })
    expect(field(container, "returnToWorkDate")).toMatchObject({ type: "hidden", value: "" })

    fireEvent.change(field(container, "reason"), { target: { value: "Resolución revisada y criterio aplicado" } })
    await act(async () => { field(container, "absenceStartDate").closest("form")!.requestSubmit() })
    await waitFor(() => expect(actions.classifyIncidentPersonForIndicatorsAction).toHaveBeenCalledTimes(1))
    expect((actions.classifyIncidentPersonForIndicatorsAction.mock.calls as unknown[][])[0]![0]).toMatchObject({
      absencePeriods: [{ startDate: "2026-09-02", endDate: null }],
    })
  })

  it("autorizar el reinicio no se habilita sin la fecha de la autorización", () => {
    const { container, getByRole } = renderPanel({
      incident: {
        id: "inc-1", status: "pending_capa", version: 7, actualSeverity: "serious", potentialSeverity: "critical",
        isFatalOrSerious: true, operationsSuspended: true, evacuated: false, immediateMeasures: null,
      },
      permissions: ["prevention:incidents:authorize_restart"],
    })
    expect(container.querySelector('input[type="date"]')).toBeNull()
    expect(field(container, "authorizationDate")).toMatchObject({ type: "hidden", value: "" })
    expect(getByRole("button", { name: "Autorizar reinicio" })).toBeDisabled()
  })
})

describe("IncidentWorkflowPanel — potencial sin evaluar (IR-2)", () => {
  const reported = { id: "inc-1", status: "reported", version: 1, actualSeverity: "none", potentialSeverity: "low", isFatalOrSerious: false, operationsSuspended: false, evacuated: false, immediateMeasures: null }

  it("el triage muestra la chapa cuando quien reportó contestó «No lo sé»", () => {
    const { container } = renderPanel({ incident: { ...reported, potentialUnsure: true }, permissions: ["prevention:incidents:triage"] })
    expect(container.textContent).toContain("Potencial sin evaluar")
  })

  it("sin «No lo sé» no hay chapa y la ayuda explica el nivel elegido", () => {
    const { container } = renderPanel({ incident: reported, permissions: ["prevention:incidents:triage"] })
    expect(container.textContent).not.toContain("Potencial sin evaluar")
    expect(container.textContent).toContain("molestia o una lesión leve")
  })
})

describe("IncidentWorkflowPanel — «Registré el aviso» (INC-04)", () => {
  const KNOWN = "2026-11-24T13:32:00.000Z"
  const RENDERED = "2026-11-24T14:10:00.000Z"
  const lane = {
    id: "lane-dt", notificationType: "fatal_dt", deadlineAt: null, status: "pending", evidenceReference: null,
    sentAt: null, escalatedAt: null, restartAuthorizedAt: null,
  }
  const grave = {
    id: "inc-1", status: "triage", version: 3, actualSeverity: "serious", potentialSeverity: "critical",
    isFatalOrSerious: true, operationsSuspended: true, evacuated: false, immediateMeasures: "Detenida",
    occurredAt: "2026-11-24T13:20:00.000Z", knownAt: KNOWN,
  }

  it("muestra el aviso inmediato con el tiempo transcurrido, no como atrasado, y con un nombre legible", () => {
    const { container, getByRole } = renderPanel({
      incident: grave, notifications: [lane], permissions: ["prevention:incidents:notify"], renderedAt: RENDERED, currentUserName: "Prevencionista",
    })
    expect(container.textContent).toContain("Aviso a la Inspección del Trabajo")
    expect(container.textContent).not.toContain("FATAL_DT")
    expect(container.textContent).toMatch(/Inmediato · han pasado .* desde que se conoció/)
    expect(container.textContent).not.toMatch(/atraso/i)
    expect(getByRole("button", { name: "Registré el aviso" })).toBeDisabled()
  })

  it("envía la hora real, el medio, quién avisó y recibió, y el folio; no la hora de ahora", async () => {
    const { container, getByRole } = renderPanel({
      incident: grave, notifications: [lane], permissions: ["prevention:incidents:notify"], renderedAt: RENDERED, currentUserName: "Prevencionista",
    })
    fireEvent.change(container.querySelector("#notice-lane-dt-to") as HTMLInputElement, { target: { value: "Funcionaria de turno" } })
    fireEvent.change(container.querySelector("#notice-lane-dt-ref") as HTMLInputElement, { target: { value: "Folio 4455" } })
    const button = getByRole("button", { name: "Registré el aviso" })
    await waitFor(() => expect(button).not.toBeDisabled())
    await act(async () => { button.click() })
    await waitFor(() => expect(actions.recordPreventionIncidentNotificationAction).toHaveBeenCalledTimes(1))
    expect((actions.recordPreventionIncidentNotificationAction.mock.calls as unknown[][])[0]![0]).toEqual({
      incidentId: "inc-1", expectedVersion: 3, notificationType: "fatal_dt", sentAt: RENDERED, channel: "telefono",
      notifiedByName: "Prevencionista", receivedByName: "Funcionaria de turno", evidenceReference: "Folio 4455",
    })
  })

  it("ofrece agregar el aviso al mandante, que es opcional", async () => {
    const { getByRole } = renderPanel({
      incident: grave, notifications: [lane], permissions: ["prevention:incidents:notify"], renderedAt: RENDERED,
    })
    await act(async () => { getByRole("button", { name: "Agregar aviso al mandante" }).click() })
    await waitFor(() => expect(actions.addPreventionIncidentMandanteLaneAction).toHaveBeenCalledWith({ incidentId: "inc-1", expectedVersion: 3 }))
  })
})
