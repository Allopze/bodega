// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("./actions", () => ({
  transitionProposalAction: vi.fn(),
  relateProposalToInvoiceAction: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

import { ProposalActions } from "./proposal-actions"

afterEach(cleanup)

const ALL_PERMISSIONS = {
  hasMissingDocuments: false,
  canCreate: true,
  canReview: true,
  canApprove: true,
  canLink: true,
}

describe("ProposalActions · TB4", () => {
  it("en revisión deja a la vista sólo «Aprobar» y esconde «Anular» y «Rechazar» en el menú", () => {
    render(
      <ProposalActions {...ALL_PERMISSIONS} proposalId="p1" code="PROP-0001" status="in_review" invoiceOptions={[]} />,
    )

    const approve = screen.getByRole("button", { name: "Aprobar PROP-0001" })
    // Un verbo de fila legible (≥14 px: `text-base`, 15 px) y con blanco táctil,
    // no un enlace de 12 px sin padding.
    expect(approve.className).toContain("text-base")
    expect(approve.className).toContain("h-11")

    // Las destructivas no quedan como enlaces sueltos junto a «Aprobar».
    expect(screen.queryByRole("button", { name: "Anular" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Rechazar" })).toBeNull()
    // Y el resto vive en el único menú de la fila.
    expect(screen.getByRole("button", { name: "Acciones de PROP-0001" })).toHaveAttribute("aria-haspopup", "menu")
  })

  it("con una sola transición más que la primaria, la secundaria no se repite como botón", () => {
    render(
      <ProposalActions
        {...ALL_PERMISSIONS}
        canReview={false}
        canApprove={false}
        canLink={false}
        proposalId="p2"
        code="PROP-0002"
        status="draft"
        invoiceOptions={[]}
      />,
    )

    expect(screen.getByRole("button", { name: "Enviar a revisión PROP-0002" })).toBeTruthy()
    // «Anular» ya no es un enlace contiguo a «Enviar a revisión».
    expect(screen.queryByRole("button", { name: "Anular" })).toBeNull()
    expect(screen.getByRole("button", { name: "Acciones de PROP-0002" })).toBeTruthy()
  })
})
