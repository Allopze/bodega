// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { SERIOUS_ACCIDENT_PHONE } from "@/lib/prevention/incidents"
import { EmergencyCallCard, FoldedEmergencyCallCard } from "./emergency-call-card"

afterEach(cleanup)

describe("FoldedEmergencyCallCard (F101)", () => {
  it("pliega la tarjeta roja a una línea «Ver avisos legales», cerrada por defecto", () => {
    const { container } = render(<FoldedEmergencyCallCard preventionPhone="+56 9 1234 5678" />)
    const details = container.querySelector("details") as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(screen.getByText("Ver avisos legales")).toBeTruthy()
    // La línea no trae los cuatro pasos a la vista: están dentro del pliegue.
    expect(details.querySelector("summary")?.textContent).not.toContain("Detén el trabajo")
  })

  it("al abrirla sigue la tarjeta de siempre, con el teléfono de la autoridad y el de Prevención", () => {
    const { container } = render(<FoldedEmergencyCallCard preventionPhone="+56 9 1234 5678" />)
    const links = Array.from(container.querySelectorAll("a")).map((link) => link.getAttribute("href"))
    expect(links).toContain(`tel:${SERIOUS_ACCIDENT_PHONE.tel.replace(/[^\d+]/g, "")}`)
    expect(links).toContain("tel:+56912345678")
    expect(container.textContent).toContain("Accidente grave o fatal: confirma que se avisó")
  })

  it("la tarjeta completa no cambia para el resto de los perfiles", () => {
    const { container } = render(<EmergencyCallCard variant="detail" />)
    expect(container.querySelector("details")).toBeNull()
    expect(screen.getByRole("alert")).toBeTruthy()
  })
})
