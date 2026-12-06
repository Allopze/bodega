// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ErrorState } from "@/components/ui/error-state"

afterEach(cleanup)

describe("ErrorState", () => {
  it("dice la causa en lenguaje de usuario y ofrece reintentar", () => {
    const onRetry = vi.fn()
    render(<ErrorState cause="La lista de facturas no respondió." onRetry={onRetry} />)

    expect(screen.getByRole("heading", { name: "No se pudo cargar" })).toBeTruthy()
    expect(screen.getByText("La lista de facturas no respondió.")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it("sin `onRetry` no pinta un botón que no hace nada", () => {
    render(<ErrorState title="Sin conexión" cause="No hay red disponible." />)

    expect(screen.getByRole("heading", { name: "Sin conexión" })).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
  })
})
