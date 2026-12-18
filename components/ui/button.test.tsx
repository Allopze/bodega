// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { Button } from "./button"
import { currentAnnouncement } from "@/lib/a11y/announce"

afterEach(() => {
  cleanup()
  document.getElementById("chome-live-announcer")?.remove()
})

/** Ninguna región `aria-live` dentro del botón: ARIA trata su contenido como presentacional. */
function liveRegion(button: HTMLElement): HTMLElement | null {
  return button.querySelector<HTMLElement>('[aria-live]')
}

describe("Button · «✓ Guardado» (`done`)", () => {
  it("con `done` muestra el check con «Guardado» y lo anuncia por la región global, fuera del botón", async () => {
    render(<Button done>Guardar</Button>)
    const button = screen.getByRole("button")

    // Capa visible: check + «Guardado». Va oculta a las tecnologías de apoyo para no leerlo dos veces.
    const visible = screen.getAllByText("Guardado").find((node) => node.getAttribute("aria-hidden") === "true")
    expect(visible).toBeDefined()
    expect(visible!.className).toContain("opacity-100")
    expect(visible!.querySelector("svg")).not.toBeNull()

    expect(liveRegion(button)).toBeNull()
    await waitFor(() => expect(currentAnnouncement()).toBe("Guardado"))
  })

  it("el contenido original sigue en el botón (misma celda), sólo transparente, para que el ancho no salte", () => {
    render(<Button done>Guardar cambios</Button>)

    const original = screen.getByText("Guardar cambios")
    expect(original.className).toContain("opacity-0")
    // Ambas capas comparten celda de grilla: el botón mide siempre el mayor de los dos contenidos.
    expect(original.className).toContain("col-start-1")
    expect(original.className).toContain("row-start-1")
  })

  it("el nombre accesible del botón no cambia a «Guardado»", () => {
    const { rerender } = render(<Button done={false}>Guardar cambios</Button>)
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeTruthy()
    rerender(<Button done>Guardar cambios</Button>)
    // Antes la región vivía dentro y sumaba «Guardado» al nombre; ahora el nombre queda intacto.
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeTruthy()
  })

  it("con `done={false}` no se anuncia nada y la capa de éxito, oculta", () => {
    render(<Button done={false}>Guardar</Button>)
    const button = screen.getByRole("button")
    expect(currentAnnouncement()).toBe("")
    const hidden = button.querySelector<HTMLElement>('span[aria-hidden="true"]')
    expect(hidden!.className).toContain("invisible")
    expect(hidden!.className).toContain("opacity-0")
  })

  it("sin la prop `done` el botón se pinta como siempre: sin capas ni región", () => {
    render(<Button>Guardar</Button>)
    const button = screen.getByRole("button")
    expect(liveRegion(button)).toBeNull()
    expect(button.querySelector("svg")).toBeNull()
    expect(button.textContent).toBe("Guardar")
  })

  it("`doneLabel` cambia el texto", async () => {
    render(<Button done doneLabel="Contraseña cambiada">Cambiar contraseña</Button>)
    await waitFor(() => expect(currentAnnouncement()).toBe("Contraseña cambiada"))
  })

  it("`loading` gana sobre `done`: se ve el spinner y no se anuncia el éxito", () => {
    render(<Button done loading>Guardar</Button>)
    const button = screen.getByRole("button")
    expect(button.getAttribute("aria-busy")).toBe("true")
    expect(button.hasAttribute("disabled")).toBe(true)
    expect(currentAnnouncement()).toBe("")
    const original = screen.getByText("Guardar")
    expect(original.className).not.toContain("opacity-0")
    expect(original.querySelector("svg.animate-spin")).not.toBeNull()
    const successLayer = button.querySelector<HTMLElement>('span[aria-hidden="true"]')
    expect(successLayer!.className).toContain("invisible")
  })

  it("en las tallas `icon` el check va solo: «Guardado» se anuncia pero no se dibuja", async () => {
    render(<Button size="icon" aria-label="Guardar" done><span data-testid="glyph" /></Button>)
    const button = screen.getByRole("button", { name: /Guardar/ })
    const visible = button.querySelector<HTMLElement>('span[aria-hidden="true"]')!
    expect(visible.textContent).toBe("")
    expect(visible.querySelector("svg")).not.toBeNull()
    await waitFor(() => expect(currentAnnouncement()).toBe("Guardado"))
  })

  it("conserva la presión de 0,98 que comparten todos los botones", () => {
    render(<Button done>Guardar</Button>)
    expect(screen.getByRole("button").className).toContain("motion-safe:active:scale-[0.98]")
  })
})
