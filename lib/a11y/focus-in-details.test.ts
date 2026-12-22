// @vitest-environment jsdom

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { focusInDetails } from "./focus-in-details"

type Snapshot = { step: "focus" | "scroll"; id: string; open: boolean[]; still: boolean[] }

let steps: Snapshot[] = []
const allDetails = () => [...document.querySelectorAll("details")]
const snapshot = (step: Snapshot["step"], id: string) => steps.push({
  step,
  id,
  open: allDetails().map((block) => block.open),
  still: allDetails().map((block) => block.hasAttribute("data-no-motion")),
})

beforeEach(() => {
  steps = []
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) { snapshot("scroll", this.id) })
})
afterEach(() => { document.body.innerHTML = "" })

function mount(html: string) {
  document.body.innerHTML = html
  document.addEventListener("focusin", (event) => snapshot("focus", (event.target as HTMLElement).id), { once: true })
}

describe("focusInDetails", () => {
  it("abre sin animación los bloques plegados que contienen el campo y después se la devuelve", () => {
    mount(`<details><details><input id="campo" /></details></details>`)
    focusInDetails(document.getElementById("campo")!)

    expect(document.getElementById("campo")).toHaveFocus()
    // Primero el foco y luego el desplazamiento, las dos veces con todo abierto y quieto.
    expect(steps).toEqual([
      { step: "focus", id: "campo", open: [true, true], still: [true, true] },
      { step: "scroll", id: "campo", open: [true, true], still: [true, true] },
    ])
    expect(allDetails().some((block) => block.hasAttribute("data-no-motion"))).toBe(false)
  })

  it("también detiene la de un bloque que la pantalla acaba de abrir", () => {
    mount(`<details open><input id="campo" /></details>`)
    focusInDetails(document.getElementById("campo")!)
    expect(steps.map((step) => step.still)).toEqual([[true], [true]])
    expect(allDetails()[0]).not.toHaveAttribute("data-no-motion")
  })

  it("respeta un bloque que nunca se anima y centra el grupo cuando se le indica", () => {
    mount(`<details data-no-motion><div id="grupo"><button id="si">Sí</button></div></details>`)
    focusInDetails(document.getElementById("si")!, document.getElementById("grupo")!)
    expect(steps.map(({ step, id }) => [step, id])).toEqual([["focus", "si"], ["scroll", "grupo"]])
    expect(allDetails()[0]).toHaveAttribute("data-no-motion")
  })

  // jsdom no anima: el efecto en el navegador lo cubre la E2E del RE-20 («Terminar» con el bloque plegado).
  it("`data-no-motion` cancela una apertura ya empezada, no sólo las siguientes", () => {
    const css = readFileSync(join(__dirname, "..", "..", "app", "globals.css"), "utf8")
    expect(css).toMatch(/details\[data-no-motion\]::details-content \{\s*transition: none;/)
  })
})
