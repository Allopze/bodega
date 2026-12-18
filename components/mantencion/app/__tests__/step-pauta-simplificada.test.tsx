// @vitest-environment jsdom
import { useReducer } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flowReducer } from "@/lib/mantencion/client/flow"
import { newDraft, type FlowDraft } from "@/lib/mantencion/client/flow-types"
import { StepPauta } from "../step-pauta"

/*
 * SIM-APP-1: marcar la pauta no pide un segundo toque («Listo · seguir/cerrar») y, con un solo sistema (la pauta de producción),
 * la lista va plana: sin cabecera ni cierre.
 */

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia
})
afterEach(cleanup)

const item = (key: string, group: string) => ({ key, name: `Punto ${key}`, group, manufacturerWarning: false, detail: null, brandNote: null })

function draftWith(checklist: FlowDraft["checklist"]): FlowDraft {
  return { ...newDraft({ userId: "u-mec", kind: "P", vehicleId: "veh-1", id: "d-1", now: new Date("2026-12-02T12:00:00Z") }), checklist, openGroup: 0 }
}

function Harness({ initial }: { initial: FlowDraft }) {
  const [draft, dispatch] = useReducer(flowReducer, initial)
  return (
    <>
      <StepPauta draft={draft} dispatch={dispatch} />
      <output data-testid="state">{JSON.stringify({ open: draft.openGroup, marks: draft.marks })}</output>
    </>
  )
}
const state = () => JSON.parse(screen.getByTestId("state").textContent ?? "{}") as { open: number; marks: Record<string, string> }

describe("pauta con varios sistemas", () => {
  const initial = () => draftWith([item("a1", "Motor"), item("a2", "Motor"), item("b1", "Frenos")])

  it("«Todo realizado» abre el siguiente sistema y ya no hay botón «Listo · …»", () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(screen.getByRole("button", { name: "Todo realizado en Motor (2)" }))
    expect(state().open).toBe(1)
    expect(screen.getByRole("button", { name: /^Frenos/ }).getAttribute("aria-expanded")).toBe("true")
    expect(screen.queryByRole("button", { name: /^Listo · / })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Todo realizado en Frenos (1)" }))
    expect(screen.queryByRole("button", { name: /^Listo · / })).toBeNull()
  })

  it("la cabecera sigue abriendo y cerrando a mano", () => {
    render(<Harness initial={initial()} />)
    const motor = screen.getByRole("button", { name: /^Motor/ })
    expect(motor.getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(motor)
    expect(screen.getByRole("button", { name: /^Motor/ }).getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(screen.getByRole("button", { name: /^Frenos/ }))
    expect(state().open).toBe(1)
  })

  it("con un «No realizado» sin motivo el sistema no se cierra al marcar todo", () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(within0("Punto a1", "No realizado"))
    fireEvent.click(screen.getByRole("button", { name: "Marcar el que falta como realizado" }))
    expect(state().open).toBe(0)
    expect(state().marks).toMatchObject({ a1: "NR", a2: "R" })
    expect(screen.getByLabelText("¿Por qué no se realizó?")).toBeTruthy()
  })
})

function within0(groupName: string, button: string): HTMLElement {
  const group = screen.getByRole("group", { name: groupName })
  const found = Array.from(group.querySelectorAll("button")).find((candidate) => candidate.textContent === button)
  if (!found) throw new Error(`Sin botón ${button} en ${groupName}`)
  return found
}

describe("pauta con un solo sistema (producción)", () => {
  const initial = () => draftWith([item("c1", "Lista de verificación"), item("c2", "Lista de verificación"), item("c3", "Lista de verificación")])

  it("va plana: sin cabecera ni botón de cierre, con «Marcar los 3 ítems como realizados» y la indicación debajo", () => {
    render(<Harness initial={initial()} />)
    expect(screen.queryByRole("button", { name: /^Lista de verificación/ })).toBeNull()
    expect(screen.queryByText("Lista de verificación")).toBeNull()
    expect(screen.queryByRole("button", { name: /^Listo · / })).toBeNull()
    const all = screen.getByRole("button", { name: "Marcar los 3 ítems como realizados" })
    expect(all.parentElement?.textContent).toContain("Después corrige solo lo que no se hizo o no aplica.")
    // Los tres ítems se ven sin abrir nada.
    for (const key of ["c1", "c2", "c3"]) expect(screen.getByRole("group", { name: `Punto ${key}` })).toBeTruthy()
    fireEvent.click(all)
    expect(state().marks).toEqual({ c1: "R", c2: "R", c3: "R" })
    expect(screen.queryByRole("button", { name: /^Marcar los/ })).toBeNull()
  })

  it("se mantiene la marca por ítem y el motivo de cada «No realizado»", () => {
    render(<Harness initial={initial()} />)
    fireEvent.click(screen.getByRole("button", { name: "Marcar los 3 ítems como realizados" }))
    fireEvent.click(within0("Punto c2", "No realizado"))
    expect(state().marks.c2).toBe("NR")
    expect(screen.getByLabelText("¿Por qué no se realizó?")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Falta repuesto" }))
    expect((screen.getByLabelText("¿Por qué no se realizó?") as HTMLInputElement).value).toBe("Falta repuesto")
  })

  it("con marcas previas dice cuántos faltan", () => {
    render(<Harness initial={{ ...initial(), marks: { c1: "R" } }} />)
    expect(screen.getByRole("button", { name: "Marcar los 2 que faltan como realizados" })).toBeTruthy()
  })
})
