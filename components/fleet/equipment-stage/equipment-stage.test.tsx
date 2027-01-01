// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { EquipmentDrawing } from "@/lib/fleet/equipment-drawing"
import type { EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import { EquipmentStage, SystemToggles, type SystemMark } from "./index"

/** Dibujo de mentira de 4×1: motor, nada, frenos, neumáticos. */
const DRAWING: EquipmentDrawing = {
  key: "prueba",
  zones: { width: 4, height: 1, order: ["frenos", "neumaticos", "motor", "hidraulico", "electrico", "transmision"], rle: "31.01.11.21." },
  anchors: Object.fromEntries((["motor", "transmision", "frenos", "neumaticos", "hidraulico", "electrico"] as const).map((system) => [system, { x: 10, y: 50, side: system === "motor" ? "top" : "bottom" }])) as EquipmentDrawing["anchors"],
  frontWheel: { x: 25, y: 80, rx: 6, ry: 13 }, code: { x: 17, y: 60, size: 1 }, credit: null,
}
const marks = (entries: Array<[EquipmentSystem, SystemMark]>) => new Map(entries)

afterEach(cleanup)

function stage(props: Partial<React.ComponentProps<typeof EquipmentStage>> = {}) {
  const onSelect = vi.fn()
  render(<EquipmentStage drawing={DRAWING} code="KA-140" alt="KA-140, visto de costado." marks={marks([["motor", "stopped"]])} onSelect={onSelect} {...props} />)
  const image = screen.getByRole("img")
  image.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 100, right: 400, bottom: 100, x: 0, y: 0, toJSON: () => ({}) })
  return { onSelect, image, tap: (x: number) => fireEvent.click(image, { clientX: x, clientY: 50 }) }
}

describe("el camión que se toca", () => {
  it("tocar una pieza la elige; fuera de las piezas, nada; la que ya estaba, la suelta", () => {
    const { onSelect, tap } = stage()
    tap(50); tap(150); tap(250); tap(350)
    expect(onSelect.mock.calls.map(([system]) => system)).toEqual(["motor", null, "frenos", "neumaticos"])
    cleanup()
    const second = stage({ active: "motor" })
    second.tap(50)
    expect(second.onSelect).toHaveBeenCalledWith(null)
  })

  it("sin `onSelect` sólo se mira", () => {
    const { tap } = stage({ onSelect: undefined })
    expect(() => tap(50)).not.toThrow()
  })

  it("rotula las partes con falla y la elegida, fuera de la imagen para no anidar controles en ella", () => {
    const { image, onSelect } = stage({ active: "frenos" })
    const names = screen.getAllByRole("button").map((button) => button.textContent)
    expect(names).toEqual(["Motor", "Frenos"])
    expect(image.querySelector("button, a")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Motor" }))
    expect(onSelect).toHaveBeenCalledWith("motor")
  })

  it("en un equipo con orugas el rótulo dice «Orugas»", () => {
    stage({ marks: marks([["neumaticos", "working"]]), tracked: true })
    expect(screen.getByRole("button").textContent).toBe("Orugas")
  })

  it("si la pintura es del color de una falla, se apaga mientras haya una marcada", () => {
    const filterOf = (image: HTMLElement) => image.querySelector("img")!.style.filter
    const yellow = { ...DRAWING, paint: 0.72 }
    expect(filterOf(stage({ drawing: yellow }).image)).toBe("saturate(0.72)")
    cleanup()
    expect(filterOf(stage({ drawing: yellow, marks: marks([]) }).image)).toBe("")
    cleanup()
    expect(filterOf(stage().image)).toBe("")
  })

  it("como selector de un formulario no lleva rótulos", () => {
    stage({ labels: false })
    expect(screen.queryAllByRole("button")).toHaveLength(0)
  })

  it("pinta cada pieza con su color y escribe el código en la puerta", () => {
    const { image } = stage({ marks: marks([["motor", "stopped"], ["frenos", "working"]]) })
    const sources = [...image.querySelectorAll("img")].map((item) => item.getAttribute("src"))
    expect(sources).toContain("/equipos/prueba/motor-stopped.webp")
    expect(sources).toContain("/equipos/prueba/frenos-working.webp")
    expect(image.textContent).toContain("KA-140")
  })
})

describe("las partes como botones", () => {
  it("dicen si están elegidas y la falla también en palabras; con orugas, «Orugas»", () => {
    const onToggle = vi.fn()
    render(<SystemToggles label="Partes de GR-07" pressed={new Set(["frenos"])} onToggle={onToggle} marks={marks([["motor", "stopped"]])} tracked />)
    expect(screen.getByRole("group", { name: "Partes de GR-07" })).toBeDefined()
    expect(screen.getByRole("button", { name: "Frenos" }).getAttribute("aria-pressed")).toBe("true")
    expect(screen.getByRole("button", { name: "Motor con una falla que detiene el equipo" })).toBeDefined()
    fireEvent.click(screen.getByRole("button", { name: "Orugas" }))
    expect(onToggle).toHaveBeenCalledWith("neumaticos")
  })
})
