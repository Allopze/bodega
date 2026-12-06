// @vitest-environment jsdom
/**
 * Fase 0.6 (AUDITORIA_VISUALIZACIONES_CHOME): la auditoría de accesos sensibles
 * mostraba `createdAt.slice(0, 16)`: un `timestamptz` en UTC, sin conversión.
 * Quien audita un acceso lee la hora en la que ocurrió; con el recorte la
 * veía 3–4 horas corrida y con el día cambiado en las noches de Chile.
 *
 * UIUX-130: además, el actor era su id de usuario y el dominio/acción/clase de
 * dato salían como el valor crudo de la columna.
 */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ReactNode } from "react"

const mocks = vi.hoisted(() => ({
  domainAudit: vi.fn(),
  libraryAudit: vi.fn(),
  /** Usuarios que resuelve la consulta de nombres de la página. */
  actors: vi.fn(async () => [] as Array<{ id: string; name: string; email: string }>),
}))

vi.mock("next/navigation", () => ({ redirect: (href: string) => { throw new Error(`redirect:${href}`) } }))
vi.mock("next/link", () => ({ default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }))
vi.mock("@/db", () => {
  const db = {
    select: () => ({ from: () => ({ where: async () => mocks.actors() }) }),
  }
  return { db }
})
vi.mock("@/lib/auth/can", () => ({
  requireAuth: async () => ({ user: { id: "u-1", permissions: ["prevention:privacy:audit"] } }),
  can: () => true,
}))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all", ids: [] }) }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))
vi.mock("@/lib/services/prevention-privacy", () => ({
  listPreventionSensitiveAccessAudit: mocks.domainAudit,
  listGeneralLibrarySensitiveAccess: mocks.libraryAudit,
}))

import PreventionPrivacyAuditPage from "./page"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  mocks.actors.mockResolvedValue([])
})

describe("Auditoría de accesos sensibles — fecha y hora", () => {
  it("convierte la hora a Chile, con el formato de la plataforma, en las dos tablas", async () => {
    // 2026-11-01 01:30Z = 31-10-2026 22:30 en Chile (UTC-3).
    mocks.domainAudit.mockResolvedValue([{
      id: "a-1", createdAt: "2026-11-01 01:30:00+00", domain: "health", action: "read",
      outcome: "granted", actorUserId: "u-9", purpose: "Revisión de ficha",
    }])
    mocks.libraryAudit.mockResolvedValue([{
      auditId: "b-1", createdAt: "2026-11-01 03:45:00+00", documentId: "d-1", documentTitle: "Procedimiento",
      action: "download", actorUserId: "u-9", dataClass: "personal", confidentiality: "restricted",
    }])

    render(await PreventionPrivacyAuditPage())

    expect(screen.getByText("31-10-2026 22:30")).toBeInTheDocument()
    expect(screen.getByText("01-11-2026 00:45")).toBeInTheDocument()
    // Antes: el recorte del texto UTC («2026-11-01 01:30»).
    expect(screen.queryByText("2026-11-01 01:30")).toBeNull()
    expect(screen.queryByText("2026-11-01 03:45")).toBeNull()
  })
})

describe("Auditoría de accesos sensibles — el actor y los códigos se leen", () => {
  it("muestra el nombre del usuario, no su id, en las dos tablas", async () => {
    mocks.actors.mockResolvedValue([{ id: "u-9", name: "Ana Soto", email: "ana@ejemplo.cl" }])
    mocks.domainAudit.mockResolvedValue([{
      id: "a-1", createdAt: "2026-11-01 01:30:00+00", domain: "health", action: "read_clinical",
      outcome: "granted", actorUserId: "u-9", purpose: "Revisión de ficha",
    }])
    mocks.libraryAudit.mockResolvedValue([{
      auditId: "b-1", createdAt: "2026-11-01 03:45:00+00", documentId: "d-1", documentTitle: "Procedimiento",
      action: "download", actorUserId: "u-9", dataClass: "sensitive_preventive", confidentiality: "sensible",
    }])

    render(await PreventionPrivacyAuditPage())

    expect(screen.getAllByText("Ana Soto")).toHaveLength(2)
    expect(screen.queryByText("u-9")).toBeNull()
    // Dominio, acción y clasificación en español, no el valor de la columna.
    expect(screen.getByText("Salud")).toBeInTheDocument()
    expect(screen.getByText("Leyó datos clínicos")).toBeInTheDocument()
    expect(screen.getByText("Descargó el documento")).toBeInTheDocument()
    expect(screen.getByText("Sensible preventivo · Sensible")).toBeInTheDocument()
    expect(screen.queryByText("read_clinical")).toBeNull()
    expect(screen.queryByText("sensitive_preventive")).toBeNull()
  })
})

describe("Auditoría de accesos sensibles — estado vacío", () => {
  it("sin filas explica qué se registra aquí en vez de dejar dos tablas con sólo cabeceras", async () => {
    mocks.domainAudit.mockResolvedValue([])
    mocks.libraryAudit.mockResolvedValue([])

    render(await PreventionPrivacyAuditPage())

    expect(screen.getByText("Sin accesos sensibles registrados")).toBeInTheDocument()
    expect(screen.getByText("Sin accesos a documentos sensibles")).toBeInTheDocument()
    expect(screen.queryByRole("table")).toBeNull()
  })
})
