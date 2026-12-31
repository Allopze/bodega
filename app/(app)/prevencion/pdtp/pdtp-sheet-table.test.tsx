// @vitest-environment jsdom
import type * as React from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { PdtpSheetTable } from "./pdtp-sheet-table"
import { PdtpExecutionForm } from "./pdtp-execution-form"
import type { PdtpSheetView } from "@/lib/services/prevention-pdtp"
import type { PdtpPeriod } from "@/lib/services/pdtp/period"

vi.mock("./actions", () => ({
  markPdtpExecutionFormAction: vi.fn(),
  approvePdtpExecutionAction: vi.fn(),
  // Las fechas se piden al abrir «Declarar desvío»; acá sólo importa qué se ofrece.
  listPdtpScheduledOutcomeDatesAction: vi.fn(() => new Promise(() => {})),
}))

const routerReplace = vi.hoisted(() => vi.fn())
const nav = vi.hoisted(() => ({ query: "" }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: routerReplace }),
  usePathname: () => "/prevencion/pdtp/actividades",
  useSearchParams: () => new URLSearchParams(nav.query),
}))

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  routerReplace.mockClear()
  nav.query = ""
})

const CURRENT_PERIOD: PdtpPeriod = { year: 2026, month: 7, week: 2 }

function makeActivity(
  id: string,
  n: string,
  activity: string,
  monthlyPlanned: number[],
  monthlyExecuted: number[],
  executions: PdtpSheetView["activities"][number]["executions"] = [],
  notes: string | null = null,
  // Por defecto igual a `monthlyExecuted`: la mayoría de los fixtures de este
  // archivo no distingue estado de ejecución, y antes de la ronda 2/5 de la
  // tarea 1.4 no hacía falta. Un test que sí quiera modelar una ejecución
  // `submitted` sin aprobar pasa un arreglo distinto acá (ver "filtro 'En
  // cero'" más abajo) — `effectiveMonthlyExecuted` (lo que muestra la tabla)
  // no cambia, solo lo que ve `isPdtpActivityZeroThisMonth`.
  approvedMonthlyExecuted: number[] = monthlyExecuted,
  /** Desvíos activos de la actividad (Fase 3). Vacío en casi todos los
   *  fixtures: sólo el describe de "no realizada" los necesita. */
  deviations: PdtpSheetView["activities"][number]["deviations"] = [],
): PdtpSheetView["activities"][number] {
  const totalPlanned = monthlyPlanned.reduce((s, v) => s + v, 0)
  const totalExecuted = monthlyExecuted.reduce((s, v) => s + v, 0)
  const schedule = monthlyPlanned.flatMap((plannedQuantity, index) => plannedQuantity > 0
    ? [{ month: index + 1, week: 2, plannedQuantity }]
    : [])
  return {
    id,
    n,
    activity,
    program: "Programa X",
    responsibleDisplay: "Responsable X",
    schedule,
    effectiveSchedule: schedule,
    monthlyPlanned,
    monthlyExecuted,
    effectiveMonthlyPlanned: monthlyPlanned,
    effectiveMonthlyExecuted: monthlyExecuted,
    approvedMonthlyExecuted,
    monthlyNotPerformed: Array.from({ length: 12 }, (_, index) => deviations.filter(
      (deviation) => deviation.kind === "not_performed" && deviation.month === index + 1,
    ).length),
    deviations,
    totalPlanned,
    totalExecuted,
    effectiveTotalPlanned: totalPlanned,
    effectiveTotalExecuted: totalExecuted,
    countedTotalExecuted: totalExecuted,
    effectiveCountedTotalExecuted: totalExecuted,
    executions,
    notes,
  } as unknown as PdtpSheetView["activities"][number]
}

const ZERO12 = Array.from({ length: 12 }, () => 0)

function withPlanned(month: number, value: number) {
  const arr = [...ZERO12]
  arr[month - 1] = value
  return arr
}

function makeView(activities: PdtpSheetView["activities"]): PdtpSheetView {
  return {
    program: {} as PdtpSheetView["program"],
    sheet: {} as PdtpSheetView["sheet"],
    activities,
    monthlyTotals: Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      planned: 0,
      executed: 0,
      percent: null,
    })),
  }
}

describe("PdtpSheetTable — weekly filter", () => {
  const executedActivity = makeActivity("act-executed", "1", "Actividad ejecutada", withPlanned(7, 1), withPlanned(7, 1))
  const pendingActivity = makeActivity("act-pending", "2", "Actividad pendiente", withPlanned(7, 1), ZERO12)
  const overdueActivity = makeActivity(
    "act-overdue",
    "3",
    "Actividad atrasada",
    [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
    ZERO12,
  )
  const notScheduledActivity = makeActivity("act-not-scheduled", "4", "Actividad sin plan este mes", ZERO12, ZERO12)

  it("includes only activities planned for the current week and shows their status chip", () => {
    const view = makeView([executedActivity, pendingActivity, overdueActivity, notScheduledActivity])
    render(<PdtpSheetTable view={view} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("Actividad ejecutada")).toBeDefined()
    expect(screen.getByText("Actividad pendiente")).toBeDefined()
    expect(screen.getByText("Actividad atrasada")).toBeDefined()
    expect(screen.queryByText("Actividad sin plan este mes")).toBeNull()

    const executedRow = screen.getByText("Actividad ejecutada").closest("tr")!
    const pendingRow = screen.getByText("Actividad pendiente").closest("tr")!
    const overdueRow = screen.getByText("Actividad atrasada").closest("tr")!
    expect(within(executedRow).getByText("Ejecutada")).toBeDefined()
    expect(within(pendingRow).getByText("Pendiente")).toBeDefined()
    // Badge now shows "Atrasada · N meses sin cumplir" when there are overdue months
    expect(within(overdueRow).getByText(/Atrasada/)).toBeDefined()
  })

  it("applies a status filter received from the viewer URL", () => {
    const view = makeView([executedActivity, pendingActivity, overdueActivity])
    render(<PdtpSheetTable view={view} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" initialStatusFilter="pending" />)

    expect(screen.getByText("Actividad pendiente")).toBeDefined()
    expect(screen.queryByText("Actividad ejecutada")).toBeNull()
    expect(screen.queryByText("Actividad atrasada")).toBeNull()
  })

  it("renders a friendly empty state when nothing is planned for the current week", () => {
    const view = makeView([notScheduledActivity])
    render(<PdtpSheetTable view={view} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("No hay actividades planificadas para esta semana.")).toBeDefined()
    expect(screen.queryByText("Actividad sin plan este mes")).toBeNull()
  })

  it("excludes activities planned later in the same month", () => {
    const thisWeek = makeActivity("act-this-week", "5", "Actividad de esta semana", withPlanned(7, 1), ZERO12)
    const laterWeek = makeActivity("act-later-week", "6", "Actividad de otra semana", withPlanned(7, 1), ZERO12)
    laterWeek.schedule = [{ month: 7, week: 3, plannedQuantity: 1 }] as never
    laterWeek.effectiveSchedule = laterWeek.schedule
    const view = makeView([thisWeek, laterWeek])

    render(<PdtpSheetTable view={view} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("Actividad de esta semana")).toBeDefined()
    expect(screen.queryByText("Actividad de otra semana")).toBeNull()
  })

  it("shows the 'Registrar' trigger button when canExecute and worksiteId are provided", () => {
    const view = makeView([pendingActivity])
    render(
      <PdtpSheetTable
        view={view}
        viewMode="semana"
        currentPeriod={CURRENT_PERIOD}
        sheetCode="pdtp_general"
        canExecute
        worksiteId="ws-1"
      />,
    )

    // The execution form is now a Dialog; the trigger button should be visible per activity.
    // Form internals (month/week defaults) are tested at the PdtpExecutionForm component level.
    const registerBtns = screen.getAllByText("Registrar")
    expect(registerBtns.length).toBeGreaterThan(0)
  })

  it("annual mode shows every activity, including ones with nothing planned this month", () => {
    const view = makeView([executedActivity, notScheduledActivity])
    render(<PdtpSheetTable view={view} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("Actividad ejecutada")).toBeDefined()
    expect(screen.getByText("Actividad sin plan este mes")).toBeDefined()
    expect(screen.getByText("No programada este mes")).toBeDefined()
  })

  it("una actividad con fecha propia muestra su título y cuándo se hace, no «No programada este mes»", () => {
    const own = {
      ...makeActivity("act-own", "9", "Verificar que cada botiquín tenga sus insumos vigentes.", ZERO12, ZERO12),
      displayTitle: "Revisar botiquines",
      scheduleDefinition: { version: 1, kind: "recurring", startDate: "2026-01-01", endDate: "2026-12-31", every: 1, unit: "month", dayOfMonth: 1 },
    } as unknown as PdtpSheetView["activities"][number]
    render(<PdtpSheetTable view={makeView([own])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("Revisar botiquines")).toBeInTheDocument()
    expect(screen.getByText("Verificar que cada botiquín tenga sus insumos vigentes.")).toBeInTheDocument()
    expect(screen.getByText("Cada mes")).toBeInTheDocument()
    expect(screen.queryByText("No programada este mes")).toBeNull()
  })

  it("el detalle por faena tampoco dice «No programada este mes» si la actividad tiene fecha propia", () => {
    const own = {
      ...makeActivity("act-own", "9", "Revisar botiquines", ZERO12, ZERO12),
      scheduleDefinition: { version: 1, kind: "recurring", startDate: "2026-01-01", endDate: "2026-12-31", every: 1, unit: "month", dayOfMonth: 1 },
      worksiteSummaries: [
        { worksiteId: "ws-1", planned: 0, executed: 0, status: "not_scheduled", overdueMonths: 0, historicalPlanned: 0, historicalExecuted: 0 },
        { worksiteId: "ws-2", planned: 0, executed: 2, status: "not_scheduled", overdueMonths: 0, historicalPlanned: 0, historicalExecuted: 2 },
      ],
    } as unknown as PdtpSheetView["activities"][number]
    render(<PdtpSheetTable view={makeView([own])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" aggregateWorksiteNames={{ "ws-1": "Teno", "ws-2": "Cholguán" }} />)

    expect(screen.getByText("Teno: Cada mes")).toBeInTheDocument()
    expect(screen.getByText("Cholguán: ejecutado 2 · Cada mes")).toBeInTheDocument()
    expect(screen.queryByText(/No programada este mes/)).toBeNull()
  })

  it("el detalle por faena de una actividad con fecha propia muestra su plan y lo ejecutado", () => {
    const own = {
      ...makeActivity("act-own", "9", "Revisar botiquines", ZERO12, ZERO12),
      scheduleDefinition: { version: 1, kind: "recurring", startDate: "2026-01-01", endDate: "2026-12-31", every: 1, unit: "month", dayOfMonth: 1 },
      worksiteSummaries: [
        { worksiteId: "ws-1", planned: 9, executed: 2, status: "not_scheduled", overdueMonths: 0, historicalPlanned: 12, historicalExecuted: 2 },
      ],
    } as unknown as PdtpSheetView["activities"][number]
    render(<PdtpSheetTable view={makeView([own])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" aggregateWorksiteNames={{ "ws-1": "Teno" }} />)

    expect(screen.getByText(/^Teno: Plan \d+ · ejecutado 2 · Cada mes$/)).toBeInTheDocument()
  })

  it("con plan este mes muestra el estado y, debajo, cuándo se hace", () => {
    const own = {
      ...makeActivity("act-own", "9", "Revisar botiquines", withPlanned(7, 1), ZERO12),
      scheduleDefinition: { version: 1, kind: "recurring", startDate: "2026-01-01", endDate: "2026-12-31", every: 1, unit: "month", dayOfMonth: 10 },
    } as unknown as PdtpSheetView["activities"][number]
    render(<PdtpSheetTable view={makeView([own])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    const row = within(screen.getByText("Revisar botiquines").closest("tr")!)
    expect(row.getByText("Pendiente")).toBeInTheDocument()
    expect(row.getByText("Cada mes")).toBeInTheDocument()
  })

  describe("una actividad retirada (F125)", () => {
    // Hoy es julio, semana 2: el 8 de julio.
    const retiredOn = (from: string | null, monthlyPlanned = withPlanned(7, 1)) => ({
      ...makeActivity("act-ret", "9", "Revisar botiquines", monthlyPlanned, ZERO12),
      status: "retired",
      retiredEffectiveFrom: from,
    }) as unknown as PdtpSheetView["activities"][number]
    const everything = {
      canExecute: true, canManageProgram: true, canManageAssignees: true, worksiteId: "ws-1", today: "2026-07-08",
      occurrencePermissions: { canDeclareNotApplicable: true, canCancel: true },
    }
    const buttonsOf = (activity: PdtpSheetView["activities"][number], viewMode: "semana" | "anual", activatedAt: string | null = null) => {
      const view = makeView([activity])
      const { unmount } = render(<PdtpSheetTable view={{ ...view, program: { ...view.program, activatedAt } } as PdtpSheetView} viewMode={viewMode} currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" {...everything} />)
      const names = within(screen.getByText("Revisar botiquines").closest("tr")!).queryAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)
      unmount()
      return names
    }

    it("sin semanas anteriores al retiro no ofrece nada que el servidor vaya a rechazar", () => {
      expect(buttonsOf(retiredOn("2026-01-01"), "anual")).toEqual([])
      expect(buttonsOf(retiredOn(null), "anual")).toEqual([])
      expect(buttonsOf(retiredOn("2026-01-01"), "semana")).toEqual([])
      // Se retiró antes de que el programa se activara.
      expect(buttonsOf(retiredOn("2026-03-01"), "anual", "2026-04-10T12:00:00.000Z")).toEqual([])
    })

    it("lo anterior al retiro se puede registrar o justificar tarde, pero no asignar ni fijarle una meta", () => {
      expect(buttonsOf(retiredOn("2026-06-01"), "anual")).toEqual(["Registrar"])
      expect(buttonsOf(retiredOn("2026-06-01"), "semana")).toEqual(["Registrar", "Declarar desvío en la actividad N°9"])
    })

    it("si el retiro todavía no rige, sólo deja de poder asignarse", () => {
      const names = buttonsOf(retiredOn("2026-09-01"), "anual")
      expect(names).toEqual(["Registrar", "Fijar meta por faena de la actividad N°9"])
      expect(buttonsOf({ ...retiredOn("2026-09-01"), status: "active" } as PdtpSheetView["activities"][number], "anual")).toHaveLength(names.length + 1)
    })
  })

  describe("una actividad con fechas propias", () => {
    const own = {
      ...makeActivity("act-own", "9", "Revisar botiquines", withPlanned(7, 1), ZERO12),
      scheduleDefinition: { version: 1, kind: "recurring", startDate: "2026-01-01", endDate: "2026-12-31", every: 1, unit: "month", dayOfMonth: 10 },
    } as unknown as PdtpSheetView["activities"][number]
    const grid = makeActivity("act-grid", "10", "Charla semanal", withPlanned(7, 1), ZERO12)
    const rowOf = (name: string) => within(screen.getByText(name).closest("tr")!)
    const kinds = () => screen.getAllByRole("radio").map((radio) => radio.getAttribute("aria-label"))
    const renderTable = (viewMode: "semana" | "anual", props: Partial<React.ComponentProps<typeof PdtpSheetTable>> = {}) => render(
      <PdtpSheetTable view={makeView([own, grid])} viewMode={viewMode} currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" worksiteId="ws-1" {...props} />,
    )
    const BOTH = { canDeclareNotApplicable: true, canCancel: true }

    it.each(["semana", "anual"] as const)("no ofrece «Fijar meta por faena», que se sumaría a las fechas (vista %s)", (viewMode) => {
      renderTable(viewMode, { canExecute: true, canManageProgram: true })
      expect(rowOf("Revisar botiquines").getByRole("button", { name: /Registrar/ })).toBeInTheDocument()
      expect(rowOf("Revisar botiquines").queryByRole("button", { name: /Fijar meta por faena/ })).toBeNull()
      expect(rowOf("Charla semanal").getByRole("button", { name: /Fijar meta por faena/ })).toBeInTheDocument()
    })

    it("en la semana, «Declarar desvío» trabaja sobre la fecha; en la grilla, sobre la semana", () => {
      const permissions = { canExecute: true, canManageProgram: true, occurrencePermissions: BOTH }
      renderTable("semana", permissions)
      fireEvent.click(rowOf("Revisar botiquines").getByRole("button", { name: /Declarar desvío/ }))
      expect(kinds()).toEqual(["No realizada", "No aplica", "Cancelar la fecha"])
      cleanup()
      renderTable("semana", permissions)
      fireEvent.click(rowOf("Charla semanal").getByRole("button", { name: /Declarar desvío/ }))
      expect(kinds()).toEqual(["No realizada", "No aplica", "Reprogramada"])
      cleanup()
      // Sin esos permisos queda lo de quien ejecuta.
      renderTable("semana", { canExecute: true, canManageProgram: true })
      fireEvent.click(rowOf("Revisar botiquines").getByRole("button", { name: /Declarar desvío/ }))
      expect(kinds()).toEqual(["No realizada"])
    })

    it("en la vista anual se puede quitar una fecha futura, y sólo en estas filas", () => {
      renderTable("anual", { occurrencePermissions: { canDeclareNotApplicable: false, canCancel: true } })
      expect(rowOf("Charla semanal").queryByRole("button", { name: /Declarar desvío/ })).toBeNull()
      fireEvent.click(rowOf("Revisar botiquines").getByRole("button", { name: /Declarar desvío/ }))
      expect(kinds()).toEqual(["Cancelar la fecha"])
    })

    it("lo pedido se lee en la fila: en revisión siempre, lo aprobado en su mes", () => {
      const request = { requestId: "r1", scheduledFor: "2026-10-10", outcome: "cancelled" as const, status: "pending_review" as const, reason: "Quedó duplicada.", isOwn: false }
      const occurrenceOutcomes = { "act-own": [
        request,
        { ...request, requestId: "r2", scheduledFor: "2026-07-10", outcome: "not_applicable" as const, status: "approved" as const, reason: "Faena detenida en julio." },
        { ...request, requestId: "r3", scheduledFor: "2026-03-10", outcome: "not_applicable" as const, status: "approved" as const, reason: "Faena detenida en marzo." },
      ] }
      renderTable("semana", { occurrenceOutcomes })
      expect(rowOf("Revisar botiquines").getByText("Quedó duplicada.")).toBeInTheDocument()
      expect(rowOf("Revisar botiquines").getByText("Faena detenida en julio.")).toBeInTheDocument()
      expect(screen.queryByText("Faena detenida en marzo.")).toBeNull()
      cleanup()
      renderTable("anual", { occurrenceOutcomes })
      expect(rowOf("Revisar botiquines").getByText("Quedó duplicada.")).toBeInTheDocument()
      expect(screen.queryByText("Faena detenida en julio.")).toBeNull()
      expect(rowOf("Revisar botiquines").getAllByLabelText("Desvíos declarados en el mes: 1").map((mark) => mark.getAttribute("title")))
        .toContain("No aplica · 10-07-2026: Faena detenida en julio.")
    })
  })

  it("en una meta de personas dice cuántas van, sin darlas por ejecutadas", () => {
    const goal = {
      ...makeActivity("act-goal", "9", "Capacitar conductores", [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0], ZERO12),
      peopleGoal: { counted: 1, needed: 9 },
    } as unknown as PdtpSheetView["activities"][number]
    render(<PdtpSheetTable view={makeView([goal])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("1 de 9 personas")).toBeInTheDocument()
  })

  it("nombra el hecho que la dispara, y de una retirada sólo dice que se retiró", () => {
    const event = { version: 1, kind: "event", triggerConnectorKey: "worker", triggerEventKey: "worker_created", dueValue: 5, dueUnit: "day" }
    const vigente = { ...makeActivity("act-a", "9", "Inducción", ZERO12, ZERO12), scheduleDefinition: event }
    const retirada = { ...makeActivity("act-b", "10", "Inducción antigua", ZERO12, ZERO12), scheduleDefinition: event, status: "retired" }
    render(<PdtpSheetTable view={makeView([vigente, retirada] as unknown as PdtpSheetView["activities"])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getAllByText("Cuando ocurra «Ingreso de trabajador», en 5 días")).toHaveLength(1)
    expect(screen.getByText("Retirada")).toBeInTheDocument()
  })

  it("preserves the signed annual plan but does not mark pre-activation months overdue", () => {
    const activity = makeActivity(
      "act-midyear",
      "7",
      "Actividad aceptada en julio",
      [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
      ZERO12,
    )
    activity.effectiveSchedule = [{ month: 7, week: 2, plannedQuantity: 1 }] as never
    activity.effectiveMonthlyPlanned = withPlanned(7, 1)
    activity.effectiveTotalPlanned = 1

    render(<PdtpSheetTable
      view={makeView([activity])}
      viewMode="anual"
      currentPeriod={CURRENT_PERIOD}
      sheetCode="pdtp_general"
    />)

    const row = screen.getByText("Actividad aceptada en julio").closest("tr")!
    expect(within(row).getByText("Pendiente")).toBeInTheDocument()
    expect(within(row).queryByText(/Atrasada/)).not.toBeInTheDocument()
    expect(row.lastElementChild).toHaveTextContent("2")
  })

  it("explicita y permite cambiar entre cifras históricas y exigibles", () => {
    const activity = makeActivity(
      "act-semantic-mode",
      "8",
      "Actividad con corte de activación",
      [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
      ZERO12,
    )
    activity.effectiveSchedule = [{ month: 7, week: 2, plannedQuantity: 1 }] as never
    activity.effectiveMonthlyPlanned = withPlanned(7, 1)
    activity.effectiveTotalPlanned = 1

    render(<PdtpSheetTable
      view={makeView([activity])}
      viewMode="anual"
      currentPeriod={CURRENT_PERIOD}
      sheetCode="pdtp_general"
    />)

    const historicalButton = screen.getByRole("button", { name: "Histórico completo" })
    const effectiveButton = screen.getByRole("button", { name: "Exigible desde activación" })
    expect(historicalButton).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByText("Plan / ejecutado")).toBeInTheDocument()
    expect(screen.getByText(/incluye todas las semanas registradas/)).toBeInTheDocument()
    expect(screen.getByText("Actividad con corte de activación").closest("tr")!.lastElementChild).toHaveTextContent("2")

    fireEvent.click(effectiveButton)

    expect(effectiveButton).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByText(/sólo las semanas exigibles/)).toBeInTheDocument()
    expect(screen.getByText("Actividad con corte de activación").closest("tr")!.lastElementChild).toHaveTextContent("1")
  })

  it("uses user-facing period and status labels in the annual execution details", () => {
    const execution = {
      id: "exec-1",
      year: 2026,
      month: 7,
      week: 2,
      executedQuantity: 1,
      status: "submitted",
      noCumpleCount: 0,
      actionsPending: 0,
      actionsOverdue: 0,
      evidenceUrl: null,
      evidencePhotos: [],
      evidenceText: null,
      rejectionReason: null,
    } as PdtpSheetView["activities"][number]["executions"][number]
    const activity = makeActivity("annual-execution", "5", "Actividad anual", withPlanned(7, 1), withPlanned(7, 1), [execution])

    render(<PdtpSheetTable view={makeView([activity])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" worksiteId="ws-1" />)
    const records = screen.getByText("Ver 1 registro del año").closest("details")!
    records.open = true
    fireEvent(records, new Event("toggle"))

    expect(screen.getByText("Jul · Sem 2")).toBeDefined()
    expect(screen.getByText("Enviada")).toBeDefined()
    expect(screen.queryByText("M7/S2")).toBeNull()
    expect(screen.queryByText("submitted")).toBeNull()
  })

  it("muestra la nota de la actividad (H-M7)", () => {
    const withNotes = makeActivity("a-note", "5", "Actividad con nota", withPlanned(7, 1), ZERO12, [], "Esta es una nota de prueba sobre la actividad")
    const view = makeView([withNotes])
    // Modo semana filtra por monthlyPlanned[month-1] > 0. Nuestra actividad tiene plan en julio (month 7).
    const { container } = render(<PdtpSheetTable view={view} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)
    // Buscamos el <p> con title que contiene la nota
    const noteEl = container.querySelector(`p[title="Esta es una nota de prueba sobre la actividad"]`)
    expect(noteEl).toBeTruthy()
    expect(noteEl?.textContent).toContain("Esta es una nota de prueba")
  })
})

/**
 * Destino real del enlace "En cero" del panel de indicadores
 * (`pdtp-indicators-panel.tsx`, `?estado=en_cero`): antes de esta ronda ese
 * enlace apuntaba a `estado=overdue`, que deja fuera exactamente el caso más
 * común (una actividad en cero sin un mes *anterior* también en cero es
 * "pending", no "overdue" — ver `isPdtpActivityZeroThisMonth` en
 * `period.ts`). Este test verifica lo que de verdad importa: qué muestra el
 * visor con ese filtro activo, no solo que la URL se construya bien.
 */
describe("PdtpSheetTable — filtro 'En cero'", () => {
  it("incluye pendientes y atrasadas, y excluye ejecutadas, sin programar y actividades de cobertura", () => {
    const pending = makeActivity("act-pending-zero", "1", "Pendiente en cero", withPlanned(7, 1), ZERO12)
    const overdue = makeActivity(
      "act-overdue-zero",
      "2",
      "Atrasada en cero",
      [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
      ZERO12,
    )
    const executed = makeActivity("act-executed-zero", "3", "Ejecutada este mes", withPlanned(7, 1), withPlanned(7, 1))
    const notScheduled = makeActivity("act-not-scheduled-zero", "4", "Sin plan este mes", ZERO12, ZERO12)
    // Planificada y en cero igual que `pending`, pero de modo `coverage`:
    // tiene su propia regla todo-o-nada (R1/R2) y un cero ahí no es "no se
    // hizo nada" — el mismo criterio que excluye a `coverage` de
    // `zeroActivityIds` en `compliance.ts`.
    const coverage = {
      ...makeActivity("act-coverage-zero", "5", "Cobertura en cero", withPlanned(7, 1), ZERO12),
      indicatorMode: "coverage",
    } as unknown as PdtpSheetView["activities"][number]

    const view = makeView([pending, overdue, executed, notScheduled, coverage])
    render(
      <PdtpSheetTable
        view={view}
        viewMode="anual"
        currentPeriod={CURRENT_PERIOD}
        sheetCode="pdtp_general"
        initialStatusFilter="en_cero"
      />,
    )

    expect(screen.getByText("Pendiente en cero")).toBeInTheDocument()
    expect(screen.getByText("Atrasada en cero")).toBeInTheDocument()
    expect(screen.queryByText("Ejecutada este mes")).not.toBeInTheDocument()
    expect(screen.queryByText("Sin plan este mes")).not.toBeInTheDocument()
    expect(screen.queryByText("Cobertura en cero")).not.toBeInTheDocument()
  })

  it("el chip 'En cero' del resumen cuenta pending ∪ overdue y filtra al pulsarlo", () => {
    const pending = makeActivity("act-pending-zero-2", "1", "Pendiente en cero 2", withPlanned(7, 1), ZERO12)
    const overdue = makeActivity(
      "act-overdue-zero-2",
      "2",
      "Atrasada en cero 2",
      [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
      ZERO12,
    )
    const executed = makeActivity("act-executed-zero-2", "3", "Ejecutada 2", withPlanned(7, 1), withPlanned(7, 1))
    const view = makeView([pending, overdue, executed])

    render(<PdtpSheetTable view={view} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    // El label y el conteo son nodos de texto separados dentro del mismo
    // <span> (`{item.label} {item.count}`); el texto normalizado del chip
    // es "En cero 2".
    const zeroChip = screen.getByRole("button", { name: /^En cero\s*2$/ })

    fireEvent.click(zeroChip)
    expect(screen.getByText("Pendiente en cero 2")).toBeInTheDocument()
    expect(screen.getByText("Atrasada en cero 2")).toBeInTheDocument()
    expect(screen.queryByText("Ejecutada 2")).not.toBeInTheDocument()
  })

  /**
   * Bug real de la ronda 2/5: `isPdtpActivityZeroThisMonth` se alimentaba de
   * `effectiveMonthlyExecuted`, que cuenta cualquier estado de ejecución
   * (correcto para la tabla — una `submitted` sin aprobar sigue siendo
   * "trabajo cargado" y se muestra como tal). El indicador de cumplimiento
   * (`compliance.ts`) solo cuenta `approved`, así que una actividad con una
   * única ejecución `submitted` aparecía como "Ejecutado" en la tabla y
   * quedaba afuera del filtro "en cero" — pese a que el indicador la seguía
   * contando en cero. Este test fija que el filtro usa `approvedMonthlyExecuted`,
   * no lo que se ve en pantalla.
   */
  it("una ejecución enviada pero no aprobada sigue en cero para el filtro, aunque la tabla la muestre como ejecutada", () => {
    const submittedNotApproved = makeActivity(
      "act-submitted-not-approved",
      "6",
      "Enviada sin aprobar",
      withPlanned(7, 1),
      withPlanned(7, 1), // effectiveMonthlyExecuted: la tabla la muestra ejecutada.
      [],
      null,
      ZERO12, // approvedMonthlyExecuted: nada aprobado todavía.
    )
    const view = makeView([submittedNotApproved])
    render(<PdtpSheetTable view={view} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    // La presentación no cambió: la tabla la sigue mostrando como ejecutada.
    const row = screen.getByText("Enviada sin aprobar").closest("tr")!
    expect(within(row).getByText("Ejecutada")).toBeInTheDocument()

    // Pero el chip "En cero" (y el filtro que lo respalda) la cuenta.
    expect(screen.getByRole("button", { name: /^En cero\s*1$/ })).toBeInTheDocument()
  })
})

/**
 * PREV-C06 (T2). La vista semanal era la que menos mostraba el atraso: sólo
 * listaba lo planificado esta semana, así que una trimestral impaga de marzo
 * desaparecía en julio, y el KPI "Atrasadas" del tablero enlazaba a una lista
 * más corta que su número.
 */
describe("PdtpSheetTable — PREV-C06 atrasadas", () => {
  const marchDebt = makeActivity("act-march", "7", "Trimestral impaga de marzo", withPlanned(3, 1), ZERO12)
  const executedWithDebt = makeActivity("act-debt", "8", "Ejecutada este mes con deuda", [0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0], withPlanned(7, 1))
  const onTrack = makeActivity("act-ok", "9", "Al día", withPlanned(7, 1), withPlanned(7, 1))

  it("la vista semanal muestra la actividad atrasada aunque esta semana no tenga plan", () => {
    render(<PdtpSheetTable view={makeView([marchDebt, onTrack])} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)
    const row = screen.getByText("Trimestral impaga de marzo").closest("tr")!
    expect(within(row).getByText(/Atrasada/)).toBeDefined()
  })

  it("una ejecución de este mes no esconde la deuda de un mes anterior", () => {
    render(<PdtpSheetTable view={makeView([executedWithDebt])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)
    const row = screen.getByText("Ejecutada este mes con deuda").closest("tr")!
    expect(within(row).getByText(/Atrasada/)).toBeDefined()
  })

  it("el filtro 'Atrasadas' de la vista semanal lista exactamente las actividades atrasadas", () => {
    render(<PdtpSheetTable view={makeView([marchDebt, executedWithDebt, onTrack])} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" initialStatusFilter="overdue" />)
    expect(screen.getByText("Trimestral impaga de marzo")).toBeDefined()
    expect(screen.getByText("Ejecutada este mes con deuda")).toBeDefined()
    expect(screen.queryByText("Al día")).toBeNull()
  })

  it("en la vista agregada manda el peor caso de las faenas", () => {
    const aggregateActivity = {
      ...onTrack,
      worksiteSummaries: [
        { worksiteId: "ws-1", planned: 1, executed: 1, status: "executed", overdueMonths: 0, historicalPlanned: 1, historicalExecuted: 1 },
        { worksiteId: "ws-2", planned: 2, executed: 0, status: "overdue", overdueMonths: 2, historicalPlanned: 2, historicalExecuted: 0 },
      ],
    } as unknown as PdtpSheetView["activities"][number]
    render(<PdtpSheetTable view={makeView([aggregateActivity])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)
    const row = screen.getByText("Al día").closest("tr")!
    expect(within(row).getByText("Atrasada · 2 meses sin cumplir")).toBeDefined()
  })

  // PREV-C07: la marca del mes lista también el "No aplica" que espera
  // revisión; sin decirlo, se leería como ya aplicado al planificado.
  it("la marca del mes dice cuándo un 'No aplica' está en revisión", () => {
    const withPending = makeActivity("act-na", "10", "Con no aplica pendiente", withPlanned(7, 1), ZERO12, [], null, ZERO12, [
      { id: "dev-na", month: 7, week: 2, kind: "not_applicable", reason: "Faena detenida por mantención.", targetMonth: null, targetWeek: null, status: "pending_review" } as never,
    ])
    render(<PdtpSheetTable view={makeView([withPending])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)
    expect(screen.getByLabelText(/Desvíos declarados en el mes/).getAttribute("title")).toMatch(/No aplica \(en revisión\)/)
  })

  it("'Registrar' de una actividad atrasada abre en la primera celda vencida", () => {
    render(<PdtpSheetTable view={makeView([marchDebt])} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" canExecute worksiteId="ws-1" />)
    const row = screen.getByText("Trimestral impaga de marzo").closest("tr")!
    fireEvent.click(within(row).getByRole("button", { name: "Registrar" }))
    expect(screen.getByRole("combobox", { name: "Mes" })).toHaveTextContent("Mar")
    expect(screen.getByRole("combobox", { name: "Semana" })).toHaveTextContent("2")
  })
})

describe("PdtpExecutionForm — vigencia", () => {
  it("no ofrece períodos anteriores y parte en la semana de aceptación", () => {
    // Con el año ya terminado, todo mes desde la aceptación es registrable.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T15:00:00.000Z") })
    onTestFinished(() => { vi.useRealTimers() })
    render(<PdtpExecutionForm
      activityId="act-midyear"
      worksiteId="ws-1"
      year={2026}
      defaultMonth={7}
      defaultWeek={2}
      effectiveFrom={{ year: 2026, month: 7, week: 3 }}
    />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.getByRole("combobox", { name: "Semana" })).toHaveTextContent("3")

    fireEvent.click(screen.getByRole("combobox", { name: "Mes" }))
    expect(screen.queryByRole("option", { name: "Jun" })).not.toBeInTheDocument()
    expect(screen.getByRole("option", { name: "Jul" })).toBeInTheDocument()
    expect(screen.getByRole("option", { name: "Dic" })).toBeInTheDocument()
  })

  // PRV-03 (auditoría 2026-09-28): una semana que todavía no ocurre no se ofrece.
  it("no ofrece meses ni semanas posteriores a la semana en curso", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-09-15T15:00:00.000Z") })
    onTestFinished(() => { vi.useRealTimers() })
    render(<PdtpExecutionForm activityId="act-1" worksiteId="ws-1" year={2026} defaultMonth={9} defaultWeek={3} />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    fireEvent.click(screen.getByRole("combobox", { name: "Mes" }))
    expect(screen.getByRole("option", { name: "Sep" })).toBeInTheDocument()
    expect(screen.queryByRole("option", { name: "Oct" })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("option", { name: "Sep" }))
    fireEvent.click(screen.getByRole("combobox", { name: "Semana" }))
    expect(screen.getByRole("option", { name: "3" })).toBeInTheDocument()
    expect(screen.queryByRole("option", { name: "4" })).not.toBeInTheDocument()
  })
})

describe("PdtpSheetTable — paginación de la vista anual", () => {
  const ANNUAL_PLAN = withPlanned(7, 1)

  function makeMany(count: number) {
    return Array.from({ length: count }, (_, i) =>
      makeActivity(`act-${i}`, String(i + 1), `Actividad número ${i + 1}`, ANNUAL_PLAN, ZERO12),
    ) as unknown as PdtpSheetView["activities"]
  }

  // La anual pagina igual que la semanal (W8): mismo primitivo `Pagination`,
  // misma página en `?page=`. Antes ofrecía "Mostrar las N", que al expandir
  // perdía el estado al volver desde una ficha y dejaba 100+ filas con
  // controles de registro en una sola tabla.
  it("pagina de a 30 con el mismo primitivo que la semanal y deja llegar a las restantes", () => {
    const view = makeView(makeMany(35))
    render(<PdtpSheetTable view={view} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("Actividad número 30")).toBeDefined()
    expect(screen.queryByText("Actividad número 31")).toBeNull()
    expect(screen.queryByRole("button", { name: /Mostrar las/ })).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))

    expect(screen.getByText("Actividad número 31")).toBeDefined()
    expect(screen.getByText("Actividad número 35")).toBeDefined()
    expect(screen.queryByText("Actividad número 1")).toBeNull()
  })

  it("la página viaja en ?page= con router.replace y sin mover el scroll", () => {
    render(<PdtpSheetTable view={makeView(makeMany(35))} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    fireEvent.click(screen.getByRole("button", { name: "Ir a página 2" }))

    expect(routerReplace).toHaveBeenCalledWith("/prevencion/pdtp/actividades?page=2", { scroll: false })
  })

  it("la tabla no abre un scroll vertical propio y, al cambiar de página, vuelve al inicio de la lista", () => {
    const scrollIntoView = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      for (const viewMode of ["anual", "semana"] as const) {
        const { container, unmount } = render(<PdtpSheetTable view={makeView(makeMany(35))} viewMode={viewMode} currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)
        const region = container.querySelector("[data-table-scroll]")!
        expect(region.className).not.toMatch(/max-h-|overflow-y-auto/)
        unmount()
      }
      render(<PdtpSheetTable view={makeView(makeMany(35))} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)
      fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" })
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it("no pagina cuando el total no supera el límite", () => {
    const view = makeView(makeMany(30))
    render(<PdtpSheetTable view={view} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("Actividad número 30")).toBeDefined()
    expect(screen.queryByRole("button", { name: "Página siguiente" })).toBeNull()
  })

  it("la paginación cuenta las filas filtradas, no el total sin filtrar", () => {
    // 40 actividades: 35 pendientes en julio + 5 ejecutadas. Al filtrar por
    // "Ejecutadas" quedan 5 filas, así que no debe ofrecerse paginación.
    const pending = Array.from({ length: 35 }, (_, i) =>
      makeActivity(`p-${i}`, String(i + 1), `Pendiente ${i + 1}`, ANNUAL_PLAN, ZERO12),
    )
    const executed = Array.from({ length: 5 }, (_, i) =>
      makeActivity(`e-${i}`, String(100 + i), `Ejecutada ${i + 1}`, ANNUAL_PLAN, withPlanned(7, 1)),
    )
    const view = makeView([...pending, ...executed] as unknown as PdtpSheetView["activities"])
    render(<PdtpSheetTable view={view} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByRole("button", { name: "Ir a página 2" })).toBeDefined()

    fireEvent.click(screen.getByRole("button", { name: /Ejecutadas/ }))

    expect(screen.queryByRole("button", { name: "Página siguiente" })).toBeNull()
    expect(screen.getByText("Ejecutada 1")).toBeDefined()
  })
})

describe("PdtpSheetTable — paginación de la vista semanal (W8)", () => {
  // Plan en la semana en curso (julio, semana 2): todas entran a la vista semanal.
  const WEEK_PLAN = withPlanned(7, 1)

  function makeMany(count: number) {
    return Array.from({ length: count }, (_, i) =>
      makeActivity(`w-${i}`, String(i + 1), `Semanal número ${i + 1}`, WEEK_PLAN, ZERO12),
    ) as unknown as PdtpSheetView["activities"]
  }

  it("con más de 30 actividades pagina de a 30 y deja llegar a las restantes", () => {
    render(<PdtpSheetTable view={makeView(makeMany(35))} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("Semanal número 30")).toBeDefined()
    expect(screen.queryByText("Semanal número 31")).toBeNull()

    // Antes la vista semanal cortaba en 30 en silencio: sin botón ni páginas,
    // las actividades 31+ no se podían ver ni registrar.
    fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))

    expect(screen.getByText("Semanal número 31")).toBeDefined()
    expect(screen.getByText("Semanal número 35")).toBeDefined()
    expect(screen.queryByText("Semanal número 1")).toBeNull()
  })

  it("con 30 o menos no muestra paginación", () => {
    render(<PdtpSheetTable view={makeView(makeMany(30))} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    expect(screen.getByText("Semanal número 30")).toBeDefined()
    expect(screen.queryByRole("button", { name: "Página siguiente" })).toBeNull()
  })

  it("al cambiar el filtro de estado vuelve a la primera página", () => {
    const pending = makeMany(35)
    render(<PdtpSheetTable view={makeView(pending)} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))
    expect(screen.getByText("Semanal número 31")).toBeDefined()

    fireEvent.click(screen.getByRole("button", { name: /Pendientes/ }))
    expect(screen.getByText("Semanal número 1")).toBeDefined()
  })
})

describe("PdtpSheetTable — registro en móvil (PREV-I01, D29)", () => {
  const activity = makeActivity("act-movil", "7", "Charla de 5 minutos", withPlanned(7, 1), ZERO12)

  it("en la vista anual sólo el N° queda fijo bajo md; la columna Actividad se fija desde md", () => {
    render(<PdtpSheetTable view={makeView([activity])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" canExecute worksiteId="ws-1" />)

    const header = screen.getByRole("columnheader", { name: "Actividad" })
    const cell = screen.getByText("Charla de 5 minutos").closest("td")!
    for (const element of [header, cell]) {
      const classes = element.className.split(/\s+/)
      expect(classes).not.toContain("sticky")
      expect(classes).toContain("md:sticky")
    }
    const numberHeader = screen.getByRole("columnheader", { name: "N°" })
    expect(numberHeader.className.split(/\s+/)).toContain("sticky")
  })

  it("'Registrar' abre un diálogo con el N° y el nombre de la actividad", () => {
    render(<PdtpSheetTable view={makeView([activity])} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" canExecute worksiteId="ws-1" />)

    const row = screen.getByText("Charla de 5 minutos").closest("tr")!
    fireEvent.click(within(row).getByRole("button", { name: "Registrar" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByRole("heading", { name: /N°7/ })).toBeDefined()
    expect(within(dialog).getByText("Charla de 5 minutos")).toBeDefined()
  })
})

describe("PdtpSheetTable — agrupación por objetivo", () => {
  const OBJECTIVES = [
    { id: "obj-1", code: "1", name: "Objetivo Uno" },
    { id: "obj-2", code: "2", name: "Objetivo Dos" },
  ]

  function makeActivityWithObjective(id: string, n: string, activity: string, objectiveId: string | null) {
    return { ...makeActivity(id, n, activity, ANNUAL_PLAN_FOR_GROUPING, ZERO12), objectiveId } as unknown as PdtpSheetView["activities"][number]
  }

  const ANNUAL_PLAN_FOR_GROUPING = withPlanned(7, 1)

  /** Texto de cada fila, en orden de aparición en el DOM: cabeceras de grupo y actividades intercaladas. */
  function rowTexts(container: HTMLElement): string[] {
    return [...container.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "")
  }

  it("agrupa por objetivo en la vista anual, en el orden declarado y con «Sin objetivo asignado» al final", () => {
    const uno = makeActivityWithObjective("act-uno", "1", "Actividad del objetivo uno", "obj-1")
    const dos = makeActivityWithObjective("act-dos", "2", "Actividad del objetivo dos", "obj-2")
    const sinObjetivo = makeActivityWithObjective("act-sin-objetivo", "3", "Actividad sin objetivo", null)
    const view = makeView([uno, dos, sinObjetivo])

    const { container } = render(
      <PdtpSheetTable view={view} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" objectives={OBJECTIVES} />,
    )

    const texts = rowTexts(container)
    const indexOf = (needle: string) => texts.findIndex((text) => text.includes(needle))

    expect(indexOf("1 · Objetivo Uno")).toBeGreaterThanOrEqual(0)
    expect(indexOf("2 · Objetivo Dos")).toBeGreaterThanOrEqual(0)
    expect(indexOf("Sin objetivo asignado")).toBeGreaterThanOrEqual(0)

    // Orden: objetivo 1 (con su actividad), objetivo 2 (con su actividad),
    // sin objetivo al final (con la suya) — ni una fila fuera de su grupo.
    expect(indexOf("1 · Objetivo Uno")).toBeLessThan(indexOf("Actividad del objetivo uno"))
    expect(indexOf("Actividad del objetivo uno")).toBeLessThan(indexOf("2 · Objetivo Dos"))
    expect(indexOf("2 · Objetivo Dos")).toBeLessThan(indexOf("Actividad del objetivo dos"))
    expect(indexOf("Actividad del objetivo dos")).toBeLessThan(indexOf("Sin objetivo asignado"))
    expect(indexOf("Sin objetivo asignado")).toBeLessThan(indexOf("Actividad sin objetivo"))
  })

  it("sin objetivos declarados, la tabla se ve igual que antes: un único grupo «Actividades»", () => {
    const uno = makeActivityWithObjective("act-uno", "1", "Actividad del objetivo uno", "obj-1")
    const dos = makeActivityWithObjective("act-dos", "2", "Actividad del objetivo dos", "obj-2")
    const sinObjetivo = makeActivityWithObjective("act-sin-objetivo", "3", "Actividad sin objetivo", null)
    const view = makeView([uno, dos, sinObjetivo])

    // Sin pasar `objectives` (o pasando []): mismo comportamiento que un
    // programa que todavía no declaró objetivos.
    const { container } = render(
      <PdtpSheetTable view={view} viewMode="anual" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />,
    )

    expect(screen.getByText("Actividad del objetivo uno")).toBeDefined()
    expect(screen.getByText("Actividad del objetivo dos")).toBeDefined()
    expect(screen.getByText("Actividad sin objetivo")).toBeDefined()
    expect(screen.queryByText("Sin objetivo asignado")).toBeNull()
    expect(screen.queryByText("1 · Objetivo Uno")).toBeNull()

    const groupHeaderRows = rowTexts(container).filter((text) => text === "Actividades")
    expect(groupHeaderRows).toHaveLength(1)
  })
})

describe("PdtpSheetTable — celda que proponen «Registrar» y «Declarar desvío»", () => {
  type Activity = PdtpSheetView["activities"][number]
  const cell = (month: number, week: number, plannedQuantity = 1) => ({ month, week, plannedQuantity })
  const execution = (month: number, week: number, status: string, executedQuantity: number) => ({
    id: `e-${month}-${week}-${status}`, year: 2026, month, week, status, executedQuantity,
    evidenceText: "Acta", evidenceUrl: null, evidencePhotos: [], noCumpleCount: 0, actionsPending: 0, actionsOverdue: 0,
  })
  const marchActivity = (schedule: ReturnType<typeof cell>[], executions: ReturnType<typeof execution>[]): Activity => {
    const base = makeActivity("act-celda", "38", "Charla semanal", withPlanned(3, 8), ZERO12, executions as never)
    return { ...base, schedule, effectiveSchedule: schedule } as unknown as Activity
  }

  function open(activity: Activity, button: RegExp, activatedAt?: string) {
    const view = makeView([activity])
    if (activatedAt) view.program = { activatedAt } as PdtpSheetView["program"]
    render(<PdtpSheetTable view={view} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" canExecute worksiteId="ws-1" />)
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: button }))
  }

  const expectCell = (month: string, week: string) => {
    expect(screen.getByRole("combobox", { name: "Mes" })).toHaveTextContent(month)
    expect(screen.getByRole("combobox", { name: "Semana" })).toHaveTextContent(week)
  }

  it("salta la semana que ya está cubierta con lo aprobado y lo enviado", () => {
    open(marchActivity([cell(3, 1, 4), cell(3, 2, 4)], [execution(3, 1, "approved", 3), execution(3, 1, "submitted", 2)]), /^Registrar$/)
    expectCell("Mar", "2")
  })

  it("propone primero la semana de una ejecución rechazada sin reenviar", () => {
    open(marchActivity([cell(3, 1), cell(3, 2), cell(3, 3)], [execution(3, 3, "rejected", 1)]), /^Registrar$/)
    expectCell("Mar", "3")
  })

  it("sin nada pendiente propone lo de hoy", () => {
    open(marchActivity([cell(3, 1)], [execution(3, 1, "approved", 1)]), /^Registrar$/)
    expectCell("Jul", "2")
  })

  it("no propone semanas excluidas para la faena", () => {
    const activity = marchActivity([cell(3, 3)], [])
    activity.schedule = [cell(3, 1), cell(3, 3)] as never
    open(activity, /^Registrar$/)
    expectCell("Mar", "3")
  })

  it("no propone semanas anteriores a la activación, tampoco por un rechazo", () => {
    open(marchActivity([cell(4, 3)], [execution(3, 1, "rejected", 1)]), /^Registrar$/, "2026-04-01T12:00:00.000Z")
    expectCell("Abr", "3")
  })

  it("no vuelve a proponer un mes pagado con registros que la vista no trae (sin respaldo)", () => {
    const activity = marchActivity([cell(3, 1), cell(4, 1)], [])
    activity.effectiveMonthlyPlanned = ZERO12.map((value, index) => (index === 2 || index === 3 ? 1 : value))
    activity.effectiveMonthlyExecuted = withPlanned(3, 1)
    open(activity, /^Registrar$/)
    expectCell("Abr", "1")
  })

  it("«Declarar desvío» propone la misma semana pendiente que «Registrar»", () => {
    open(marchActivity([cell(3, 1, 4), cell(3, 2, 4)], [execution(3, 1, "approved", 5)]), /Declarar desvío/)
    expectCell("Mar", "2")
  })

  for (const kind of ["not_performed", "not_applicable", "rescheduled"] as const) {
    it(`no vuelve a pedir la semana rechazada que después se declaró «${kind}»`, () => {
      const schedule = kind === "rescheduled" ? [cell(3, 3)] : [cell(3, 2), cell(3, 3)]
      const activity = marchActivity(schedule, [execution(3, 2, "rejected", 1)])
      activity.deviations = [{ id: "d-1", kind, month: 3, week: 2, targetMonth: null, targetWeek: null, reason: "Faena detenida", status: "approved" }] as never
      open(activity, /^Registrar$/)
      expectCell("Mar", "3")
    })
  }

  it("dice por qué se rechazó la semana, salvo que otro registro ya la haya cubierto", () => {
    const rejected = { ...execution(7, 2, "rejected", 1), rejectionReason: "La foto no muestra la fecha" }
    open(marchActivity([cell(7, 2)], [rejected]), /^Registrar$/)
    expectCell("Jul", "2")
    expect(screen.getByText(/Esta semana se rechazó\. Motivo: La foto no muestra la fecha/)).toBeInTheDocument()
    cleanup()
    open(marchActivity([cell(7, 2)], [rejected, execution(7, 2, "approved", 1)]), /^Registrar$/)
    expectCell("Jul", "2")
    expect(screen.queryByText(/Esta semana se rechazó/)).toBeNull()
  })

  it("«Declarar desvío» no prefiere la rechazada", () => {
    open(marchActivity([cell(3, 1), cell(3, 2)], [execution(3, 2, "rejected", 1)]), /Declarar desvío/)
    expectCell("Mar", "1")
  })
})

describe("PdtpSheetTable — lo pendiente en otras semanas del mes", () => {
  const thisWeek = makeActivity("act-now", "1", "Charla de la semana", withPlanned(7, 1), ZERO12)
  const later: PdtpSheetView["activities"][number] = { ...makeActivity("act-later", "2", "Simulacro del mes", withPlanned(7, 1), ZERO12), effectiveSchedule: [{ month: 7, week: 4, plannedQuantity: 1 }] as PdtpSheetView["activities"][number]["effectiveSchedule"] }
  const show = (viewMode: "semana" | "anual", activities = [thisWeek, later]) => render(
    <PdtpSheetTable view={makeView(activities)} viewMode={viewMode} currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" worksiteId="ws-1" />,
  )

  it("la semanal dice cuántas quedan y lleva a verlas en la anual, conservando la faena", () => {
    nav.query = "faena=ws-1&vista=semana&page=2"
    show("semana")
    expect(screen.getByText(/Este mes queda 1 actividad pendiente en otra semana/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Verla" })).toHaveAttribute("href", "/prevencion/pdtp/actividades?faena=ws-1&vista=anual&estado=pending")
  })

  it("no lo dice si todo lo pendiente ya está en la lista, ni en la vista anual", () => {
    show("semana", [thisWeek])
    expect(screen.queryByText(/en otra semana/)).toBeNull()
    cleanup()
    show("anual")
    expect(screen.queryByText(/en otra semana/)).toBeNull()
  })
})

describe("PdtpSheetTable — tarjetas bajo md", () => {
  const activity = makeActivity("act-card", "12", "Inspección de extintores", withPlanned(7, 1), ZERO12)
  const render12 = () => render(<PdtpSheetTable view={makeView([activity])} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" canExecute canManageProgram worksiteId="ws-1" />)
  const names = (element: HTMLElement) => within(element).getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)

  it("la tarjeta ofrece exactamente los mismos botones que la fila", () => {
    render12()
    const card = screen.getByRole("article")
    const row = within(screen.getByRole("table")).getByText("Inspección de extintores").closest("tr")!
    expect(names(card)).toEqual(names(row))
    expect(names(card)).toHaveLength(3)
  })

  it("dice N°, nombre, estado, plan y ejecutado de la semana", () => {
    render12()
    const card = within(screen.getByRole("article"))
    expect(card.getByRole("heading", { name: "N°12 · Inspección de extintores" })).toBeInTheDocument()
    expect(card.getByText("Pendiente")).toBeInTheDocument()
    expect(card.getByText("Plan de la semana").nextElementSibling).toHaveTextContent("1")
    expect(card.getByText("Ejecutado en la semana").nextElementSibling).toHaveTextContent("-")
  })
})

describe("PdtpSheetTable — «Sólo las asignadas a mí» sin resultados", () => {
  it("lo dice y deja ver todas sin perder los demás parámetros", () => {
    nav.query = "faena=ws-1&asignado=yo"
    const debt = makeActivity("act-debt", "1", "Atrasada de otra persona", withPlanned(3, 1), ZERO12)
    render(<PdtpSheetTable view={makeView([debt])} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" worksiteId="ws-1" assigneeFilterUserId="yo-id" />)

    expect(screen.getByText("No tienes actividades asignadas")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Ver todas las actividades" }))
    expect(routerReplace).toHaveBeenCalledWith("/prevencion/pdtp/actividades?faena=ws-1", { scroll: false })
  })
})

describe("PdtpSheetTable — ?actividad=", () => {
  const first = makeActivity("act-a", "1", "Primera actividad", withPlanned(7, 1), ZERO12)
  const hidden = makeActivity("act-b", "2", "Actividad de marzo", ZERO12, withPlanned(3, 1))

  for (const viewMode of ["semana", "anual"] as const) {
    it(`vista ${viewMode}: muestra sólo esa actividad aunque no toque esta semana`, () => {
      nav.query = "faena=ws-1&actividad=act-b"
      render(<PdtpSheetTable view={makeView([first, hidden])} viewMode={viewMode} currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" initialStatusFilter="overdue" />)

      expect(within(screen.getByRole("table")).getByText("Actividad de marzo")).toBeInTheDocument()
      expect(screen.queryByText("Primera actividad")).toBeNull()
      expect(screen.getByText("Viendo sólo la actividad N°2")).toBeInTheDocument()
      fireEvent.click(screen.getByRole("button", { name: "Ver todas" }))
      expect(routerReplace).toHaveBeenCalledWith("/prevencion/pdtp/actividades?faena=ws-1", { scroll: false })
    })
  }

  it("ignora un id que no está en la vista", () => {
    nav.query = "actividad=no-existe"
    render(<PdtpSheetTable view={makeView([first])} viewMode="semana" currentPeriod={CURRENT_PERIOD} sheetCode="pdtp_general" />)
    expect(within(screen.getByRole("table")).getByText("Primera actividad")).toBeInTheDocument()
    expect(screen.queryByText(/Viendo sólo/)).toBeNull()
  })
})
