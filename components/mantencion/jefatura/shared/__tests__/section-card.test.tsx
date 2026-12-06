// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { SectionCard } from "../section-card"

describe("SectionCard", () => {
  it("parte las palabras de la descripción para que un nombre de archivo largo no desborde", () => {
    const description = "Archivo «CONSOLIDADO_CHOME_COMBUSTIBLE_MANTENCION_INSPECCION.xlsx»"
    render(
      <SectionCard title="Trabajo histórico" description={description}>
        <p>contenido</p>
      </SectionCard>,
    )

    const parrafo = screen.getByText(description)
    expect(parrafo).toHaveClass("break-words")
    expect(parrafo).toHaveClass("[overflow-wrap:anywhere]")
  })
})
