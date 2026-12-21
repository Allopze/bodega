// @vitest-environment jsdom
/**
 * El plan de emergencia: «Programa preventivo» dice a qué actividades del
 * programa cuenta cada simulacro completado con acta. El diálogo de siempre
 * («Acreditación PDTP», el vínculo general de catálogo) sigue existiendo, con su
 * permiso y su control de versión, pero ahora vive dentro de esa sección.
 */
import type { ReactNode } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const setPdtp = vi.hoisted(() => vi.fn())
const toastSuccess = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({
  usePathname: () => "/prevencion/emergencias/plan-1",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("../actions", () => ({
  addEmergencyContactAction: vi.fn(),
  addEmergencyRoleAction: vi.fn(),
  addEmergencyScenarioAction: vi.fn(),
  approveEmergencyPlanAction: vi.fn(),
  archiveEmergencyPlanAction: vi.fn(),
  cancelEmergencyDrillAction: vi.fn(),
  completeEmergencyDrillAction: vi.fn(),
  linkResourcesToPlanAction: vi.fn(),
  recordDrillSlotStatusAction: vi.fn(),
  recordEmergencyPlanDiffusionAction: vi.fn(),
  scheduleEmergencyDrillAction: vi.fn(),
  setEmergencyPlanPdtpActivitiesAction: setPdtp,
  updateEmergencyResourceAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: toastSuccess, error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
vi.mock("@/components/prevention/pdtp-links/programa-preventivo-section", () => ({
  ProgramaPreventivoSection: (props: { instrument: unknown; instrumentLabel: string; kindLabel: string; catalogEditor?: ReactNode }) => (
    <section aria-label="Programa preventivo" data-instrument={JSON.stringify(props.instrument)} data-kind={props.kindLabel}>
      <p>{props.instrumentLabel}</p>
      {props.catalogEditor}
    </section>
  ),
}))

const { PlanDetail } = await import("./plan-detail")

type Props = React.ComponentProps<typeof PlanDetail>

const baseProps = (over: Partial<Props> = {}): Props => ({
  plan: {
    id: "plan-1", code: "PE-2026-0001", title: "Plan de emergencia", status: "approved", description: null, createdByUserId: "u-0", version: 4,
    pdtpActivityNumbers: [], approvedAt: "2026-06-01T12:00:00.000Z", approverName: "Ana Aprueba", diffusedOn: null, diffusionMedium: null, diffusionEvidencePath: null,
  },
  worksiteName: "Faena Uno",
  readiness: { ready: true, blockers: [] },
  scenarios: [],
  scenarioTypes: [],
  roles: [],
  resources: [],
  linkableResources: [],
  contacts: [],
  drills: [],
  drillSlots: [],
  slotYear: 2026,
  activationPeriod: null,
  eligibleWorkers: [],
  assignees: [],
  currentUserId: "u-1",
  canManage: true,
  canApprove: false,
  canExecuteDrill: false,
  catalogActivities: [{ id: "cat-84", code: "PDT-084-SIMULACRO", title: "Realizar simulacro", description: "Simulacro anual", status: "active" }],
  catalogActivityIds: [],
  minimumCoverage: [],
  missingScenariosJustification: null,
  riskOptions: [],
  ...over,
})

beforeEach(() => {
  setPdtp.mockResolvedValue({ ok: true })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("plan de emergencia · «Programa preventivo»", () => {
  it("el plan trae su sección: el instrumento es el plan y el evento, completar un simulacro", () => {
    render(<PlanDetail {...baseProps()} />)
    const section = screen.getByRole("region", { name: "Programa preventivo" })
    expect(JSON.parse(section.getAttribute("data-instrument")!)).toEqual({ sourceType: "emergencia", sourceId: "plan-1", eventType: "complete_drill" })
    expect(section.getAttribute("data-kind")).toBe("Plan de emergencia")
    expect(within(section).getByText("PE-2026-0001 · Faena Uno")).toBeTruthy()
  })

  it("está en el plan aprobado, en borrador y archivado: los vínculos se leen y se cierran siempre", () => {
    for (const status of ["draft", "approved", "archived"]) {
      const { unmount } = render(<PlanDetail {...baseProps({ plan: { ...baseProps().plan, status } })} />)
      expect(screen.getByRole("region", { name: "Programa preventivo" })).toBeTruthy()
      unmount()
    }
  })

  it("el diálogo de siempre es el editor del vínculo general y ya no está suelto en la fila de acciones", () => {
    render(<PlanDetail {...baseProps()} />)
    const section = screen.getByRole("region", { name: "Programa preventivo" })
    expect(within(section).getByRole("button", { name: "Editar acreditación general" })).toBeTruthy()
    expect(screen.getAllByRole("button", { name: /Acreditación PDTP|acreditación general/i })).toHaveLength(1)
  })

  it("guardar el diálogo conserva el permiso, la versión del plan y los números históricos vacíos", async () => {
    render(<PlanDetail {...baseProps()} />)
    fireEvent.click(screen.getByRole("button", { name: "Editar acreditación general" }))
    const dialog = await screen.findByRole("dialog", { name: /Acreditación PDTP · PE-2026-0001/ })
    fireEvent.click(within(dialog).getByRole("button", { name: /actividad(es)? seleccionadas?/ }))
    fireEvent.click(await screen.findByRole("option", { name: /Realizar simulacro/ }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(setPdtp).toHaveBeenCalledWith({ planId: "plan-1", expectedVersion: 4, pdtpActivityNumbers: [], catalogActivityIds: ["cat-84"] }))
  })

  it("sin permiso de administrar el plan la sección sigue (se consulta) pero sin el editor general", () => {
    render(<PlanDetail {...baseProps({ canManage: false })} />)
    const section = screen.getByRole("region", { name: "Programa preventivo" })
    expect(within(section).queryByRole("button", { name: "Editar acreditación general" })).toBeNull()
  })

  it("un plan archivado ya no edita el vínculo general", () => {
    render(<PlanDetail {...baseProps({ plan: { ...baseProps().plan, status: "archived" } })} />)
    expect(screen.queryByRole("button", { name: "Editar acreditación general" })).toBeNull()
  })

  it("el dato de la cabecera dice «Acreditación general» (el vínculo de catálogo), no «No acredita»", () => {
    const { unmount } = render(<PlanDetail {...baseProps()} />)
    expect(screen.getByText("Acreditación general")).toBeTruthy()
    expect(screen.getByText("Ninguna")).toBeTruthy()
    expect(screen.queryByText("No acredita")).toBeNull()
    unmount()
    render(<PlanDetail {...baseProps({ catalogActivityIds: ["cat-84"] })} />)
    expect(screen.getByText("1 actividad(es) de catálogo")).toBeTruthy()
  })
})
