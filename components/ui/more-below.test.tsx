// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "./dialog"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetTitle } from "./sheet"

/**
 * Revisión de administración 2026-12-19: un panel con scroll interno no decía que seguía. `SheetBody` y el
 * pie fijo de `DialogFooter` ponen un degradado sobre su borde inferior mientras quede contenido por bajar.
 * jsdom no tiene layout: se declaran las medidas del cuerpo que desplaza (`data-scroller`).
 */
const metrics = { scrollHeight: 500, clientHeight: 200, scrollTop: 0 }
const KEYS = ["scrollHeight", "clientHeight", "scrollTop"] as const
const originals = new Map<string, PropertyDescriptor | undefined>()

beforeEach(() => {
  metrics.scrollHeight = 500
  metrics.clientHeight = 200
  metrics.scrollTop = 0
  for (const key of KEYS) {
    originals.set(key, Object.getOwnPropertyDescriptor(HTMLElement.prototype, key) ?? Object.getOwnPropertyDescriptor(Element.prototype, key))
    Object.defineProperty(HTMLElement.prototype, key, {
      configurable: true,
      get() { return this.hasAttribute("data-scroller") || this.getAttribute("role") === "dialog" ? metrics[key] : 0 },
    })
  }
})

afterEach(() => {
  cleanup()
  for (const key of KEYS) {
    const original = originals.get(key)
    if (original) Object.defineProperty(HTMLElement.prototype, key, original)
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key]
  }
})

function scrollTo(element: HTMLElement, top: number) {
  metrics.scrollTop = top
  act(() => { fireEvent.scroll(element) })
}

function SheetExample() {
  return (
    <Sheet open>
      <SheetContent>
        <SheetTitle>Panel</SheetTitle>
        <SheetDescription>Descripción</SheetDescription>
        <SheetBody data-scroller="" data-testid="cuerpo"><p>Contenido largo</p></SheetBody>
        <SheetFooter><button type="button">Guardar</button></SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

describe("SheetBody: aviso de scroll", () => {
  it("con contenido por bajar marca el cuerpo y pone la sombra sobre el pie", () => {
    render(<SheetExample />)
    const body = screen.getByTestId("cuerpo")
    expect(body).toHaveAttribute("data-more-below", "true")
    const shade = body.nextElementSibling
    expect(shade).toHaveAttribute("aria-hidden", "true")
    // Fuera del scroll, de alto cero y antes del pie: no empuja nada.
    expect(shade).toHaveClass("h-0")
    expect(shade?.nextElementSibling?.textContent).toBe("Guardar")
    expect(shade?.firstElementChild?.className).toContain("pointer-events-none")
    expect(shade?.firstElementChild?.className).toContain("motion-reduce:animate-none")
  })

  it("al llegar al fondo la sombra desaparece, y vuelve al subir", () => {
    render(<SheetExample />)
    const body = screen.getByTestId("cuerpo")
    scrollTo(body, 300)
    expect(body).not.toHaveAttribute("data-more-below")
    expect(screen.getByTestId("cuerpo").nextElementSibling?.textContent).toBe("Guardar")
    scrollTo(body, 100)
    expect(body).toHaveAttribute("data-more-below", "true")
  })

  it("si el contenido cabe entero no hay sombra ni cambia el DOM", () => {
    metrics.scrollHeight = 200
    render(<SheetExample />)
    const body = screen.getByTestId("cuerpo")
    expect(body).not.toHaveAttribute("data-more-below")
    expect(body.nextElementSibling?.textContent).toBe("Guardar")
  })
})

function DialogExample({ sticky = true }: { sticky?: boolean }) {
  return (
    <Dialog open>
      <DialogContent>
        <DialogTitle>Diálogo</DialogTitle>
        <DialogDescription>Descripción</DialogDescription>
        <p>Formulario largo</p>
        <DialogFooter sticky={sticky}><button type="button">Guardar</button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

describe("DialogFooter fijo: aviso de scroll", () => {
  const footer = () => screen.getByRole("button", { name: "Guardar" }).parentElement as HTMLElement

  it("mide el diálogo que lo contiene: con formulario por bajar enciende el degradado del pie", () => {
    render(<DialogExample />)
    expect(footer()).toHaveAttribute("data-more-below")
    expect(footer().className).toContain("data-[more-below]:before:opacity-100")
    expect(footer().className).toContain("motion-reduce:before:transition-none")
  })

  it("al llegar al fondo lo apaga", () => {
    render(<DialogExample />)
    scrollTo(screen.getByRole("dialog"), 300)
    expect(footer()).not.toHaveAttribute("data-more-below")
  })

  it("un pie que no es fijo no lleva degradado", () => {
    render(<DialogExample sticky={false} />)
    expect(footer()).not.toHaveAttribute("data-more-below")
    expect(footer().className).not.toContain("before:")
  })
})
