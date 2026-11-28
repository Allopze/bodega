// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"

const mocks = vi.hoisted(() => ({ getTaeSubmissionByToken: vi.fn(), notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND") }) }))

vi.mock("next/navigation", () => ({ notFound: mocks.notFound }))
vi.mock("@/lib/services/fuel-tae", () => ({ getTaeSubmissionByToken: mocks.getTaeSubmissionByToken }))
vi.mock("./tae-result-actions", () => ({ TaeResultActions: () => null }))

import TaeResultPage from "./page"

const INTERNAL_NOTE = "Nota interna: el chofer reincidente, revisar con RR.HH."

function submission(status: string) {
  return { status, reviewNote: INTERNAL_NOTE, liters: 120, worksite: { name: "Faena Uno" }, loadingPoint: { name: "Surtidor" } }
}

afterEach(() => { cleanup(); vi.clearAllMocks() })

describe("página pública de resultado TAE", () => {
  it.each(["voided", "observed", "validated", "submitted"])("no muestra la nota interna del revisor en el estado %s", async (status) => {
    mocks.getTaeSubmissionByToken.mockResolvedValue(submission(status))

    const { container } = render(await TaeResultPage({ params: Promise.resolve({ token: "tok" }) }))

    expect(container.textContent).not.toContain("Nota interna")
    expect(container.textContent).toContain("Faena Uno")
  })

  it("muestra un texto fijo por estado", async () => {
    mocks.getTaeSubmissionByToken.mockResolvedValue(submission("voided"))
    const { container } = render(await TaeResultPage({ params: Promise.resolve({ token: "tok" }) }))
    expect(container.textContent).toContain("Esta carga fue anulada durante la revisión")
  })
})
