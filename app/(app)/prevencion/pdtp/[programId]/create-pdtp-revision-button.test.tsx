// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const createPdtpRevisionAction = vi.hoisted(() => vi.fn(async () => ({ ok: true, programId: "p2", programStatus: "draft" })))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock("../actions", () => ({ createPdtpRevisionAction }))

import { CreatePdtpRevisionButton } from "./create-pdtp-revision-button"

describe("CreatePdtpRevisionButton", () => {
  it("un clic no crea la revisión: explica qué pasa y espera la confirmación", async () => {
    render(<CreatePdtpRevisionButton sourceProgramId="p1" />)
    fireEvent.click(screen.getByRole("button", { name: "Crear revisión" }))
    const dialog = await screen.findByRole("dialog", { name: "Crear una revisión del programa" })
    expect(dialog.textContent).toContain("El programa vigente sigue igual")
    expect(createPdtpRevisionAction).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Crear revisión" }))
    await waitFor(() => expect(createPdtpRevisionAction).toHaveBeenCalledWith("p1"))
  })
})
