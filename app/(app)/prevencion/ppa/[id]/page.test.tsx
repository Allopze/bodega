// @vitest-environment jsdom
/**
 * F88: la ficha del PPA mostraba los valores internos de la acción correctiva: el plazo como «2026-12-20», la prioridad
 * como «alta» (minúscula), el estado como «en_proceso» y el de la CAPA común como «pending_verification». Ahora se
 * dicen con las palabras de quien revisa. La ficha no enseña rutas del almacenamiento: la evidencia sólo se cuenta.
 */
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getPpa: vi.fn(),
  getPpaCorrectiveAction: vi.fn(),
  getPpaStatusHistory: vi.fn(),
  listPpaResponsibleNames: vi.fn(),
  getCapaActionBundle: vi.fn(),
  listPermissionHolders: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  redirect: (href: string) => { throw new Error(`redirect:${href}`) },
  notFound: () => { throw new Error("NEXT_NOT_FOUND") },
}))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: async () => ({ user: { id: "u-1", permissions: ["ppa:view", "prevention:capa:view"] } }),
  can: () => true,
}))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all" }) }))
vi.mock("@/lib/services/ppa", () => ({
  getPpa: mocks.getPpa,
  getPpaCorrectiveAction: mocks.getPpaCorrectiveAction,
  getPpaStatusHistory: mocks.getPpaStatusHistory,
  listPpaResponsibleNames: mocks.listPpaResponsibleNames,
}))
vi.mock("@/lib/services/prevention-capa", () => ({ getCapaActionBundle: mocks.getCapaActionBundle }))
vi.mock("@/lib/services/permission-holders", () => ({ listPermissionHolders: mocks.listPermissionHolders }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))
vi.mock("./review-panel", () => ({ ReviewPanel: () => null }))
vi.mock("./ppa-workflow-panel", () => ({ PpaWorkflowPanel: () => null }))
vi.mock("./revoke-token-button", () => ({ RevokeTokenButton: () => null }))

import PpaDetailPage from "./page"

const PPA = {
  id: "ppa-1",
  version: 3,
  worksiteId: "ws-1",
  worksiteName: "Faena Uno",
  workerName: "Trabajador Prueba",
  workerRut: "11.111.111-1",
  workerCompany: "Contratista",
  manualIdentificacion: false,
  tipoTrabajo: "otro",
  esCritica: false,
  estado: "en_correccion",
  resultado: "detenido",
  verifiedAt: null,
  decision: "correccion",
  fuiAlLugar: true,
  accionCorrectiva: "Instalar protección",
  reviewNota: null,
  reviewedAt: "2026-12-12T15:00:00.000Z",
  createdAt: "2026-12-12T14:00:00.000Z",
  filledAt: null,
  adminContratoLabel: null,
  publicTokenRevokedAt: null,
  triggeredReasons: ["faltan_controles"],
  answersJson: { cambioPlanificado: "no", peligroNoControlado: "no", seguroComenzar: "si", controles: [], complementarias: {} },
}

const CORRECTIVE = {
  id: "capa-1",
  capaActionId: "capa-1",
  responsible: "Prevencionista Prueba",
  responsibleRole: "prevencionista_faena",
  dueDate: "2026-12-20",
  priority: "alta",
  status: "completada",
}

const BUNDLE = {
  action: { id: "capa-1", code: "CAPA-2026-0001", version: 4, status: "pending_verification" },
  evidence: [
    { kind: "photo", status: "active", reference: "storage/capa-evidence/ocpUs2Rezq_jGBdwFrQK.png" },
    { kind: "note", status: "active", reference: "una nota" },
  ],
}

async function renderDetail() {
  render(await PpaDetailPage({ params: Promise.resolve({ id: "ppa-1" }), searchParams: Promise.resolve({}) }))
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getPpa.mockResolvedValue(PPA)
  mocks.getPpaCorrectiveAction.mockResolvedValue(CORRECTIVE)
  mocks.getPpaStatusHistory.mockResolvedValue([])
  mocks.listPpaResponsibleNames.mockResolvedValue([])
  mocks.getCapaActionBundle.mockResolvedValue(BUNDLE)
  mocks.listPermissionHolders.mockResolvedValue({ holders: [], permissionDescription: null })
})

describe("ficha del PPA: la acción correctiva en el idioma de quien revisa (F88)", () => {
  it("el plazo sale como dd-mm-aaaa, la prioridad con mayúscula y el estado en español", async () => {
    await renderDetail()
    expect(screen.getByText("Plazo").nextElementSibling?.textContent).toBe("20-12-2026")
    expect(screen.getByText("Prioridad").nextElementSibling?.textContent).toBe("Alta")
    expect(screen.getByText("Estado").nextElementSibling?.textContent).toBe("Pendiente de verificación")
  })

  it("la CAPA común dice su código y su estado en español, no el valor interno", async () => {
    await renderDetail()
    expect(screen.getByText("CAPA común").nextElementSibling?.textContent).toBe("CAPA-2026-0001 · Pendiente de verificación")
    expect(screen.queryByText(/pending_verification/)).toBeNull()
  })

  it("no queda ningún valor interno a la vista: fecha ISO, estado con guion bajo ni ruta del almacenamiento", async () => {
    await renderDetail()
    const text = document.body.textContent ?? ""
    expect(text).not.toContain("2026-12-20")
    expect(text).not.toMatch(/en_proceso|en_correccion|pendiente_verificacion|completada/)
    expect(text).not.toContain("storage/")
    expect(text).not.toContain("capa-evidence")
  })

  it("la evidencia se cuenta (sin las notas), no se enseña su ruta", async () => {
    await renderDetail()
    expect(screen.getByText("Evidencias verificables").nextElementSibling?.textContent).toBe("1")
  })
})
