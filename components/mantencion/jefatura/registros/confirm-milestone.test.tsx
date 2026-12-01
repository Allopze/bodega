// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ComponentProps } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

const confirmRecordMilestoneAction = vi.hoisted(() => vi.fn())
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))

vi.mock("@/app/(app)/mantencion/registros/[id]/actions", () => ({ confirmRecordMilestoneAction }))
vi.mock("@/lib/toast", () => ({ toast: toastMock }))

const { ConfirmMilestone, milestoneChoices, milestoneTitle } = await import("./confirm-milestone")

afterEach(() => { cleanup(); vi.clearAllMocks() })

const MOTIVO = "Lo revisé con el mecánico y la factura del taller"

/** El registro de la evidencia: «Preventiva 80.000 km» firmada a los 239.500 km (los hitos de ese servicio, ya ordenados por el servidor). */
const KM = { recordId: "rec-1", folio: "MP-BIO-0043", unit: "km" as const, candidates: [240_000, 80_000, 400_000], reading: 239_500, service: 80_000, equipmentCode: "KA-140" }

function open(props: Partial<ComponentProps<typeof ConfirmMilestone>> = {}) {
  render(<ConfirmMilestone {...KM} {...props} />)
  fireEvent.click(screen.getByRole("button", { name: "Confirmar hito" }))
  return screen.getByRole("dialog")
}

describe("milestoneTitle / milestoneChoices", () => {
  it("el hito se escribe como frase, con el artículo de su unidad, y no como la lectura pelada", () => {
    expect(milestoneTitle(240_000, "km")).toBe("Hito de los 240.000 km")
    expect(milestoneTitle(12_600, "h")).toBe("Hito de las 12.600 h")
  })

  it("ordena por cercanía a la lectura, dice la distancia de cada uno y marca la más cercana", () => {
    const { options, nearest } = milestoneChoices([400_000, 80_000, 240_000], "km", 239_500)
    expect(nearest).toBe(240_000)
    expect(options.map((option) => option.value)).toEqual([240_000, 80_000, 400_000])
    expect(options.map((option) => option.description)).toEqual([
      "A 500 km de la lectura · la más cercana",
      "A 159.500 km de la lectura",
      "A 160.500 km de la lectura",
    ])
  })

  it("en horas usa la unidad del equipo y un hito igual a la lectura lo dice", () => {
    const { options, nearest } = milestoneChoices([9_300, 9_600, 9_900], "h", 9_600)
    expect(nearest).toBe(9_600)
    expect(options.map((option) => [option.title, option.description])).toEqual([
      ["Hito de las 9.600 h", "Igual a la lectura · la más cercana"],
      ["Hito de las 9.300 h", "A 300 h de la lectura"],
      ["Hito de las 9.900 h", "A 300 h de la lectura"],
    ])
  })

  it("con decimales no arrastra el ruido del punto flotante", () => {
    const { options } = milestoneChoices([12_000], "h", 12_109.3)
    expect(options[0]?.description).toBe("A 109,3 h de la lectura · la más cercana")
  })

  it("un empate exacto no elige a nadie ni dice «la más cercana» (nunca se adivina)", () => {
    const { options, nearest } = milestoneChoices([240_000, 160_000], "km", 200_000)
    expect(nearest).toBeNull()
    expect(options.map((option) => option.description)).toEqual(["A 40.000 km de la lectura", "A 40.000 km de la lectura"])
  })

  it("sin la lectura no hay distancias ni elección previa, y el orden es el que llega", () => {
    const { options, nearest } = milestoneChoices([80_000, 240_000], "km")
    expect(nearest).toBeNull()
    expect(options).toEqual([{ value: 80_000, title: "Hito de los 80.000 km" }, { value: 240_000, title: "Hito de los 240.000 km" }])
  })
})

describe("ConfirmMilestone: el diálogo", () => {
  it("cada opción es una frase con su distancia a la lectura y la más cercana viene elegida", () => {
    const dialog = open()
    const group = within(dialog).getByRole("radiogroup", { name: "Hito que cubrió" })
    const radios = within(group).getAllByRole("radio")
    expect(radios.map((radio) => radio.textContent)).toEqual([
      "Hito de los 240.000 kmA 500 km de la lectura · la más cercana",
      "Hito de los 80.000 kmA 159.500 km de la lectura",
      "Hito de los 400.000 kmA 160.500 km de la lectura",
    ])
    expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["true", "false", "false"])
    // Ninguna opción se llama como el tipo de pauta («80.000 km» a secas).
    expect(within(group).queryByRole("radio", { name: "80.000 km" })).toBeNull()
    expect(within(group).getByRole("radio", { name: "Hito de los 240.000 km" }).getAttribute("aria-checked")).toBe("true")
  })

  it("dice qué cambia al confirmar, de qué equipo, y que no se puede cambiar después", () => {
    const dialog = open()
    expect(within(dialog).getByRole("heading", { name: "Confirmar el hito de MP-BIO-0043" })).toBeTruthy()
    // Las lecturas llevan un espacio sin salto de línea para que la unidad no quede sola al envolver.
    const text = (dialog.textContent ?? "").replace(/\u00A0/g, " ")
    expect(text).toContain("Preventiva de 80.000 km con lectura de 239.500 km.")
    expect(text).toContain("La próxima mantención de KA-140 se calcula desde el hito que elijas.")
    expect(text).toContain("Queda con tu nombre, la fecha y el motivo, y no se puede cambiar después.")
    expect(text).toContain("Sólo los hitos que corresponden a una preventiva de 80.000 km.")
  })

  it("con la más cercana ya elegida, sólo falta el motivo (de 10 caracteres)", () => {
    const dialog = open()
    const submit = within(dialog).getByRole("button", { name: "Confirmar hito" })
    expect(submit).toHaveProperty("disabled", true)
    fireEvent.change(within(dialog).getByLabelText(/^Motivo/), { target: { value: "corto" } })
    expect(submit).toHaveProperty("disabled", true)
    fireEvent.change(within(dialog).getByLabelText(/^Motivo/), { target: { value: MOTIVO } })
    expect(submit).toHaveProperty("disabled", false)
  })

  it("confirma el hito elegido, que puede no ser el más cercano, con el motivo", async () => {
    confirmRecordMilestoneAction.mockResolvedValue({ ok: true, message: "Hito confirmado." })
    const dialog = open()
    fireEvent.click(within(dialog).getByRole("radio", { name: "Hito de los 80.000 km" }))
    fireEvent.change(within(dialog).getByLabelText(/^Motivo/), { target: { value: MOTIVO } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar hito" }))
    await waitFor(() => expect(confirmRecordMilestoneAction).toHaveBeenCalledWith({ recordId: "rec-1", covered: 80_000, reason: MOTIVO }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith("Hito confirmado."))
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("si el servidor lo rechaza, muestra su mensaje y deja el diálogo abierto con lo elegido", async () => {
    confirmRecordMilestoneAction.mockResolvedValue({ ok: false, message: "El hito de esta preventiva ya está fijado: no hay nada que confirmar." })
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText(/^Motivo/), { target: { value: MOTIVO } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar hito" }))
    expect((await within(dialog).findByRole("alert")).textContent).toBe("El hito de esta preventiva ya está fijado: no hay nada que confirmar.")
    expect(within(dialog).getByRole("radio", { name: "Hito de los 240.000 km" }).getAttribute("aria-checked")).toBe("true")
  })

  it("cancelar descarta lo cambiado: al volver a abrir, la más cercana vuelve a estar elegida y el motivo, vacío", () => {
    let dialog = open()
    fireEvent.click(within(dialog).getByRole("radio", { name: "Hito de los 400.000 km" }))
    fireEvent.change(within(dialog).getByLabelText(/^Motivo/), { target: { value: MOTIVO } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Confirmar hito" }))
    dialog = screen.getByRole("dialog")
    expect(within(dialog).getByRole("radio", { name: "Hito de los 240.000 km" }).getAttribute("aria-checked")).toBe("true")
    expect((within(dialog).getByLabelText(/^Motivo/) as HTMLTextAreaElement).value).toBe("")
  })

  it("en horas habla de horas", () => {
    const dialog = open({ unit: "h", candidates: [9_600, 9_900], reading: 9_599, service: 300, equipmentCode: "KA-80" })
    expect(dialog.textContent?.replace(/\u00A0/g, " ")).toContain("Preventiva de 300 h con lectura de 9.599 h.")
    expect(within(dialog).getByRole("radio", { name: "Hito de las 9.600 h" }).textContent).toContain("A 1 h de la lectura · la más cercana")
    expect(within(dialog).getByRole("radio", { name: "Hito de las 9.900 h" }).textContent).toContain("A 301 h de la lectura")
  })

  it("en un empate exacto no hay nada elegido: hay que elegir, aunque el motivo ya esté", () => {
    const dialog = open({ candidates: [240_000, 160_000], reading: 200_000 })
    expect(within(dialog).getAllByRole("radio").map((radio) => radio.getAttribute("aria-checked"))).toEqual(["false", "false"])
    fireEvent.change(within(dialog).getByLabelText(/^Motivo/), { target: { value: MOTIVO } })
    expect(within(dialog).getByRole("button", { name: "Confirmar hito" })).toHaveProperty("disabled", true)
    fireEvent.click(within(dialog).getByRole("radio", { name: "Hito de los 160.000 km" }))
    expect(within(dialog).getByRole("button", { name: "Confirmar hito" })).toHaveProperty("disabled", false)
  })

  it("sin los datos del registro (el detalle aún no los pasa) el diálogo sirve, sin inventar cercanía", () => {
    const dialog = open({ reading: undefined, service: undefined, equipmentCode: undefined })
    expect(dialog.textContent).toContain("La próxima mantención del equipo se calcula desde el hito que elijas.")
    expect(dialog.textContent).not.toContain("la más cercana")
    expect(dialog.textContent).not.toContain("de la lectura")
    expect(within(dialog).getAllByRole("radio").map((radio) => radio.getAttribute("aria-checked"))).toEqual(["false", "false", "false"])
  })
})
