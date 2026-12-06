// @vitest-environment jsdom
/**
 * UIUX-220: decidir varias cargas de una vez decía «Cuentan / No cuentan» sin
 * explicar qué significa. La barra ahora dice el efecto de cada botón y que se
 * puede deshacer, igual que la decisión individual (`decide-load-buttons`).
 */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock("@/app/(app)/combustibles/revisar/actions", () => ({ decideFlaggedLoadsAction: vi.fn() }))

import { BulkDecideBar } from "./bulk-decide-bar"

afterEach(cleanup)

describe("BulkDecideBar · qué significa decidir", () => {
  it("dice el efecto de «Cuentan» y de «No cuentan», y que se puede deshacer", () => {
    render(<BulkDecideBar loadIds={["el-1", "el-2"]} onDone={vi.fn()} onClear={vi.fn()} />)

    expect(screen.getByText(/entran a los promedios y costos de su equipo/)).toBeInTheDocument()
    expect(screen.getByText(/dejan de sumar sus litros, pero no se borran/)).toBeInTheDocument()
    expect(screen.getByText(/Se puede deshacer en «Decididas»/)).toBeInTheDocument()
  })

  it("mantiene el caso particular de la carga duplicada", () => {
    render(<BulkDecideBar loadIds={["el-1"]} onDone={vi.fn()} onClear={vi.fn()} />)
    expect(screen.getByText(/son dos cargas distintas/)).toBeInTheDocument()
  })

  it("los dos botones nombran la decisión en plural, como la barra", () => {
    render(<BulkDecideBar loadIds={["el-1"]} onDone={vi.fn()} onClear={vi.fn()} />)
    expect(screen.getByRole("button", { name: "Cuentan" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "No cuentan" })).toBeInTheDocument()
  })
})
