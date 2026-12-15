// @vitest-environment jsdom
/**
 * F97: el acuse recortaba los controles a 5 («y 3 más en el permiso; pídelo a tu supervisor») aunque el trabajador declara haber
 * recibido el AST completo. Ahora el resto va plegado en la misma pantalla y se puede leer entero.
 */
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { permitAstPreview } from "@/lib/prevention/permit-ast"
import { AstList } from "./ast-list"

afterEach(cleanup)

const controls = Array.from({ length: 8 }, (_, i) => `Control ${i + 1}`)
const source = { steps: [{ stepOrder: 1, hazards: ["Caída", "Corte"], controls }], controls: [] }

function renderControls() {
  const ast = permitAstPreview(source)
  return render(<AstList title="Cómo nos cuidamos (controles)" items={ast.controls} more={ast.moreControls} moreLabel="Ver todos los controles" />)
}

describe("AstList del acuse", () => {
  it("conserva el resumen de 5 a la vista y pliega el resto bajo «Ver todos los controles»", () => {
    const { container } = renderControls()
    const details = container.querySelector("details") as HTMLDetailsElement
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    // Los 5 primeros están en la lista de siempre, fuera del plegable.
    const visible = within(container.querySelector("ul") as HTMLElement).getAllByRole("listitem").map((li) => li.textContent)
    expect(visible).toEqual(["Control 1", "Control 2", "Control 3", "Control 4", "Control 5"])
    expect(screen.getByText("Ver todos los controles")).toBeTruthy()
    expect(screen.getByText("3 más")).toBeTruthy()
  })

  it("el desplegable lleva TODOS los controles que faltan, en orden, sin pedirlos al supervisor", () => {
    const { container } = renderControls()
    const details = container.querySelector("details") as HTMLDetailsElement
    const rest = within(details).getAllByRole("listitem", { hidden: true }).map((li) => li.textContent)
    expect(rest).toEqual(["Control 6", "Control 7", "Control 8"])
    expect(container.textContent).not.toMatch(/pídelo a tu supervisor|más en el permiso/)
    // Abrirlo lo hace el navegador con el resumen (sin JS ni estado propio): quien toca «Ver todos los controles» lee el resto.
    fireEvent.click(screen.getByText("Ver todos los controles"))
    expect(details.open).toBe(true)
  })

  it("con 5 o menos no ofrece plegable", () => {
    const ast = permitAstPreview(source)
    const { container } = render(<AstList title="Peligros de la tarea" items={ast.hazards} more={ast.moreHazards} moreLabel="Ver todos los peligros" />)
    expect(container.querySelector("details")).toBeNull()
    expect(screen.queryByText(/Ver todos/)).toBeNull()
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Caída", "Corte"])
  })

  it("sin elementos no pinta nada", () => {
    const { container } = render(<AstList title="Peligros de la tarea" items={[]} more={[]} moreLabel="Ver todos los peligros" />)
    expect(container.innerHTML).toBe("")
  })
})
