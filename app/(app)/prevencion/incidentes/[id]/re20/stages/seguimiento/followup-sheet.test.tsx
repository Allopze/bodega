// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_RE20_SLA_POLICY } from "@/lib/prevention/incidents"
import { formatDate, todayInChile } from "@/lib/utils"
import type { Re20WorkspaceProps } from "../../types"

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock("../../../../actions", () => ({ savePreventionIncidentRe20WorkspaceAction: vi.fn(), recordBiweeklyFollowupAction: vi.fn() }))

import { purgeRe20OfflineDrafts } from "@/lib/prevention/re20-offline-drafts"
import { Re20WorkspaceShell } from "../../re20-workspace-shell"

const PEOPLE = [
  { id: "u1", name: "Ana Pérez", position: "Prevencionista" },
  { id: "resp", name: "Luis Soto", position: "Jefe de terreno" },
  { id: "u3", name: "Marta Rojas", position: "Comité Paritario" },
]

function props(overrides: Partial<Re20WorkspaceProps> = {}): Re20WorkspaceProps {
  return {
    incident: {
      id: "inc-1", code: "INC-2026-001", companyName: "Chome", location: "Frente 3", occurredAt: "2026-10-20T10:00:00.000Z",
      knownAt: "2026-10-20T10:30:00.000Z", status: "under_investigation", actualSeverity: "lost_time", eventType: "work_accident",
      isFatalOrSerious: false, worksiteName: "Faena Norte", version: 3,
    },
    workspace: {
      version: 2,
      data: { measures: [{ id: "M1", description: "Instalar drenaje", responsibleUserId: "resp" }] },
      updatedAt: "2026-10-20T11:00:00.000Z",
    },
    policy: DEFAULT_RE20_SLA_POLICY,
    options: [],
    qualityReviews: [],
    legacyInvestigation: null,
    sensitivePayload: null,
    sensitiveLoadError: null,
    permissions: { canInvestigate: true, canSensitive: false, canNotify: false, canReview: false, canConfigure: false, canConfirmDiffusion: false },
    currentUser: { id: "u1", name: "Ana Pérez" },
    userId: "u1",
    people: PEOPLE,
    involvedPeople: [],
    diffusions: [],
    notifications: [],
    capa: [],
    initialPurpose: "",
    initialStage: "seguimiento",
    ...overrides,
  }
}

const verifier = () => document.getElementById("re20-seguimiento-form-verifier") as HTMLInputElement

function openVerification() {
  fireEvent.click(screen.getByRole("button", { name: "Verificar eficacia de Instalar drenaje" }))
}

describe("IR-11 (F54): registrar el seguimiento de una medida", () => {
  beforeEach(async () => {
    await purgeRe20OfflineDrafts()
    window.history.replaceState(null, "", "/prevencion/incidentes/inc-1")
  })

  it("«Quién verificó» viene con quien registra, y la regla del responsable sigue en pie", () => {
    render(<Re20WorkspaceShell {...props()} />)
    openVerification()
    expect(verifier().value).toBe("Ana Pérez")
    // Ya elegido, el campo no repite la regla: muestra el cargo de la persona.
    expect(screen.queryByText(/Lo verifica otra persona/)).toBeNull()
  })

  it("si quien registra es el responsable de la medida, no se elige a sí mismo y el campo dice por qué", () => {
    render(<Re20WorkspaceShell {...props({ currentUser: { id: "resp", name: "Luis Soto" }, userId: "resp" })} />)
    openVerification()
    expect(verifier().value).toBe("")
    expect(screen.getByText("Esta medida está a tu cargo: la verifica otra persona.")).toBeTruthy()
  })

  it("un verificador que el plan ya nombró manda sobre la sesión", () => {
    const data = { measures: [{ id: "M1", description: "Instalar drenaje", responsibleUserId: "resp", verifierUserId: "u3" }] }
    render(<Re20WorkspaceShell {...props({ workspace: { version: 2, data, updatedAt: "2026-10-20T11:00:00.000Z" } })} />)
    openVerification()
    expect(verifier().value).toBe("Marta Rojas")
  })

  it("las fechas de implementación y de verificación vienen con la del seguimiento y se pueden cambiar", () => {
    render(<Re20WorkspaceShell {...props()} />)
    openVerification()
    const today = formatDate(todayInChile())
    for (const id of ["re20-seguimiento-form-followupDate", "re20-seguimiento-form-implementedAt", "re20-seguimiento-form-verifiedAt"]) {
      const control = document.getElementById(id) as HTMLElement
      expect(control.textContent, id).toContain(today)
      expect((control as HTMLButtonElement).disabled, id).not.toBe(true)
    }
  })

  it("sin riesgo residual el error dice qué hacer junto al campo, no sólo su nombre (F108)", () => {
    render(<Re20WorkspaceShell {...props()} />)
    openVerification()
    fireEvent.change(document.getElementById("re20-seguimiento-form-note") as HTMLTextAreaElement, { target: { value: "Se revisó en terreno el drenaje" } })
    fireEvent.click(screen.getByRole("button", { name: "Registrar seguimiento" }))
    expect(screen.getByText("Elige el riesgo residual: Bajo, Medio o Alto.")).toBeTruthy()
    expect(screen.queryByText("El riesgo residual")).toBeNull()
  })

  it("cada estado trae un ejemplo corto de terreno", () => {
    render(<Re20WorkspaceShell {...props()} />)
    openVerification()
    for (const example of ["se instaló el resguardo", "Prevención fue a terreno", "pasaron 30 días sin repetirse"]) {
      expect(screen.getAllByText(new RegExp(example)).length).toBeGreaterThan(0)
    }
  })
})
