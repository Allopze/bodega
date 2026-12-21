// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { PDTP_LINK_STATES, PDTP_LINK_STATE_LABELS } from "@/lib/services/pdtp/instrument-links-contract"
import { PdtpLinkStateBadge } from "./link-state-badge"

afterEach(cleanup)

describe("PdtpLinkStateBadge", () => {
  it.each(PDTP_LINK_STATES)("«%s» se dice con el texto del contrato, no sólo con color", (state) => {
    render(<PdtpLinkStateBadge state={state} />)
    // El color refuerza; el estado lo dice la palabra (regla 8 de AGENTS.md y WCAG 1.4.1).
    expect(screen.getByText(PDTP_LINK_STATE_LABELS[state])).toBeInTheDocument()
  })

  it("lleva el punto de estado y acepta una clase del llamador", () => {
    const { container } = render(<PdtpLinkStateBadge state="pending_link" className="mi-clase" />)
    const badge = container.firstElementChild as HTMLElement
    expect(badge.className).toContain("mi-clase")
    expect(badge.querySelector("[aria-hidden]")).not.toBeNull()
  })

  it("los cinco estados se distinguen entre sí por su texto", () => {
    const labels = PDTP_LINK_STATES.map((state) => PDTP_LINK_STATE_LABELS[state])
    expect(new Set(labels).size).toBe(PDTP_LINK_STATES.length)
  })
})
