// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { EquipmentTypeIcon } from "./equipment-type-icon"

const drawn = (typeSlug: string | null) => render(<EquipmentTypeIcon typeSlug={typeSlug} />).container.innerHTML

describe("ícono del tipo de equipo", () => {
  it("cada tipo de la flota tiene el suyo: una excavadora no lleva el de un bulldozer", () => {
    const machines = ["excavadora", "cargador", "retroexcavadora", "minicargador", "bulldozer", "tractor", "camioneta", "camion"].map(drawn)
    expect(machines.every((svg) => svg.startsWith("<svg") && svg.includes("aria-hidden"))).toBe(true)
    expect(new Set(machines).size).toBe(machines.length)
  })

  it("un tipo sin ícono propio no toma prestado el de otro", () => {
    expect(drawn("hidrolavadora")).toBe("")
    expect(drawn(null)).toBe("")
  })
})
