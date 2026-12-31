// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { pdtpActivities, pdtpActivitySchedule } from "@/db/schema"
import { ActividadesTab } from "./builder-tabs"
import type { PdtpActivityLinkStateRow } from "./tabs/actividades-tab"

const { mockUpdate, mockBatchUpdate, mockSetObjective, mockRefresh } = vi.hoisted(() => ({
  mockUpdate: vi.fn(),
  mockBatchUpdate: vi.fn(),
  mockSetObjective: vi.fn(),
  mockRefresh: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh, push: vi.fn(), replace: vi.fn() }) }))
vi.mock("../../actions", () => ({
  updatePdtpActivityAction: mockUpdate,
  duplicatePdtpActivityAction: vi.fn(),
  batchUpdatePdtpActivitiesAction: mockBatchUpdate,
  setPdtpActivityObjectiveAction: mockSetObjective,
  deletePdtpActivityAction: vi.fn(),
  reorderPdtpActivitiesAction: vi.fn(),
  adoptLatestCatalogRevisionAction: vi.fn(),
}))

// «Configurar» abre el creador; aquí sólo importa qué le entrega la tabla.
vi.mock("@/components/prevention/pdtp-activity-creator", () => ({
  PdtpActivityCreator: (props: { initialActivity?: unknown; focusSection?: string; programWorksites?: unknown; canCreateCatalogActivity?: boolean; onCancel?: () => void }) => (
    <div
      data-testid="creator"
      data-focus={props.focusSection ?? ""}
      data-initial={JSON.stringify(props.initialActivity ?? null)}
      data-worksites={JSON.stringify(props.programWorksites ?? null)}
      data-can-correct-text={String(props.canCreateCatalogActivity ?? false)}
    >
      <button type="button" onClick={props.onCancel}>Cerrar creador</button>
    </div>
  ),
}))

const MONTHLY = { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 2 }

function makeActivity(overrides: Record<string, unknown> = {}) {
  return {
    id: "act-1",
    n: 1,
    activity: "Inspección de EPP",
    program: "Recorrido por faena",
    status: "active",
    scheduleMode: "scheduled",
    scheduleClassificationStatus: "confirmed",
    recurrenceRule: MONTHLY,
    triggerDescription: null,
    dueDays: null,
    notes: null,
    ...overrides,
  } as unknown as typeof pdtpActivities.$inferSelect
}

function openRowMenu(n: number) {
  fireEvent.pointerDown(screen.getByRole("button", { name: `Acciones de la actividad ${n}` }), { button: 0, ctrlKey: false })
}

function makeCells(cells: Array<[number, number, number]>) {
  return cells.map(([month, week, plannedQuantity]) => ({
    activityId: "act-1", month, week, plannedQuantity,
  })) as unknown as Array<typeof pdtpActivitySchedule.$inferSelect>
}

function renderTab(props: Partial<Parameters<typeof ActividadesTab>[0]> = {}) {
  return render(
    <ActividadesTab
      programId="program-1"
      programYear={2027}
      periodStart={null}
      periodEnd={null}
      activities={[makeActivity()]}
      schedule={makeCells([])}
      responsibleCatalog={[]}
      catalogActivities={[]}
      {...props}
    />,
  )
}

beforeEach(() => {
  mockUpdate.mockResolvedValue({ ok: true })
  mockBatchUpdate.mockResolvedValue({ ok: true })
  mockSetObjective.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("EditActivityDialog", () => {
  it("cuenta el impacto sobre el horizonte real del programa, no sobre 12 meses", () => {
    renderTab({ periodStart: "2027-04-01", periodEnd: "2027-09-30" })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))

    // Un programa de 6 meses genera 6 obligaciones con una regla mensual.
    expect(screen.getByText(/6 obligaciones calendarizadas/)).toBeInTheDocument()
    expect(screen.queryByText(/12 obligaciones/)).not.toBeInTheDocument()
  })

  it("editar el texto de una actividad con matriz manual no exige confirmar nada", () => {
    renderTab({ schedule: makeCells([[1, 1, 3], [7, 4, 2]]) })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))

    fireEvent.change(screen.getByLabelText("Actividad preventiva"), { target: { value: "Texto corregido" } })
    expect(screen.queryByLabelText(/se reemplazará la planificación/)).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled()
  })

  it("permite declarar la evidencia mínima al editar una actividad histórica", async () => {
    renderTab({ activities: [makeActivity({ evidenceRequirement: null })] })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))

    fireEvent.change(screen.getByLabelText("Evidencia mínima esperada"), { target: { value: "Acta firmada y fotografía" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))

    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({
      activityId: "act-1",
      evidenceRequirement: "Acta firmada y fotografía",
    })))
  })

  it("cambiar la frecuencia sobre una matriz manual exige confirmar y lo manda en el payload", async () => {
    renderTab({ schedule: makeCells([[1, 1, 3], [7, 4, 2]]) })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))

    fireEvent.change(screen.getByLabelText("Semana"), { target: { value: "3" } })

    const acknowledgement = screen.getByLabelText(/se reemplazará la planificación/)
    expect(screen.getByText(/2 semanas planificadas que no vienen de esta frecuencia/)).toBeInTheDocument()
    expect(screen.getByText(/cantidad planificada\s+pasa de 5 a 12/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled()

    fireEvent.click(acknowledgement)
    expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled()
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))

    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    expect(mockUpdate.mock.calls[0]![0]).toMatchObject({
      activityId: "act-1",
      scheduleReplaceConfirmed: true,
      recurrenceRule: { frequency: "monthly", weekOfMonth: 3 },
    })
  })

  it("conserva los meses de una recurrencia por meses seleccionados", async () => {
    const rule = { frequency: "custom", interval: 1, plannedQuantity: 1, weekOfMonth: 1, months: [3, 8] }
    renderTab({ activities: [makeActivity({ recurrenceRule: rule })] })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))

    // Los meses guardados se muestran marcados y sobreviven al guardado: antes
    // se descartaban y Zod rechazaba el payload, dejando la actividad ineditable.
    expect(screen.getByLabelText("Mar")).toBeChecked()
    expect(screen.getByLabelText("Ago")).toBeChecked()
    expect(screen.getByLabelText("Ene")).not.toBeChecked()

    fireEvent.click(screen.getByLabelText("Ene"))
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))

    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    expect(mockUpdate.mock.calls[0]![0].recurrenceRule).toMatchObject({ frequency: "custom", months: [1, 3, 8] })
  })
})

describe("«Editar» una actividad sin frecuencia guardada", () => {
  async function saveNotes() {
    fireEvent.change(screen.getByLabelText("Notas"), { target: { value: "Sólo una nota" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))
    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    return mockUpdate.mock.calls[0]![0] as Record<string, unknown>
  }

  it("sin semanas: lo dice, no preelige «Mensual» y corregir las notas no planifica nada", async () => {
    renderTab({ activities: [makeActivity({ recurrenceRule: null })] })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))

    expect(screen.getByRole("combobox", { name: "Cuándo se realiza" })).toHaveTextContent("Sin semanas todavía")
    expect(screen.queryByRole("combobox", { name: "Frecuencia" })).not.toBeInTheDocument()

    const payload = await saveNotes()
    expect(payload).toMatchObject({ notes: "Sólo una nota" })
    for (const key of ["scheduleMode", "scheduleClassificationStatus", "recurrenceRule", "dueDays", "triggerDescription"]) {
      expect(payload).not.toHaveProperty(key)
    }
  })

  it("con semanas a mano: lo dice, deja guardar sin confirmar y no las reemplaza", async () => {
    renderTab({ activities: [makeActivity({ recurrenceRule: null })], schedule: makeCells([[1, 1, 3], [7, 4, 2]]) })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))

    expect(screen.getByRole("combobox", { name: "Cuándo se realiza" })).toHaveTextContent("Semanas marcadas a mano")
    expect(screen.queryByLabelText(/se reemplazará la planificación/)).not.toBeInTheDocument()

    const payload = await saveNotes()
    expect(payload).not.toHaveProperty("recurrenceRule")
    expect(payload).not.toHaveProperty("scheduleMode")
  })

  it("una importada «por confirmar» se confirma al guardar sin tocar nada, y el diálogo lo dice", async () => {
    renderTab({ activities: [makeActivity({ recurrenceRule: null, scheduleMode: "on_demand", scheduleClassificationStatus: "needs_review" })] })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))
    expect(screen.getByText(/Falta confirmarlo/)).toBeInTheDocument()

    const payload = await saveNotes()
    expect(payload).toMatchObject({ scheduleMode: "on_demand", scheduleClassificationStatus: "confirmed", dueDays: 5 })
    expect(payload).not.toHaveProperty("recurrenceRule")
  })

  it("si además tiene semanas marcadas, confirmarla no las reemplaza", async () => {
    renderTab({
      activities: [makeActivity({ recurrenceRule: null, scheduleClassificationStatus: "needs_review" })],
      schedule: makeCells([[1, 1, 3], [7, 4, 2]]),
    })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))
    expect(screen.queryByLabelText(/se reemplazará la planificación/)).not.toBeInTheDocument()

    const payload = await saveNotes()
    expect(payload).toMatchObject({ scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed" })
    expect(payload).not.toHaveProperty("recurrenceRule")
    expect(payload).not.toHaveProperty("scheduleReplaceConfirmed")
  })

  it("al elegir «Con frecuencia» sí la escribe, y pide confirmar con la concordancia correcta", async () => {
    renderTab({ activities: [makeActivity({ recurrenceRule: null })], schedule: makeCells([[1, 1, 3]]) })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))
    fireEvent.click(screen.getByRole("combobox", { name: "Cuándo se realiza" }))
    fireEvent.click(screen.getByRole("option", { name: "Con frecuencia" }))

    expect(screen.getByText(/1 semana planificada que no viene de esta frecuencia/)).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText(/se reemplazará la planificación/))
    const payload = await saveNotes()
    expect(payload).toMatchObject({ scheduleMode: "scheduled", recurrenceRule: { frequency: "monthly" }, scheduleReplaceConfirmed: true })
  })
})

describe("«Corregir» desde el Centro (`?corregir=`)", () => {
  afterEach(() => window.history.replaceState(null, "", "/"))

  it("abre el formulario de una actividad anterior, sin pasar por el editor antiguo", () => {
    window.history.replaceState(null, "", "/?seccion=actividades&corregir=act-1")
    renderTab({ activities: [makeActivity({ recurrenceRule: null })] })
    expect(JSON.parse(screen.getByTestId("creator").getAttribute("data-initial")!)).toMatchObject({ id: "act-1" })
  })

  it("sin el parámetro no abre nada", () => {
    renderTab()
    expect(screen.queryByTestId("creator")).not.toBeInTheDocument()
  })
})

describe("BatchEditActivitiesDialog", () => {
  const OBJECTIVES = [{ id: "objective-1", code: "1", name: "Objetivo Uno" }] as unknown as Parameters<typeof ActividadesTab>[0]["objectives"]

  it("con una sola actividad el título va en singular", () => {
    renderTab()
    fireEvent.click(screen.getByLabelText("Seleccionar actividad 1"))
    fireEvent.click(screen.getByRole("button", { name: "Editar selección" }))
    expect(screen.getByRole("heading", { name: "Editar 1 actividad" })).toBeInTheDocument()
  })

  it("envía el cambio de objetivo en el mismo POST atómico de batchUpdatePdtpActivitiesAction, no en llamadas sueltas por actividad", async () => {
    renderTab({
      activities: [makeActivity({ id: "act-1", n: 1 }), makeActivity({ id: "act-2", n: 2 })],
      objectives: OBJECTIVES,
    })

    fireEvent.click(screen.getByLabelText("Seleccionar actividad 1"))
    fireEvent.click(screen.getByLabelText("Seleccionar actividad 2"))
    fireEvent.click(screen.getByRole("button", { name: "Editar selección" }))

    fireEvent.click(screen.getByRole("combobox", { name: "Cambiar objetivo" }))
    fireEvent.click(screen.getByRole("option", { name: "1 · Objetivo Uno" }))
    fireEvent.click(screen.getByRole("button", { name: "Aplicar cambios" }))

    await vi.waitFor(() => expect(mockBatchUpdate).toHaveBeenCalledTimes(1))
    expect(mockBatchUpdate).toHaveBeenCalledWith(expect.objectContaining({
      activityIds: ["act-1", "act-2"],
      objectiveId: "objective-1",
    }))
    // Regresión: antes esto disparaba un `setPdtpActivityObjectiveAction` por
    // actividad seleccionada, sin atomicidad.
    expect(mockSetObjective).not.toHaveBeenCalled()
  })
})

const MODERN_DEFINITION = { version: 1, kind: "recurring", startDate: "2027-01-01", endDate: "2027-12-31", every: 1, unit: "month", dayOfMonth: 1, plannedQuantity: 1 }

function linkState(activityId: string, state: PdtpActivityLinkStateRow["state"], reason: string, nextAction: string | null): PdtpActivityLinkStateRow {
  return { activityId, state, reason, nextAction }
}

describe("estado de vinculación por actividad", () => {
  const activities = [
    makeActivity({ id: "act-ok", n: 1, activity: "Actividad configurada", scheduleDefinition: MODERN_DEFINITION }),
    makeActivity({ id: "act-link", n: 2, activity: "Capacitar conductores", scheduleDefinition: MODERN_DEFINITION }),
    makeActivity({ id: "act-fix", n: 3, activity: "Actividad inválida", scheduleDefinition: MODERN_DEFINITION }),
    makeActivity({ id: "act-manual", n: 4, activity: "Actividad con constancia", scheduleDefinition: MODERN_DEFINITION }),
    makeActivity({ id: "act-legacy", n: 5, activity: "Actividad histórica", scheduleDefinition: { version: 1, kind: "legacy_grid" } }),
  ]
  const linkStates = [
    linkState("act-ok", "configured", "Acredita hoy.", null),
    linkState("act-link", "pending_link", "Falta vincular un curso.", "link"),
    linkState("act-fix", "invalid", "El destino no admite el evento elegido.", "fix"),
    linkState("act-manual", "manual", "Se acredita con constancia.", "manual"),
    linkState("act-legacy", "pending_link", "Falta vincular un curso.", "link"),
  ]

  it("marca sólo las filas que necesitan atención, con el estado en palabras y la acción que lo resuelve", () => {
    renderTab({ activities, linkStates })
    expect(screen.getAllByText("Pendiente de vinculación")).toHaveLength(2)
    expect(screen.getByText("Configuración inválida")).toBeInTheDocument()
    // Lo normal no se rotula en cada fila.
    expect(screen.queryByText("Configurada")).toBeNull()
    expect(screen.queryByText("Acreditación manual")).toBeNull()
    expect(screen.getByRole("button", { name: "Vincular la actividad 2" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Corregir la actividad 3 en el Centro de vinculaciones" })).toHaveAttribute(
      "href",
      "/prevencion/pdtp/program-1/habilitacion?pestana=actividades&actividad=act-fix",
    )
  })

  it("«Vincular» abre «Editar» ya parado en «¿Cómo se acredita?»", () => {
    renderTab({ activities, linkStates })
    fireEvent.click(screen.getByRole("button", { name: "Vincular la actividad 2" }))
    expect(screen.getByRole("dialog", { name: /Editar actividad N°2/ })).toBeInTheDocument()
    expect(screen.getByTestId("creator")).toHaveAttribute("data-focus", "accreditation")
    expect(JSON.parse(screen.getByTestId("creator").getAttribute("data-initial")!).id).toBe("act-link")
  })

  it("«Editar» a secas no baja a la sección", () => {
    renderTab({ activities, linkStates })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))
    expect(screen.getByTestId("creator")).toHaveAttribute("data-focus", "")
  })

  it("«Editar» deja corregir el texto sólo a quien puede publicar en el catálogo", () => {
    renderTab({ activities, linkStates, canCreateCatalogActivity: true })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))
    expect(screen.getByTestId("creator")).toHaveAttribute("data-can-correct-text", "true")
    cleanup()

    renderTab({ activities, linkStates })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 1" }))
    expect(screen.getByTestId("creator")).toHaveAttribute("data-can-correct-text", "false")
  })

  it("una actividad histórica, sin el formulario nuevo, lleva al Centro de vinculaciones", () => {
    renderTab({ activities, linkStates })
    expect(screen.getByRole("link", { name: "Vincular la actividad 5 en el Centro de vinculaciones" })).toHaveAttribute(
      "href",
      "/prevencion/pdtp/program-1/habilitacion?pestana=actividades&actividad=act-legacy",
    )
  })

  it("filtra «Requiere tu atención» y se apaga solo cuando ya no queda nada", () => {
    const { rerender } = renderTab({ activities, linkStates })
    expect(screen.getByRole("button", { name: /^Todas\s*5$/ })).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(screen.getByRole("button", { name: /^Requiere tu atención\s*3$/ }))
    expect(screen.queryByText("Actividad configurada")).toBeNull()
    expect(screen.getByText("Capacitar conductores")).toBeInTheDocument()
    expect(screen.getByText("Actividad inválida")).toBeInTheDocument()

    rerender(
      <ActividadesTab
        programId="program-1"
        programYear={2027}
        periodStart={null}
        periodEnd={null}
        activities={activities}
        schedule={makeCells([])}
        responsibleCatalog={[]}
        catalogActivities={[]}
        linkStates={linkStates.map((row) => ({ ...row, state: "configured" as const, nextAction: null }))}
      />,
    )
    expect(screen.queryByRole("button", { name: /Requiere tu atención/ })).toBeNull()
    expect(screen.getByText("Actividad configurada")).toBeInTheDocument()
  })

  it("sin estados la tabla se ve como antes", () => {
    renderTab({ activities })
    expect(screen.queryByText("Pendiente de vinculación")).toBeNull()
    expect(screen.queryByRole("button", { name: /Requiere tu atención/ })).toBeNull()
  })

  it("«Subir» sigue moviendo la actividad correcta aunque haya un filtro activo", async () => {
    const mockReorder = vi.fn().mockResolvedValue({ ok: true })
    const actions = await import("../../actions")
    ;(actions.reorderPdtpActivitiesAction as unknown as ReturnType<typeof vi.fn>).mockImplementation(mockReorder)
    renderTab({ activities, linkStates })
    fireEvent.click(screen.getByRole("button", { name: /^Requiere tu atención\s*3$/ }))
    openRowMenu(2)
    fireEvent.click(screen.getByRole("menuitem", { name: "Subir" }))
    await vi.waitFor(() => expect(mockReorder).toHaveBeenCalled())
    // «Capacitar conductores» era la segunda de la lista completa: sube a la primera.
    expect(mockReorder.mock.calls[0]![0].orderedIds.slice(0, 2)).toEqual(["act-link", "act-ok"])
  })
})

describe("«Editar» entrega lo guardado al creador", () => {
  it("cómo se acredita, cómo se mide y las faenas donde vincular", () => {
    const activity = makeActivity({
      id: "act-cfg",
      n: 7,
      scheduleDefinition: MODERN_DEFINITION,
      indicatorMode: "coverage",
      coverageCounting: "distinct_subjects",
      targetValue: 85,
      subjectSource: "trabajadores_capacidad",
      subjectCapabilityCodes: ["drives_vehicle"],
    })
    renderTab({
      activities: [activity],
      programWorksites: [{ id: "ws-1", name: "Faena Norte" }],
      activityExecutionConfigs: [{
        activityId: "act-cfg",
        destinationConnectorKey: "training",
        accreditationBindingId: "binding-1",
        completionPolicy: "source_completed",
        evidenceRequired: true,
        acceptedEvidenceKinds: ["file"],
        accreditationMode: "native_event",
        completionEventKey: "training:algo",
      }] as unknown as Parameters<typeof ActividadesTab>[0]["activityExecutionConfigs"],
    })
    fireEvent.click(screen.getByRole("button", { name: "Editar la actividad 7" }))
    const initial = JSON.parse(screen.getByTestId("creator").getAttribute("data-initial")!)
    expect(initial.executionConfig).toMatchObject({ destinationConnectorKey: "training", accreditationBindingId: "binding-1", accreditationMode: "native_event", completionEventKey: "training:algo" })
    expect(initial.measurement).toEqual({
      indicatorMode: "coverage",
      coverageCounting: "distinct_subjects",
      targetValue: 85,
      subjectSource: "trabajadores_capacidad",
      subjectCapabilityCodes: ["drives_vehicle"],
    })
    expect(JSON.parse(screen.getByTestId("creator").getAttribute("data-worksites")!)).toEqual([{ id: "ws-1", name: "Faena Norte" }])
  })
})

describe("la lista de actividades", () => {
  it("cada fila dice quién responde, para cuándo y qué meta tiene", () => {
    renderTab({
      activities: [
        makeActivity({
          id: "act-goal", n: 1, responsibleDisplay: "Prevencionista",
          scheduleDefinition: { version: 1, kind: "one_time", date: "2027-09-30" },
          indicatorMode: "coverage", targetValue: 90, subjectSource: "trabajadores_capacidad", subjectCapabilityCodes: ["drives_vehicle"],
        }),
        makeActivity({
          id: "act-event", n: 2,
          scheduleDefinition: { version: 1, kind: "event", triggerConnectorKey: "training", triggerEventKey: "hire", dueValue: 5, dueUnit: "day" },
        }),
        makeActivity({ id: "act-old", n: 3 }),
      ],
      schedule: makeCells([[1, 1, 3], [7, 4, 2]]).map((cell) => ({ ...cell, activityId: "act-old" })),
      capabilities: [{ code: "drives_vehicle", name: "Conduce vehículos" }],
      connectors: [{ key: "training", supportedEvents: [{ key: "hire", label: "Ingreso de trabajador" }] }] as unknown as Parameters<typeof ActividadesTab>[0]["connectors"],
    })
    expect(screen.getByText("Responde Prevencionista · Hasta el 30-09-2027 · Meta 90 % de las personas con «Conduce vehículos»")).toBeInTheDocument()
    expect(screen.getByText("Cuando ocurra «Ingreso de trabajador», en 5 días")).toBeInTheDocument()
    expect(screen.getByText("2 semanas planificadas")).toBeInTheDocument()
    expect(screen.queryByText("Guía de ejecución")).toBeNull()
  })

  it("«Rev.» sólo se menciona, en palabras, cuando hay un texto nuevo que usar", () => {
    const catalog = [{ id: "cat-1", title: "Inspección de EPP", currentRevision: 2 }] as unknown as Parameters<typeof ActividadesTab>[0]["catalogActivities"]
    renderTab({
      activities: [makeActivity({ n: 1, catalogActivityId: "cat-1", catalogRevision: 1 })],
      catalogActivities: catalog,
    })
    expect(screen.getByText("Hay un texto nuevo en el catálogo")).toBeInTheDocument()
    expect(screen.queryByText(/Rev\./)).toBeNull()
    openRowMenu(1)
    expect(screen.getByRole("menuitem", { name: "Usar el texto nuevo" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Duplicar" })).toBeNull()
  })

  describe("buscador", () => {
    const activities = [
      makeActivity({ id: "act-a", n: 7, activity: "Inspección de extintores", responsibleDisplay: "Prevencionista de faena" }),
      makeActivity({ id: "act-b", n: 17, activity: "Charla a conductores", responsibleDisplay: "Supervisor" }),
      makeActivity({ id: "act-c", n: 70, activity: "Simulacro de evacuación", responsibleDisplay: "Supervisor" }),
    ]
    const type = (value: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Buscar actividad" }), { target: { value } })
    const shown = () => screen.getAllByRole("button", { name: /^Editar la actividad/ }).map((button) => button.getAttribute("aria-label"))

    it("busca por nombre sin tildes ni orden, por responsable y por N° exacto", () => {
      renderTab({ activities })
      type("EXTINTORES inspeccion")
      expect(shown()).toEqual(["Editar la actividad 7"])
      type("supervisor")
      expect(shown()).toEqual(["Editar la actividad 17", "Editar la actividad 70"])
      type("7")
      expect(shown()).toEqual(["Editar la actividad 7"])
      type("N° 17")
      expect(shown()).toEqual(["Editar la actividad 17"])
      expect(screen.getByText("1 actividad encontrada")).toBeInTheDocument()
    })

    it("busca por el título que se ve, aunque el texto de la actividad diga otra cosa", () => {
      renderTab({ activities, adoptedTitles: { "act-c": "Ejercicio de emergencia" } })
      type("ejercicio")
      expect(shown()).toEqual(["Editar la actividad 70"])
    })

    it("sin coincidencias lo dice y devuelve a la lista completa", () => {
      renderTab({ activities })
      type("montacargas")
      expect(screen.getByText("Ninguna actividad coincide con «montacargas»")).toBeInTheDocument()
      fireEvent.click(screen.getByRole("button", { name: "Ver todas" }))
      expect(shown()).toHaveLength(3)
    })

    it("mientras se busca no ofrece «Subir» ni «Bajar»: moverían la fila entre otras que no se ven", () => {
      renderTab({ activities })
      type("charla")
      openRowMenu(17)
      expect(screen.queryByRole("menuitem", { name: "Subir" })).toBeNull()
      expect(screen.getByRole("menuitem", { name: "Retirar" })).toBeInTheDocument()
    })

    it("avisa que hay seleccionadas que la búsqueda dejó fuera", () => {
      renderTab({ activities })
      fireEvent.click(screen.getByLabelText("Seleccionar actividad 7"))
      type("charla")
      expect(screen.getByText("1 actividad seleccionada (1 fuera de esta lista)")).toBeInTheDocument()
    })
  })

  it("sin actividades ofrece «Agregar actividad»", () => {
    const onAdd = vi.fn()
    renderTab({ activities: [], onAdd })
    fireEvent.click(screen.getByRole("button", { name: "Agregar actividad" }))
    expect(onAdd).toHaveBeenCalled()
  })

  it("la recién agregada se ve aunque el filtro la ocultara, destacada y con el foco", () => {
    const activities = [
      makeActivity({ id: "act-ok", n: 1, activity: "Actividad configurada" }),
      makeActivity({ id: "act-link", n: 2, activity: "Capacitar conductores" }),
    ]
    const linkStates = [linkState("act-link", "pending_link", "Falta vincular un curso.", "link")]
    const props = { programId: "program-1", programYear: 2027, periodStart: null, periodEnd: null, activities, schedule: makeCells([]), responsibleCatalog: [], catalogActivities: [], linkStates }
    const { rerender } = render(<ActividadesTab {...props} />)
    fireEvent.click(screen.getByRole("button", { name: /^Requiere tu atención\s*1$/ }))
    expect(screen.queryByText("Actividad configurada")).toBeNull()

    rerender(<ActividadesTab {...props} savedActivity={{ activityId: "act-ok", title: "Actividad configurada" }} />)
    expect(screen.getByText("Actividad configurada")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Editar la actividad 1" })).toHaveFocus()
    expect(screen.getByRole("row", { name: /Actividad configurada/ })).toHaveAttribute("data-highlight")
  })
})
