// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_RE20_SLA_POLICY, RE20_QUALITY_CRITERIA } from "@/lib/prevention/incidents"
import type { Re20WorkspaceProps } from "../../types"

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock("../../../../actions", () => ({ savePreventionIncidentRe20WorkspaceAction: vi.fn(), reviewPreventionIncidentRe20QualityAction: vi.fn() }))
vi.mock("../../quality-reviewers-action", () => ({ listRe20QualityReviewersAction: vi.fn(async () => ({ ok: false })) }))

import { purgeRe20OfflineDrafts } from "@/lib/prevention/re20-offline-drafts"
import { Re20WorkspaceShell } from "../../re20-workspace-shell"

function props(): Re20WorkspaceProps {
  return {
    incident: {
      id: "inc-1", code: "INC-2026-001", companyName: "Chome", location: "Frente 3", occurredAt: "2026-10-20T10:00:00.000Z",
      knownAt: "2026-10-20T10:30:00.000Z", status: "under_investigation", actualSeverity: "lost_time", eventType: "work_accident",
      isFatalOrSerious: false, worksiteName: "Faena Norte", version: 3,
    },
    workspace: { version: 2, data: { tasks: [{ id: "definitive_report", status: "completed" }] }, updatedAt: "2026-10-20T11:00:00.000Z" },
    policy: DEFAULT_RE20_SLA_POLICY,
    options: [],
    qualityReviews: [],
    legacyInvestigation: null,
    sensitivePayload: null,
    sensitiveLoadError: null,
    // Quien revisa no integra el equipo ni es de investigación: es Jefatura con el permiso de calidad.
    permissions: { canInvestigate: true, canSensitive: false, canNotify: false, canReview: true, canConfigure: false, canConfirmDiffusion: false },
    currentUser: { id: "u1", name: "Ana Jefatura" },
    userId: "u1",
    people: [{ id: "u1", name: "Ana Jefatura", position: "Jefatura" }],
    involvedPeople: [],
    diffusions: [],
    notifications: [],
    capa: [],
    initialPurpose: "",
    initialStage: "calidad",
  }
}

const total = RE20_QUALITY_CRITERIA.length
const checked = (name: RegExp) => screen.queryAllByRole("radio", { name, checked: true })

describe("IR-13 (F78): «Todo cumple» en la revisión de calidad", () => {
  beforeEach(async () => {
    await purgeRe20OfflineDrafts()
    window.history.replaceState(null, "", "/prevencion/incidentes/inc-1")
  })

  it("marca «Cumple» en los trece criterios de una vez, sin elegir la decisión por la persona", () => {
    render(<Re20WorkspaceShell {...props()} />)
    expect(checked(/^Cumple/)).toHaveLength(0)
    fireEvent.click(screen.getByRole("button", { name: `Todo cumple (${total})` }))
    expect(checked(/^Cumple/)).toHaveLength(total)
    expect(screen.queryByRole("button", { name: /^Todo cumple/ })).toBeNull()
    // La decisión sigue siendo de quien revisa: no se calcula con los resultados.
    expect(screen.getByText(/La decisión la tomas tú/)).toBeTruthy()
    // Sigue faltando la decisión para poder registrar.
    expect(screen.getAllByText("La decisión de la revisión").length).toBeGreaterThan(0)
  })

  it("no pisa lo ya evaluado (un «No cumple» queda) y deja editar las excepciones", () => {
    render(<Re20WorkspaceShell {...props()} />)
    const first = document.getElementById("re20-calidad-criterion-" + RE20_QUALITY_CRITERIA[0]!.id)!
    fireEvent.click(within(first).getByRole("radio", { name: /^No cumple/ }))
    fireEvent.click(screen.getByRole("button", { name: `Todo cumple (${total - 1})` }))
    expect(within(first).getByRole("radio", { name: /^No cumple/, checked: true })).toBeTruthy()
    expect(checked(/^Cumple/)).toHaveLength(total - 1)
    // Una excepción se corrige con un toque.
    const second = document.getElementById("re20-calidad-criterion-" + RE20_QUALITY_CRITERIA[1]!.id)!
    fireEvent.click(within(second).getByRole("radio", { name: /^Parcial/ }))
    expect(within(second).getByRole("radio", { checked: true }).getAttribute("aria-checked")).toBe("true")
    expect(checked(/^Cumple$/).length).toBe(total - 2)
  })

  it("Deshacer devuelve a «sin evaluar» sólo lo que «Todo cumple» marcó y la persona no cambió después", () => {
    render(<Re20WorkspaceShell {...props()} />)
    fireEvent.click(screen.getByRole("button", { name: `Todo cumple (${total})` }))
    const first = document.getElementById("re20-calidad-criterion-" + RE20_QUALITY_CRITERIA[0]!.id)!
    fireEvent.click(within(first).getByRole("radio", { name: /^No cumple/ }))
    fireEvent.click(screen.getByRole("button", { name: `Deshacer (${total - 1})` }))
    expect(within(first).getByRole("radio", { name: /^No cumple/, checked: true })).toBeTruthy()
    expect(checked(/^Cumple/)).toHaveLength(0)
    expect(screen.getByRole("button", { name: `Todo cumple (${total - 1})` })).toBeTruthy()
  })
})
