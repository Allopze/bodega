// @vitest-environment jsdom

/**
 * Revisión visual 2026-12-19: con la sincronización apagada «Sincronizar ahora»
 * seguía activo y fallaba al pulsarlo. Queda deshabilitado, con su motivo.
 */
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("./actions", () => ({
  triggerDteSyncAction: vi.fn(async () => ({ ok: true, message: "ok" })),
  forceDteSyncPeriodAction: vi.fn(async () => ({ ok: true, message: "ok" })),
}))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { DteForceSyncControl, DteSyncActions } from "./dte-sync-actions"

describe("DteSyncActions", () => {
  it("encendida: «Sincronizar ahora» está habilitado", () => {
    render(<DteSyncActions />)
    expect(screen.getByRole("button", { name: "Sincronizar ahora" })).toBeEnabled()
  })

  it("pausada: queda deshabilitado y el motivo es accesible", () => {
    render(<DteSyncActions disabledReason="La sincronización está desactivada." />)
    expect(screen.getByRole("button", { name: "Sincronizar ahora" })).toBeDisabled()
    expect(screen.getByRole("group", { name: "La sincronización está desactivada." })).toBeInTheDocument()
  })
})

describe("DteForceSyncControl", () => {
  it("el selector de período tiene etiqueta visible", () => {
    render(<DteForceSyncControl />)
    expect(screen.getByText("Período a forzar")).toBeVisible()
    expect(screen.getByRole("combobox", { name: "Período a forzar" })).toBeInTheDocument()
  })

  it("pausada: ni el selector ni el botón de forzar se pueden usar", () => {
    render(<DteForceSyncControl disabledReason="Desactivada." />)
    expect(screen.getByRole("button", { name: "Forzar nueva sincronización" })).toBeDisabled()
    expect(screen.getByRole("combobox", { name: "Período a forzar" })).toBeDisabled()
  })
})
