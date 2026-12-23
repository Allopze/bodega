// @vitest-environment jsdom
/**
 * Detalle de una ejecución: la cabecera dice faena y estado, la evidencia se ve
 * aunque no haya historial, una anulación pedida no vuelve a ofrecerse y el
 * rechazo de acceso apunta a una ruta que existe.
 */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  execution: {} as Record<string, unknown>,
  history: [] as unknown[],
  pendingAnnulment: false,
}))

vi.mock("next/navigation", () => ({
  redirect: (href: string) => { throw new Error(`redirect:${href}`) },
  notFound: () => { throw new Error("notFound") },
}))
vi.mock("@/lib/auth/can", () => ({
  requireAuth: async () => ({ user: { id: "u-1" } }),
  can: (_session: unknown, permission: string) => state.permissions.includes(permission),
}))
vi.mock("@/lib/auth/scope", () => ({ canAccessWorksite: () => true }))
vi.mock("@/db", async () => {
  const schema = await import("@/db/schema")
  return {
    db: {
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({
            limit: async () => {
              if (table === schema.pdtpExecutions) return [state.execution]
              if (table === schema.worksites) return [{ name: "Faena Alfa" }]
              return [{ id: "act-1", programId: "prog-1", n: 4, activity: "Charla" }]
            },
          }),
        }),
      }),
    },
  }
})
vi.mock("@/lib/services/prevention-pdtp", () => ({
  getPdtpProgram: async () => ({ id: "prog-1", title: "Programa 2026" }),
  listActionPlanItems: async () => [],
  listFollowups: async () => [],
}))
vi.mock("@/lib/services/pdtp-adapters/inspection-templates-2026", () => ({ findInspectionTemplateForPdtpActivity: async () => null }))
vi.mock("@/lib/services/pdtp/execution-history", () => ({ listPdtpExecutionHistory: async () => state.history }))
vi.mock("@/lib/services/pdtp/review-requests", () => ({ hasPendingPdtpExecutionAnnulment: async () => state.pendingAnnulment }))
vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ description, actions }: { description?: string; actions?: React.ReactNode }) => <header><p>{description}</p>{actions}</header>,
  Breadcrumbs: () => null,
}))
vi.mock("./request-annulment-button", () => ({ RequestAnnulmentButton: () => <button>Pedir anulación</button> }))
vi.mock("./execution-action-plan-panel", () => ({ ExecutionActionPlanPanel: () => null }))
vi.mock("./submission-history", () => ({ SubmissionHistory: () => null }))
vi.mock("../../../pdtp-evidence-thumbs", () => ({
  PdtpEvidenceThumbs: ({ evidenceUrl }: { evidenceUrl: string | null }) => <span>archivo:{evidenceUrl}</span>,
}))
vi.mock("../../../pdtp-sheet-table-ui", () => ({ PdtpExecutionStatusBadge: ({ status }: { status: string }) => <span>estado:{status}</span> }))

import PdtpExecutionDetailPage from "./page"

async function renderPage() {
  render(await PdtpExecutionDetailPage({ params: Promise.resolve({ programId: "prog-1", executionId: "ex-1" }) }))
}

beforeEach(() => {
  state.permissions = ["prevention:pdtp:view", "prevention:pdtp:approve"]
  state.execution = {
    id: "ex-1", activityId: "act-1", worksiteId: "ws-1", year: 2026, month: 2, week: 4, executedQuantity: 1,
    status: "approved", origin: "manual", evidenceUrl: "storage/pdtp-evidence/a.pdf", evidencePhotos: [], evidenceText: null,
  }
  state.history = []
  state.pendingAnnulment = false
})
afterEach(() => cleanup())

describe("Detalle de ejecución PDTP", () => {
  it("la cabecera dice la faena y el estado", async () => {
    await renderPage()
    expect(screen.getByText(/Faena Alfa · Feb 2026 · semana 4/)).toBeDefined()
    expect(screen.getByText("estado:approved")).toBeDefined()
  })

  it("sin historial muestra la evidencia de la ejecución", async () => {
    await renderPage()
    expect(screen.getByText("archivo:storage/pdtp-evidence/a.pdf")).toBeDefined()
  })

  it("sin evidencia lo dice", async () => {
    state.execution.evidenceUrl = null
    await renderPage()
    expect(screen.getByText("Esta ejecución no tiene archivo ni observación.")).toBeDefined()
  })

  it("si el historial ya muestra los archivos, no los repite", async () => {
    state.history = [{ changeType: "submitted", files: ["storage/pdtp-evidence/a.pdf"] }]
    await renderPage()
    expect(screen.queryByRole("heading", { name: "Evidencia" })).toBeNull()
  })

  it("con una anulación pedida lo dice en vez de ofrecerla de nuevo", async () => {
    state.pendingAnnulment = true
    await renderPage()
    expect(screen.getByText("Anulación en revisión")).toBeDefined()
    expect(screen.queryByRole("button", { name: "Pedir anulación" })).toBeNull()
  })

  it("sin permiso redirige con una ruta de retorno que existe", async () => {
    state.permissions = []
    await expect(renderPage()).rejects.toThrow(/redirect:\/forbidden\?desde=%2Fprevencion%2Fpdtp$/)
  })
})
