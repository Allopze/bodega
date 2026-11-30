// @vitest-environment jsdom

import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PAGE_GUTTER_X, PAGE_WIDE_MAX, PageContainer } from "./page-container"

function clases(width?: "wide" | "form" | "workbench" | "full") {
  const view = render(<PageContainer width={width}>contenido</PageContainer>)
  const nodo = view.container.firstElementChild!
  view.unmount()
  return nodo.classList
}

describe("PageContainer", () => {
  // Las barras en lote pegadas al fondo (`-mx-4 md:-mx-8`) y la TopBar dependen de este gutter.
  it("todas las variantes llevan el gutter compartido y se centran", () => {
    for (const width of [undefined, "wide", "form", "workbench", "full"] as const) {
      const lista = clases(width)
      for (const clase of PAGE_GUTTER_X.split(" ")) expect(lista.contains(clase), `${width}: ${clase}`).toBe(true)
      expect(lista.contains("mx-auto"), String(width)).toBe(true)
      expect(lista.contains("w-full"), String(width)).toBe(true)
    }
  })

  it("el tope depende de la variante y `wide` es el que comparte la TopBar", () => {
    expect(clases().contains(PAGE_WIDE_MAX)).toBe(true)
    expect(clases("wide").contains(PAGE_WIDE_MAX)).toBe(true)
    expect(clases("form").contains("max-w-4xl")).toBe(true)
    expect(clases("workbench").contains("max-w-352")).toBe(true)
    expect(clases("full").contains(PAGE_WIDE_MAX)).toBe(false)
    expect(clases("form").contains(PAGE_WIDE_MAX)).toBe(false)
  })
})
