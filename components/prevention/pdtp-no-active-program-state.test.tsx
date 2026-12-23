// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PdtpNoActiveProgramState } from "./pdtp-no-active-program-state"

describe("PdtpNoActiveProgramState", () => {
  it("con el programa en borrador abre el programa y no ofrece crear otro", () => {
    render(
      <PdtpNoActiveProgramState
        year={2026}
        state="borrador"
        programId="pdtp-2026-v1"
        programVersion={1}
        programStatus="draft"
        canManage
      />,
    )

    const open = screen.getByRole("link", { name: "Abrir el programa" })
    expect(open).toHaveAttribute("href", "/prevencion/pdtp/pdtp-2026-v1")
    expect(screen.queryByRole("link", { name: "Crear programa" })).toBeNull()
    expect(
      screen.getByRole("heading", { name: "El programa 2026 (v1) está en borrador y aún no se activa" }),
    ).toBeInTheDocument()
  })
  it("en revisión lo dice con ese estado y tampoco ofrece crear", () => {
    render(
      <PdtpNoActiveProgramState year={2026} state="en revisión" programId="pdtp-2026-v2" programVersion={2} programStatus="in_review" canManage />,
    )
    expect(
      screen.getByRole("heading", { name: "El programa 2026 (v2) está en revisión y aún no se activa" }),
    ).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Crear programa" })).toBeNull()
  })
  it("sin ningún programa del año ofrece crearlo", () => {
    render(<PdtpNoActiveProgramState year={2027} state="ninguno" canManage />)
    expect(screen.getByRole("link", { name: "Crear programa" })).toHaveAttribute("href", "/prevencion/pdtp/nuevo?anio=2027")
    expect(screen.queryByRole("link", { name: "Abrir el programa" })).toBeNull()
  })
  it("quien no gestiona el programa no recibe el CTA de crear", () => {
    render(<PdtpNoActiveProgramState year={2027} state="ninguno" canManage={false} />)
    expect(screen.queryByRole("link", { name: "Crear programa" })).toBeNull()
    expect(screen.getByRole("link", { name: "Ver programas" })).toBeInTheDocument()
  })
})
