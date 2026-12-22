// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { listCreatorConnectors } from "@/lib/prevention/pdtp/creator-connectors"
import { GuidedActivityForm } from "./guided-activity-form"

const { mockSave, mockRefresh } = vi.hoisted(() => ({ mockSave: vi.fn(), mockRefresh: vi.fn() }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }))
vi.mock("@/app/(app)/prevencion/pdtp/actions", () => ({ savePdtpProgramActivityAction: mockSave }))

const RESPONSIBLES = [{ slug: "prevencionista", displayName: "Equipo de Prevención" }]
const CATALOG = [{
  id: "catalog-test",
  code: "PDT-TEST-ACTIVITY",
  title: "Verificar controles preventivos",
  description: "Verificar controles antes de iniciar la tarea",
  executionGuidance: "Registrar controles y conservar evidencia",
  status: "active" as const,
  currentRevision: 1,
}]

beforeEach(() => {
  window.localStorage.clear()
  mockSave.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const WORKER_EVENT = listCreatorConnectors().find((item) => item.key === "worker")!.supportedEvents[0]!.label

function renderForm(programId = "program-2027") {
  return render(<GuidedActivityForm programId={programId} programYear={Number(programId.slice(-4))} responsibleCatalog={RESPONSIBLES} catalogActivities={CATALOG} />)
}

function choose(triggerId: string, option: string) {
  fireEvent.click(document.getElementById(triggerId)!)
  fireEvent.click(screen.getByRole("option", { name: option }))
}

function answer(schedule: "Se repite" | "Cuando ocurra algo") {
  fireEvent.click(screen.getByRole("button", { name: /Seleccionar actividad$/ }))
  fireEvent.click(screen.getByRole("option", { name: /Verificar controles preventivos/ }))
  choose("guided-responsible", "Equipo de Prevención")
  fireEvent.click(screen.getByRole("radio", { name: schedule }))
  if (schedule === "Cuando ocurra algo") choose("guided-trigger-event", WORKER_EVENT)
  choose("guided-destination", "Con una inspección")
}

const save = () => fireEvent.click(screen.getByRole("button", { name: "Guardar actividad" }))
const openDetails = () => { screen.getByText("Ajustar detalles", { selector: "summary" }).closest("details")!.open = true }

describe("GuidedActivityForm", () => {
  it("explains that evidence is declared during planning and attached during execution", () => {
    renderForm()
    choose("guided-destination", "Con una inspección")

    // El respaldo y los recordatorios van en el único bloque plegado, con lo configurado a la vista.
    const summary = screen.getByText("Ajustar detalles", { selector: "summary" })
    expect(summary.closest("details")).not.toHaveAttribute("open")
    expect(screen.getByText("registro completado · pide respaldo · avisa 5 días antes")).toBeInTheDocument()
    expect(screen.getByText("Se requiere respaldo para acreditar")).toBeInTheDocument()
    expect(screen.getByText("Cómo se puede respaldar")).toBeInTheDocument()
    expect(screen.getByText(/Define aquí qué debe quedar respaldado/)).toBeInTheDocument()
    expect(screen.queryByText("Responsabilidades, evidencia y detalles opcionales")).toBeNull()
    expect(screen.queryByText("Instrumento específico")).toBeNull()
  })

  it("starts from prevention intent and previews a recurrence instead of a 48-cell editor", async () => {
    renderForm()

    for (const name of ["Una fecha límite", "Se repite", "Cuando se necesite", "Cuando ocurra algo"]) {
      expect(screen.getByRole("radio", { name })).toBeDefined()
    }
    expect(screen.queryByText("Ene")).toBeNull()

    answer("Se repite")
    expect(screen.getByText(/Cada mes: 12 veces en el programa/)).toBeDefined()
    save()

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({
      programId: "program-2027",
      source: { kind: "catalog", catalogActivityId: "catalog-test" },
      scheduleMode: "scheduled",
      recurrenceRule: expect.objectContaining({ frequency: "monthly", plannedQuantity: 1 }),
      scheduleDefinition: expect.objectContaining({ kind: "recurring", unit: "month" }),
      executionConfig: expect.objectContaining({ destinationConnectorKey: "inspections", accreditationBindingId: null }),
      // Planificar sin el instrumento: queda pendiente de vinculación y la medición sale del calendario, no de valores fijos.
      accreditation: { mode: "instrument" },
      measurement: expect.objectContaining({ indicatorMode: "planned_vs_completed", targetValue: null }),
      sheetCode: "pdtp_general",
    })))
    expect(mockRefresh).toHaveBeenCalled()
  })

  it("models event-triggered work with a deadline and no fabricated weekly quota", async () => {
    renderForm("program-2028")
    answer("Cuando ocurra algo")
    openDetails()
    fireEvent.change(screen.getByLabelText(/Explica el caso/), { target: { value: "Ingreso de un trabajador nuevo" } })
    fireEvent.change(screen.getByLabelText(/¿En cuánto tiempo hay que resolverlo\?/), { target: { value: "2" } })
    save()

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({
      scheduleMode: "triggered",
      recurrenceRule: null,
      triggerDescription: "Ingreso de un trabajador nuevo",
      scheduleDefinition: expect.objectContaining({ kind: "event", triggerConnectorKey: "worker", dueValue: 2 }),
    })))
  })

  it("permite expresar el plazo de un evento en horas", async () => {
    renderForm("program-2028")
    answer("Cuando ocurra algo")
    choose("guided-due-value-unit", "horas")
    fireEvent.change(screen.getByLabelText(/¿En cuánto tiempo hay que resolverlo\?/), { target: { value: "24" } })
    save()

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({
      scheduleDefinition: expect.objectContaining({ kind: "event", dueValue: 24, dueUnit: "hour" }),
    })))
  })

  it("preselecciona la actividad cuando Administración abre el creador anual", () => {
    render(
      <GuidedActivityForm
        programId="program-2027"
        responsibleCatalog={RESPONSIBLES}
        catalogActivities={CATALOG}
        initialCatalogActivityId="catalog-test"
      />,
    )

    expect(screen.getByRole("button", { name: /Verificar controles preventivos$/ })).toBeDefined()
    expect(screen.getByText("Verificar controles antes de iniciar la tarea")).toBeDefined()
  })

  it("permite configurar más de un recordatorio y conserva sus offsets", async () => {
    renderForm()
    answer("Se repite")
    openDetails()
    fireEvent.click(screen.getByRole("button", { name: "Agregar recordatorio" }))
    save()

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({
      reminderRules: [
        { offsetValue: -5, offsetUnit: "day" },
        { offsetValue: 0, offsetUnit: "day" },
      ],
    })))
  })
})
