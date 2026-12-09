// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { RiohsRolloutCard, type RiohsRolloutRow } from "./riohs-rollout-card"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("../actions", () => ({ assignSstDocumentToWorkforceAction: vi.fn() }))

afterEach(() => cleanup())

const row: RiohsRolloutRow = {
  worksiteId: "ws-1",
  worksiteName: "Faena Norte",
  active: 10,
  acknowledged: 6,
  exemptWithConstancy: 3,
  exemptWithoutConstancy: 1,
  notEvidenced: true,
  pending: 0,
  unassigned: 0,
  complete: false,
  pendingTargetIds: [],
  obligation: { status: "pending", dueAt: "2027-01-10T00:00:00.000Z", overdue: false },
}

describe("RiohsRolloutCard (GOB-03)", () => {
  it("separa acusados, exentos con constancia y exentos sin constancia", () => {
    render(<RiohsRolloutCard documentId="d" versionId="v" versionNumber={2} rows={[row]} canDistribute />)
    for (const name of ["Acusados", "Exentos con constancia", "Exentos sin constancia"]) {
      expect(screen.getByRole("columnheader", { name })).toBeTruthy()
    }
    const line = screen.getByRole("row", { name: /Faena Norte/ })
    expect(within(line).getByText("6")).toBeTruthy()
    expect(within(line).getByText("3")).toBeTruthy()
  })

  it("con exenciones sin constancia el estado es «No evidenciado», no «Dotación completa»", () => {
    render(<RiohsRolloutCard documentId="d" versionId="v" versionNumber={2} rows={[{ ...row, obligation: null }]} canDistribute />)
    expect(screen.getByText("No evidenciado")).toBeTruthy()
    expect(screen.queryByText("Dotación completa")).toBeNull()
  })

  it("ya no ofrece eximir en lote", () => {
    render(<RiohsRolloutCard documentId="d" versionId="v" versionNumber={2} rows={[{ ...row, pending: 2, pendingTargetIds: ["a", "b"] }]} canDistribute />)
    expect(screen.queryByRole("button", { name: /Eximir/ })).toBeNull()
  })
})
