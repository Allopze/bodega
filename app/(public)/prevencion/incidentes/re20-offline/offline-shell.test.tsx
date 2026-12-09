// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_RE20_SLA_POLICY } from "@/lib/prevention/incidents"
import { RE20_VERIFIED_USER_TTL_MS, purgeRe20OfflineDrafts, putRe20OfflineDraft, recentRe20VerifiedUser, rememberRe20VerifiedUser } from "@/lib/prevention/re20-offline-drafts"
import type { Re20LocalDraft } from "@/app/(app)/prevencion/incidentes/[id]/re20/types"

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock("@/app/(app)/prevencion/incidentes/actions", () => ({
  savePreventionIncidentRe20WorkspaceAction: vi.fn(),
  reportPreventionIncidentAction: vi.fn(),
}))

import { Re20OfflineShell } from "./offline-shell"

function workspaceDraft(incidentId: string, code: string): Re20LocalDraft {
  return {
    incidentId,
    baseVersion: 2,
    baseData: {},
    data: { preliminary: { managerName: "Jefe de terreno" } },
    attachments: [],
    context: {
      incident: {
        id: incidentId, code, companyName: "Chome", location: "Frente 3", occurredAt: "2026-10-20T10:00:00.000Z",
        knownAt: "2026-10-20T10:30:00.000Z", status: "under_investigation", actualSeverity: "lost_time", eventType: "work_accident",
        isFatalOrSerious: false, worksiteName: "Faena Norte", version: 3,
      },
      policy: DEFAULT_RE20_SLA_POLICY,
      options: [],
      qualityReviews: [],
      legacyInvestigation: null,
      diffusions: [],
      notifications: [],
      capa: [],
      currentUser: { id: "u1", name: "Ana Pérez" },
      people: [{ id: "u1", name: "Ana Pérez", position: "Prevencionista" }],
      involvedPeople: [],
      canSensitive: false,
      canNotify: false,
      canReview: false,
      canConfirmDiffusion: false,
    },
    savedAt: "2026-10-20T12:00:00.000Z",
  } as unknown as Re20LocalDraft
}

/** Sesión que el servidor reporta para esta pantalla; `null` = sin sesión o sin red. */
function mockSession(userId: string | null) {
  vi.stubGlobal("fetch", vi.fn(async () => {
    if (userId === null) throw new TypeError("Failed to fetch")
    return new Response(JSON.stringify({ user: { id: userId } }), { status: 200 })
  }))
}

describe("Re20OfflineShell (pantalla pública sin conexión)", () => {
  beforeEach(async () => {
    await purgeRe20OfflineDrafts()
    mockSession("u1")
  })

  it("INC-10: con la sesión de otra persona no muestra el contenido de las demás, sólo avisa cuántos hay", async () => {
    await putRe20OfflineDraft("u-anterior", { id: "incident-workspace:inc-ajeno", kind: "incident_workspace", payload: workspaceDraft("inc-ajeno", "INC-AJENO"), attempts: 0 })
    await putRe20OfflineDraft("u-anterior", { id: "incident-report:offline-x", kind: "incident_report", payload: { clientSubmissionId: "offline-x" }, attempts: 0 })
    render(<Re20OfflineShell />)
    expect(await screen.findByText(/Hay 2 registros guardados de otra cuenta/)).toBeTruthy()
    expect(screen.queryByText(/INC-AJENO/)).toBeNull()
    expect(screen.queryByRole("heading", { name: /Investigación/ })).toBeNull()
    expect(screen.queryByRole("button", { name: "Crear reporte sin conexión" })).toBeNull()
  })

  it("INC-10: sin red y con verificación reciente (12 h) muestra sólo lo propio", async () => {
    mockSession(null)
    rememberRe20VerifiedUser("u1", Date.now() - 2 * 3_600_000)
    await putRe20OfflineDraft("u1", { id: "incident-workspace:inc-1", kind: "incident_workspace", payload: workspaceDraft("inc-1", "INC-2026-001"), attempts: 0 })
    await putRe20OfflineDraft("u-otra", { id: "incident-workspace:inc-x", kind: "incident_workspace", payload: workspaceDraft("inc-x", "INC-AJENO"), attempts: 0 })
    render(<Re20OfflineShell />)
    expect(await screen.findByRole("heading", { name: /Investigación INC-2026-001/ })).toBeTruthy()
    expect(screen.queryByText(/INC-AJENO/)).toBeNull()
    expect(screen.getByText(/Hay 1 registro guardado de otra cuenta/)).toBeTruthy()
  })

  it("INC-10: sin red y con verificación vencida muestra sólo el conteo", async () => {
    mockSession(null)
    rememberRe20VerifiedUser("u1", Date.now() - RE20_VERIFIED_USER_TTL_MS - 60_000)
    await putRe20OfflineDraft("u1", { id: "incident-workspace:inc-1", kind: "incident_workspace", payload: workspaceDraft("inc-1", "INC-2026-001"), attempts: 0 })
    render(<Re20OfflineShell />)
    expect(await screen.findByText(/no se pudo comprobar de quién es la sesión/)).toBeTruthy()
    expect(screen.queryByRole("heading", { name: /Investigación INC-2026-001/ })).toBeNull()
  })

  it("INC-10: con sesión de otra cuenta, o sin sesión (401), la marca se limpia", async () => {
    rememberRe20VerifiedUser("u1")
    await putRe20OfflineDraft("u1", { id: "incident-report:offline-1", kind: "incident_report", payload: { clientSubmissionId: "offline-1" }, attempts: 0 })
    mockSession("u-otra")
    const first = render(<Re20OfflineShell />)
    await screen.findByText(/Hay 1 registro guardado de otra cuenta/)
    expect(recentRe20VerifiedUser()).toBe("u-otra")
    first.unmount()
    rememberRe20VerifiedUser("u1")
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })))
    render(<Re20OfflineShell />)
    await screen.findByText(/no se pudo comprobar de quién es la sesión/)
    expect(recentRe20VerifiedUser()).toBeNull()
  })

  it("INC-10: la purga del cierre de sesión borra la marca", async () => {
    rememberRe20VerifiedUser("u1")
    await purgeRe20OfflineDrafts()
    expect(recentRe20VerifiedUser()).toBeNull()
  })

  it("INC-10: sin sesión verificable no muestra ni usa nada, y no borra lo guardado", async () => {
    mockSession(null)
    await putRe20OfflineDraft("u1", { id: "incident-workspace:inc-1", kind: "incident_workspace", payload: workspaceDraft("inc-1", "INC-2026-001"), attempts: 0 })
    render(<Re20OfflineShell />)
    expect(await screen.findByText(/no se pudo comprobar de quién es la sesión/)).toBeTruthy()
    expect(screen.queryByRole("heading", { name: /Investigación INC-2026-001/ })).toBeNull()
    const { listRe20OfflineDrafts } = await import("@/lib/prevention/re20-offline-drafts")
    expect(await listRe20OfflineDrafts("u1")).toHaveLength(1)
  })

  it("INC-10: «Borrar» sólo borra lo de la sesión actual, no lo de otra cuenta", async () => {
    await putRe20OfflineDraft("u1", { id: "incident-report:offline-1", kind: "incident_report", payload: { clientSubmissionId: "offline-1" }, attempts: 0 })
    await putRe20OfflineDraft("u-otra", { id: "incident-report:offline-2", kind: "incident_report", payload: { clientSubmissionId: "offline-2" }, attempts: 0 })
    render(<Re20OfflineShell />)
    fireEvent.click(await screen.findByRole("button", { name: "Borrar lo guardado en este equipo" }))
    await screen.findByRole("dialog")
    fireEvent.click(screen.getByRole("button", { name: "Borrar todo" }))
    await waitFor(() => expect(screen.getByText("No hay trabajo tuyo guardado en este equipo")).toBeTruthy())
    const { listRe20OfflineDrafts } = await import("@/lib/prevention/re20-offline-drafts")
    expect(await listRe20OfflineDrafts("u-otra")).toHaveLength(1)
  })

  it("sin nada guardado en el equipo lo dice con una salida, sin frase ni bóveda", async () => {
    render(<Re20OfflineShell />)
    expect(await screen.findByText("No hay trabajo guardado en este equipo")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ir a incidentes" }).getAttribute("href")).toBe("/prevencion/incidentes")
    expect(screen.queryByLabelText(/frase/i)).toBeNull()
    expect(screen.queryByText(/bóveda|cifrad/i)).toBeNull()
  })

  it("muestra lo de la sesión actual, sin pedir frase y sin lo de otras cuentas", async () => {
    await putRe20OfflineDraft("u-anterior", { id: "incident-workspace:inc-viejo", kind: "incident_workspace", payload: workspaceDraft("inc-viejo", "INC-VIEJO"), attempts: 0, updatedAt: "2026-10-19T08:00:00.000Z" })
    await putRe20OfflineDraft("u1", { id: "incident-workspace:inc-1", kind: "incident_workspace", payload: workspaceDraft("inc-1", "INC-2026-001"), attempts: 0, updatedAt: "2026-10-20T12:00:00.000Z" })
    await putRe20OfflineDraft("u1", { id: "incident-report:offline-1", kind: "incident_report", payload: { clientSubmissionId: "offline-1" }, attempts: 0 })

    render(<Re20OfflineShell />)

    expect(await screen.findByRole("heading", { name: /Investigación INC-2026-001/ })).toBeTruthy()
    expect(screen.queryByText(/INC-VIEJO/)).toBeNull()
    expect(screen.getByText("1 reporte guardado en este equipo · 1 expediente de investigación con cambios sin enviar.")).toBeTruthy()
    expect((document.getElementById("re20-preliminar-managerName") as HTMLInputElement).value).toBe("Jefe de terreno")
    expect(screen.queryByLabelText(/frase/i)).toBeNull()
    expect(screen.queryByText(/bóveda|cifrad/i)).toBeNull()
  })

  it("con las faenas guardadas ofrece crear un reporte sin conexión; sin ellas explica cómo", async () => {
    await putRe20OfflineDraft("u1", { id: "incident-workspace:inc-1", kind: "incident_workspace", payload: workspaceDraft("inc-1", "INC-2026-001"), attempts: 0 })
    const first = render(<Re20OfflineShell />)
    expect(await screen.findByText(/abre «Reportar incidente» una vez con conexión/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Crear reporte sin conexión" })).toBeNull()
    first.unmount()

    await putRe20OfflineDraft("u1", {
      id: "incident-report-config",
      kind: "incident_report_config",
      payload: { worksites: [{ id: "w1", name: "Faena Norte", code: "FN" }], defaultDate: "2026-10-20", defaultTime: "10:00" },
      attempts: 0,
    })
    render(<Re20OfflineShell />)
    expect(await screen.findByRole("button", { name: "Crear reporte sin conexión" })).toBeTruthy()
  })

  it("avisa que el equipo guarda casos abiertos y permite borrar lo guardado, con confirmación (INC-10)", async () => {
    await putRe20OfflineDraft("u1", { id: "incident-report:offline-1", kind: "incident_report", payload: { clientSubmissionId: "offline-1" }, attempts: 0 })
    render(<Re20OfflineShell />)

    expect(await screen.findByText("Este equipo guarda casos abiertos")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Borrar lo guardado en este equipo" }))
    const dialogo = await screen.findByRole("dialog")
    fireEvent.click(screen.getByRole("button", { name: "Borrar todo" }))

    await waitFor(() => expect(screen.getByText("No hay trabajo guardado en este equipo")).toBeTruthy())
    expect(dialogo).toBeTruthy()
  })
})
