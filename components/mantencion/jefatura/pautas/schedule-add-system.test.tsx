// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { currentAnnouncement } from "@/lib/a11y/announce"

const mockAddScheduleItemAction = vi.hoisted(() => vi.fn())

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock("@/app/(app)/mantencion/pautas/[id]/actions", () => ({ addScheduleItemAction: mockAddScheduleItemAction }))

import { ScheduleAddSystem } from "./schedule-add-system"
import { toast } from "@/lib/toast"

afterEach(() => {
  cleanup()
  document.getElementById("chome-live-announcer")?.remove()
  vi.clearAllMocks()
})

describe("ScheduleAddSystem", () => {
  it("confirma con el check y deja escrito qué revisar, sin toast de éxito", async () => {
    const message = "«Frenos» agregado en Frenos para todos los intervalos. Desmarca los que no correspondan."
    mockAddScheduleItemAction.mockResolvedValue({ ok: true, version: 5, message, data: {} })
    render(<ScheduleAddSystem scheduleId="s1" systems={[]} />)

    fireEvent.change(screen.getByLabelText("Nombre del sistema"), { target: { value: "Frenos" } })
    fireEvent.change(screen.getByLabelText("Primer ítem del sistema"), { target: { value: "Discos" } })
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Agregar sistema a la pauta" })) })

    expect(mockAddScheduleItemAction).toHaveBeenCalledWith({ scheduleId: "s1", groupName: "Frenos", name: "Discos" })
    await waitFor(() => expect(currentAnnouncement()).toBe("Agregado"))
    expect(screen.getAllByRole("status").some((el) => el.textContent === message)).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()
    expect((screen.getByLabelText("Nombre del sistema") as HTMLInputElement).value).toBe("")
  })
})
