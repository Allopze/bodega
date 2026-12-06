// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { SiNo } from "./ppa-form-sino"

describe("SiNo (PPA público)", () => {
  it("la opción elegida usa texto blanco sobre el verde de marca, no `primary-ink`", () => {
    // UIUX-14: `text-[var(--color-primary-ink,white)]` resolvía a primary-ink
    // (verde oscuro) sobre --color-primary (verde oscuro): 1,97:1.
    render(<SiNo name="cambio" value="no" onChange={() => {}} />)
    const chosen = screen.getByTestId("cambio-no")
    expect(chosen.className).toContain("text-white")
    expect(chosen.className).not.toContain("primary-ink")
    expect(chosen.getAttribute("aria-pressed")).toBe("true")
  })
  it("la respuesta elegida no depende sólo del color: lleva un ícono de check", () => {
    render(<SiNo name="cambio" value="si" onChange={() => {}} />)
    const chosen = screen.getByTestId("cambio-si")
    expect(chosen.querySelector("svg[aria-hidden]")).not.toBeNull()
    expect(screen.getByTestId("cambio-no").querySelector("svg")).toBeNull()
  })
  it("la rama de peligro mantiene blanco sobre rojo y también lleva el check", () => {
    render(<SiNo name="peligro" value="si" onChange={() => {}} dangerOn="si" />)
    const chosen = screen.getByTestId("peligro-si")
    expect(chosen.className).toContain("bg-[var(--color-danger)]")
    expect(chosen.className).toContain("text-white")
    expect(chosen.querySelector("svg[aria-hidden]")).not.toBeNull()
  })
  it("cumple el blanco táctil de 44 px y avisa el cambio", () => {
    const onChange = vi.fn()
    render(<SiNo name="seguro" value="" onChange={onChange} />)
    const option = screen.getByTestId("seguro-si")
    expect(option.className).toContain("min-h-11")
    fireEvent.click(option)
    expect(onChange).toHaveBeenCalledWith("si")
  })
})
