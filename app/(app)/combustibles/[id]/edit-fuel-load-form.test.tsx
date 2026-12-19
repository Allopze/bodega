// @vitest-environment jsdom
/**
 * «Medidor reemplazado» sobrevive a un rechazo (revisión UI/UX 2026-12-08): React
 * reinicia el `<form action>` al terminar la acción y `keep` sólo conservaba los
 * campos de texto, así que la casilla volvía a lo guardado y el reenvío fallaba
 * por la misma lectura menor.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { currentAnnouncement } from "@/lib/a11y/announce"
import { toast } from "@/lib/toast"

const actions = vi.hoisted(() => ({
  update: vi.fn(),
  correct: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("../actions", () => ({
  updateFuelLoadAction: (...args: unknown[]) => actions.update(...args),
  correctFuelLoadMeterAction: (...args: unknown[]) => actions.correct(...args),
  deleteFuelLoadAction: vi.fn(),
  registerFuelLoadAction: vi.fn(),
}))

const { EditFuelLoadForm } = await import("./edit-fuel-load-form")

const load = {
  id: "load-1", loadDate: "2026-11-10", month: "2026-11", serviceType: "TCT", vehicleId: "v1", fuelSupplierId: "s1",
  worksiteId: "w1", product: "PETROLEO DIESEL", receiptNumber: "F-1", odometerReading: 900, hourMeterReading: null,
  liters: 100, iecFixed: 10, iecVariable: 5, baseAmount: 1000, iecTotal: 15, ivaAmount: 190, totalAmount: 1205,
  status: "draft", notes: null, meterReplaced: false, meterReplacementReason: null,
}
const lists = { vehicles: [{ id: "v1", plate: "AB-12", type: "camion" }], suppliers: [{ id: "s1", name: "Copec" }], worksites: [{ id: "w1", name: "Faena" }] }
const REJECTED = { ok: false, message: "La lectura es menor que la anterior", fieldErrors: { odometerReading: ["La lectura es menor que la anterior"] } }

function submit(buttonName: string) {
  const form = screen.getByRole("button", { name: buttonName }).closest("form")!
  fireEvent.submit(form)
}

describe("la casilla «medidor reemplazado» sobrevive a un rechazo", () => {
  beforeEach(() => vi.clearAllMocks())

  it("en la ficha en borrador, marcada sigue marcada", async () => {
    actions.update.mockResolvedValue(REJECTED)
    render(<EditFuelLoadForm load={load} showCosts canWrite canDelete={false} {...lists} />)
    const box = screen.getByLabelText("El medidor fue reemplazado o reiniciado")
    fireEvent.click(box)
    expect(box).toBeChecked()

    submit("Guardar cambios")

    await waitFor(() => expect(actions.update).toHaveBeenCalled())
    expect((actions.update.mock.calls[0]![1] as FormData).get("meterReplaced")).toBe("1")
    await waitFor(() => expect(screen.getByText("La lectura es menor que la anterior")).toBeInTheDocument())
    expect(screen.getByLabelText("El medidor fue reemplazado o reiniciado")).toBeChecked()
  })

  it("si estaba declarada y la persona la desmarca, sigue desmarcada (no vuelve a lo guardado)", async () => {
    actions.update.mockResolvedValue(REJECTED)
    render(<EditFuelLoadForm load={{ ...load, meterReplaced: true, meterReplacementReason: "Se cambió el tablero" }} showCosts canWrite canDelete={false} {...lists} />)
    const box = screen.getByLabelText("El medidor fue reemplazado o reiniciado")
    expect(box).toBeChecked()
    fireEvent.click(box)

    submit("Guardar cambios")

    await waitFor(() => expect(screen.getByText("La lectura es menor que la anterior")).toBeInTheDocument())
    expect(screen.getByLabelText("El medidor fue reemplazado o reiniciado")).not.toBeChecked()
  })

  it("en la corrección de lectura de una carga registrada, marcada sigue marcada", async () => {
    actions.correct.mockResolvedValue(REJECTED)
    render(<EditFuelLoadForm load={{ ...load, status: "registered" }} showCosts canWrite canDelete={false} {...lists} />)
    const box = screen.getByLabelText("El medidor fue reemplazado o reiniciado")
    fireEvent.click(box)

    submit("Corregir lectura")

    await waitFor(() => expect(actions.correct).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByText("La lectura es menor que la anterior")).toBeInTheDocument())
    expect(screen.getByLabelText("El medidor fue reemplazado o reiniciado")).toBeChecked()
  })
})

describe("corregir la lectura de una carga registrada", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.getElementById("chome-live-announcer")?.remove()
  })

  it("lo confirma con el check del botón y no con un toast de éxito", async () => {
    actions.correct.mockResolvedValue({ ok: true, message: "Lectura corregida." })
    render(<EditFuelLoadForm load={{ ...load, status: "registered" }} showCosts canWrite canDelete={false} {...lists} />)

    submit("Corregir lectura")

    await waitFor(() => expect(actions.correct).toHaveBeenCalled())
    await waitFor(() => expect(currentAnnouncement()).toBe("Corregida"))
    expect(toast.success).not.toHaveBeenCalled()
  })
})
