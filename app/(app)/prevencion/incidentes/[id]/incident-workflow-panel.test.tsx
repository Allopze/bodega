// @vitest-environment jsdom

import type * as React from "react"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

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
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: React.ComponentPropsWithoutRef<"a">) => <a href={href} {...props}>{children}</a>,
}))

import { IncidentWorkflowPanel } from "./incident-workflow-panel"
import { publishRe20UnrecordedStages } from "./re20/unrecorded-stages"

afterEach(() => {
  cleanup()
  publishRe20UnrecordedStages(null)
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

describe("IncidentWorkflowPanel — CAPA con responsable, «Avanzar a investigación» y qué falta (AR-4, IR-4, IR-5)", () => {
  const base = { id: "inc-1", version: 4, actualSeverity: "serious", potentialSeverity: "critical", isFatalOrSerious: true, operationsSuspended: false, evacuated: false, immediateMeasures: "Detenida" }
  const capaMissing = { code: "capa_missing" as const, message: "La clasificación exige al menos una acción CAPA.", label: "Crear al menos una acción CAPA", target: "capa" as const }
  const investigationIssue = { code: "investigation" as const, message: "x", label: "Aprobar la revisión de calidad del informe definitivo", target: "calidad" as const }

  it("lista que falta una CAPA antes de Avanzar a verificación, aunque quien mira no pueda crearla", () => {
    const { container, getByRole, queryByRole } = renderPanel({
      incident: { ...base, status: "pending_capa" },
      transition: { toStatus: "pending_verification", issues: [capaMissing] },
    })
    expect(container.textContent).toContain("Antes de avanzar a «Pendiente verificación» falta:")
    expect(container.textContent).toContain("Crear al menos una acción CAPA")
    // Sin `capa:manage` no hay enlace de creación, pero el faltante sigue listado.
    expect(queryByRole("button", { name: "Crear la CAPA" })).toBeNull()
    expect(getByRole("button", { name: "Avanzar" })).toBeDisabled()
  })

  it("con `capa:manage` el faltante de la CAPA abre la sección donde se crea", () => {
    const { getByRole, container } = renderPanel({
      incident: { ...base, status: "pending_capa" },
      permissions: ["prevention:incidents:investigate", "prevention:capa:manage"],
      transition: { toStatus: "pending_verification", issues: [capaMissing] },
    })
    const section = container.querySelector("#incident-capa") as HTMLDetailsElement
    expect(section.open).toBe(false)
    section.scrollIntoView = vi.fn()
    fireEvent.click(getByRole("button", { name: "Crear la CAPA" }))
    expect(section.open).toBe(true)
  })

  it("sin faltantes no avisa nada y Avanzar queda habilitado", () => {
    const { container, getByRole } = renderPanel({
      incident: { ...base, status: "pending_capa" },
      transition: { toStatus: "pending_verification", issues: [] },
    })
    expect(container.textContent).not.toContain("falta:")
    expect(getByRole("button", { name: "Avanzar" })).not.toBeDisabled()
  })

  it("los faltantes de otro paso (ficha desfasada del estado) no se muestran", () => {
    const { container, getByRole } = renderPanel({
      incident: { ...base, status: "pending_capa" },
      transition: { toStatus: "closed", issues: [capaMissing] },
    })
    expect(container.textContent).not.toContain("Crear al menos una acción CAPA")
    expect(getByRole("button", { name: "Avanzar" })).not.toBeDisabled()
  })

  /** Registra si el panel impidió la navegación del enlace (antes de que la pantalla de jsdom intente navegar). */
  function clickAndObserve(link: HTMLElement) {
    let preventedByPanel: boolean | null = null
    const guard = (event: Event) => { preventedByPanel = event.defaultPrevented; event.preventDefault() }
    window.addEventListener("click", guard)
    try { fireEvent.click(link) } finally { window.removeEventListener("click", guard) }
    return preventedByPanel
  }

  it("un faltante de etapa lleva a `?etapa=`: abre la etapa en el expediente de la pantalla, sin navegar", () => {
    const opened: string[] = []
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ stage: string; handled: boolean }>).detail
      opened.push(detail.stage)
      detail.handled = true
    }
    window.addEventListener("re20:open-stage", onOpen)
    try {
      const { getByRole } = renderPanel({
        incident: { ...base, status: "under_investigation" },
        transition: { toStatus: "pending_capa", issues: [investigationIssue] },
      })
      const link = getByRole("link", { name: "Abrir «Revisión de calidad»" })
      expect(link).toHaveAttribute("href", "/prevencion/incidentes/inc-1?etapa=calidad")
      expect(clickAndObserve(link)).toBe(true)
      expect(opened).toEqual(["calidad"])
    } finally {
      window.removeEventListener("re20:open-stage", onOpen)
    }
  })

  it("sin expediente en la pantalla el enlace de la etapa navega con normalidad", () => {
    const { getByRole } = renderPanel({
      incident: { ...base, status: "under_investigation" },
      transition: { toStatus: "pending_capa", issues: [investigationIssue] },
    })
    expect(clickAndObserve(getByRole("link", { name: "Abrir «Revisión de calidad»" }))).toBe(false)
  })

  it("cerrar lista lo que falta y no se habilita mientras falte algo, también quien firmó la investigación", () => {
    const { container, getByRole } = renderPanel({
      incident: { ...base, status: "pending_verification" },
      permissions: ["prevention:incidents:close"],
      transition: {
        toStatus: "closed",
        issues: [
          { code: "sex_missing", message: "x", label: "Registrar el sexo de una persona del incidente (art. 73 DS 44)", target: "people" },
          { code: "own_work", message: "y", label: "Lo cierra otra persona con permiso de cierre (Ana Pérez)", target: null },
        ],
      },
    })
    expect(container.textContent).toContain("Antes de cerrar el incidente falta:")
    expect(container.textContent).toContain("Registrar el sexo de una persona del incidente")
    expect(container.textContent).toContain("Lo cierra otra persona con permiso de cierre (Ana Pérez)")
    expect(getByRole("link", { name: "Ir a las personas" })).toHaveAttribute("href", "#incident-people")
    expect(getByRole("button", { name: "Cerrar incidente" })).toBeDisabled()
  })

  it("sin faltantes el cierre se habilita", () => {
    const { getByRole } = renderPanel({
      incident: { ...base, status: "pending_verification" },
      permissions: ["prevention:incidents:close"],
      transition: { toStatus: "closed", issues: [] },
    })
    expect(getByRole("button", { name: "Cerrar incidente" })).not.toBeDisabled()
  })

  const capaPermissions = ["prevention:incidents:investigate", "prevention:capa:manage"]
  const assignees = [{ id: "u-ok", name: "Terreno", canAct: true, reason: null }, { id: "u-no", name: "Sin permiso", canAct: false, reason: "no puede completar acciones CAPA en esta faena" }]

  it("Crear CAPA precarga la medida y su responsable, y los envía con el origen de la medida", async () => {
    const { container, getByRole } = renderPanel({
      incident: { ...base, status: "pending_capa" },
      permissions: capaPermissions,
      capaAssignees: assignees,
      capaPrefill: { measureId: "m1", finding: "Resguardo suelto", actionDescription: "Instalar resguardo", responsibleUserId: "u-ok" },
    })
    expect(field(container, "finding").value).toBe("Resguardo suelto")
    expect(field(container, "actionDescription").value).toBe("Instalar resguardo")
    await act(async () => { getByRole("button", { name: "Crear CAPA", hidden: true }).click() })
    await waitFor(() => expect(actions.createPreventionIncidentCapaAction).toHaveBeenCalledTimes(1))
    expect((actions.createPreventionIncidentCapaAction.mock.calls as unknown[][])[0]![0]).toMatchObject({
      incidentId: "inc-1", responsibleUserId: "u-ok", sourceItemId: "re20-measure:m1", finding: "Resguardo suelto",
    })
  })

  it("sin responsable no se puede crear la CAPA, y quien no puede cumplirla no se preselecciona", () => {
    const { getByRole } = renderPanel({
      incident: { ...base, status: "pending_capa" },
      permissions: capaPermissions,
      capaAssignees: assignees,
      capaPrefill: { measureId: "m1", finding: "Resguardo suelto", actionDescription: "Instalar resguardo", responsibleUserId: "u-no" },
    })
    expect(getByRole("button", { name: "Crear CAPA", hidden: true })).toBeDisabled()
  })

  it("sin medida pendiente en la investigación el formulario parte vacío", () => {
    const { container } = renderPanel({ incident: { ...base, status: "pending_capa" }, permissions: capaPermissions, capaAssignees: assignees })
    expect(field(container, "finding").value).toBe("")
    expect(field(container, "actionDescription").value).toBe("")
  })

  it("el caso en medidas inmediatas tiene botón para avanzar a investigación", async () => {
    const { getByRole } = renderPanel({ incident: { ...base, status: "immediate_measures" } })
    await act(async () => { getByRole("button", { name: "Avanzar a investigación" }).click() })
    await waitFor(() => expect(actions.transitionPreventionIncidentAction).toHaveBeenCalledWith(expect.objectContaining({ incidentId: "inc-1", toStatus: "under_investigation" })))
  })
})

describe("IR-14 (F77): triage sin medidas inmediatas o sin fundamento", () => {
  const reported = { id: "inc-1", status: "reported", version: 3, actualSeverity: "minor", potentialSeverity: "low", isFatalOrSerious: false, operationsSuspended: false, evacuated: false, immediateMeasures: null }

  it("dice qué falta junto al campo y no llama al servidor", async () => {
    const { container, getByRole, getByText } = renderPanel({ incident: reported, permissions: ["prevention:incidents:triage"] })
    await act(async () => { getByRole("button", { name: "Guardar triage" }).click() })

    expect(getByText("Describe las medidas inmediatas que se tomaron.")).toBeTruthy()
    expect(getByText("Escribe el fundamento de la clasificación (al menos 5 caracteres).")).toBeTruthy()
    expect(actions.triagePreventionIncidentAction).not.toHaveBeenCalled()

    // Completado lo que faltaba, el guardado sale y los avisos se van.
    fireEvent.change(field(container, "immediateMeasures"), { target: { value: "Se acordonó la zona y se detuvo el trabajo." } })
    fireEvent.change(field(container, "reason"), { target: { value: "Lesión menor sin tratamiento" } })
    await act(async () => { getByRole("button", { name: "Guardar triage" }).click() })
    await waitFor(() => expect(actions.triagePreventionIncidentAction).toHaveBeenCalledTimes(1))
    expect((actions.triagePreventionIncidentAction.mock.calls as unknown[][])[0]![0]).toMatchObject({
      incidentId: "inc-1", immediateMeasures: "Se acordonó la zona y se detuvo el trabajo.", reason: "Lesión menor sin tratamiento",
    })
  })
})

describe("F73: el responsable de la DIAT/DIEP solo puede ser quien abre datos reservados", () => {
  const reported = { id: "inc-1", status: "reported", version: 3, actualSeverity: "minor", potentialSeverity: "low", isFatalOrSerious: false, operationsSuspended: false, evacuated: false, immediateMeasures: null }
  const responsibles = [
    { id: "u-jefa", name: "Jefa de Prevención", email: "jefa@example.test", canSensitive: true },
    { id: "u-faena", name: "Prevencionista de faena", email: "faena@example.test", canSensitive: false },
  ]
  // jsdom no trae lo que Radix Select usa al abrir la lista.
  beforeAll(() => { Element.prototype.scrollIntoView ??= () => {}; Element.prototype.hasPointerCapture ??= () => false })
  const open = () => {
    const view = renderPanel({ incident: reported, responsibles, permissions: ["prevention:incidents:triage"] })
    fireEvent.keyDown(view.getByRole("combobox", { name: /Responsable DIAT/ }), { key: "Enter" })
    return view
  }

  it("quien no puede abrir datos reservados queda deshabilitado y con el motivo a la vista", async () => {
    const { findByRole } = open()
    const blocked = await findByRole("option", { name: /Prevencionista de faena/ })
    expect(blocked.textContent).toContain("no puede abrir datos reservados")
    expect(blocked.getAttribute("aria-disabled")).toBe("true")
    expect((await findByRole("option", { name: "Jefa de Prevención" })).getAttribute("aria-disabled")).not.toBe("true")
  })

  it("el triage se guarda con el primero que sí puede, no con quien no puede", async () => {
    const { container, getByRole } = renderPanel({ incident: reported, responsibles: [...responsibles].reverse(), permissions: ["prevention:incidents:triage"] })
    fireEvent.change(field(container, "immediateMeasures"), { target: { value: "Se acordonó la zona y se detuvo el trabajo." } })
    fireEvent.change(field(container, "reason"), { target: { value: "Lesión menor sin tratamiento" } })
    await act(async () => { getByRole("button", { name: "Guardar triage" }).click() })
    await waitFor(() => expect(actions.triagePreventionIncidentAction).toHaveBeenCalledTimes(1))
    expect((actions.triagePreventionIncidentAction.mock.calls as unknown[][])[0]![0]).toMatchObject({ notificationResponsibleUserId: "u-jefa" })
  })

  it("si nadie de la faena puede abrirlos, el formulario lo dice en vez de ofrecer solo «Sin asignar»", () => {
    const { container } = renderPanel({ incident: reported, responsibles: [responsibles[1]!], permissions: ["prevention:incidents:triage"] })
    expect(container.textContent).toContain("Nadie de esta faena puede abrir datos reservados")
  })
})

describe("M15: antes de cerrar, qué etapas del 1 al 5 quedarán sin registrar", () => {
  const verifying = { id: "inc-1", status: "pending_verification", version: 4, actualSeverity: "serious", potentialSeverity: "critical", isFatalOrSerious: false, operationsSuspended: false, evacuated: false, immediateMeasures: "Detenida" }
  const closer = { incident: verifying, permissions: ["prevention:incidents:close"], transition: { toStatus: "closed" as const, issues: [] } }
  const pendingStages = [
    { id: "declaraciones", number: 2, title: "Declaraciones" },
    { id: "calidad", number: 5, title: "Revisión de calidad" },
  ]
  const warning = () => document.querySelector('[role="status"]')

  it("lo advierte junto al cierre, con un enlace a cada etapa, y no bloquea el cierre", () => {
    const { getByRole } = renderPanel(closer)
    act(() => publishRe20UnrecordedStages(pendingStages))

    expect(warning()?.textContent).toContain("Si cierras ahora, quedarán sin registrar:")
    expect(warning()?.textContent).toContain("2. Declaraciones")
    expect(warning()?.textContent).toContain("5. Revisión de calidad")
    expect(warning()?.textContent).not.toContain("Aviso y preliminar")
    expect(getByRole("link", { name: "Abrir «Revisión de calidad»" })).toHaveAttribute("href", "/prevencion/incidentes/inc-1?etapa=calidad")
    // Es una advertencia: el cierre se habilita y sale con el mismo envío de siempre.
    expect(getByRole("button", { name: "Cerrar incidente" })).not.toBeDisabled()
  })

  it("convive con los faltantes que sí bloquean sin ocultarlos", () => {
    const { container, getByRole } = renderPanel({
      ...closer,
      transition: { toStatus: "closed", issues: [{ code: "sex_missing", message: "x", label: "Registrar el sexo de una persona del incidente (art. 73 DS 44)", target: "people" }] },
    })
    act(() => publishRe20UnrecordedStages(pendingStages))
    expect(container.textContent).toContain("Antes de cerrar el incidente falta:")
    expect(container.textContent).toContain("Si cierras ahora, quedarán sin registrar:")
    expect(getByRole("button", { name: "Cerrar incidente" })).toBeDisabled()
  })

  it("con las etapas 1 a 5 registradas, o sin expediente en la pantalla, no dice nada", () => {
    renderPanel(closer)
    expect(warning()).toBeNull()
    act(() => publishRe20UnrecordedStages([]))
    expect(warning()).toBeNull()
    act(() => publishRe20UnrecordedStages(pendingStages))
    expect(warning()).not.toBeNull()
    act(() => publishRe20UnrecordedStages([]))
    expect(warning()).toBeNull()
  })

  it("un enlace de etapa abre la etapa en el expediente de la pantalla, sin navegar", () => {
    const opened: string[] = []
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ stage: string; handled: boolean }>).detail
      opened.push(detail.stage)
      detail.handled = true
    }
    window.addEventListener("re20:open-stage", onOpen)
    try {
      const { getByRole } = renderPanel(closer)
      act(() => publishRe20UnrecordedStages(pendingStages))
      fireEvent.click(getByRole("link", { name: "Abrir «Declaraciones»" }))
      expect(opened).toEqual(["declaraciones"])
    } finally {
      window.removeEventListener("re20:open-stage", onOpen)
    }
  })

  it("solo se advierte donde se cierra: en otro estado, o sin permiso de cierre, no aparece", () => {
    const { rerender } = renderPanel({ incident: { ...verifying, status: "pending_capa" }, permissions: ["prevention:incidents:close"], transition: { toStatus: "pending_verification", issues: [] } })
    act(() => publishRe20UnrecordedStages(pendingStages))
    expect(warning()).toBeNull()
    rerender(<IncidentWorkflowPanel incident={verifying} notifications={[]} capa={[]} people={[]} responsibles={[]} permissions={["prevention:incidents:investigate"]} defaultTargetDate="2026-10-01" />)
    expect(warning()).toBeNull()
  })
})
