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

  it("`wide` lleva el tope que comparte la TopBar y `full` no tiene tope", () => {
    expect(clases().contains(PAGE_WIDE_MAX)).toBe(true)
    expect(clases("wide").contains(PAGE_WIDE_MAX)).toBe(true)
    expect(clases("full").contains(PAGE_WIDE_MAX)).toBe(false)
  })

  // Revisión de admin 2026-12-19: centrado, el contenido angosto quedaba lejos del título.
  it("`form` y `workbench` ponen su tope adentro de la columna de la TopBar, alineados a la izquierda", () => {
    for (const [width, tope] of [["form", "max-w-4xl"], ["workbench", "max-w-352"]] as const) {
      const view = render(<PageContainer width={width} className="space-y-4">contenido</PageContainer>)
      const exterior = view.container.firstElementChild!
      const interior = exterior.firstElementChild!
      expect(exterior.classList.contains(PAGE_WIDE_MAX), width).toBe(true)
      expect(interior.classList.contains(tope), width).toBe(true)
      expect(interior.classList.contains("mx-auto"), width).toBe(false)
      expect(interior.classList.contains("space-y-4"), width).toBe(true)
      expect(interior.textContent).toBe("contenido")
      view.unmount()
    }
  })
})
