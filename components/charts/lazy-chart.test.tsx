// @vitest-environment jsdom

/**
 * M3 (revisión UI/UX 2026-12-08): «Reintentar» no recuperaba un chunk que no
 * llegó. `next/dynamic` es un `React.lazy` y un `lazy` guarda la promesa
 * rechazada: remontarlo relanzaba el mismo error sin volver a pedir el módulo.
 * Es el fallo más común en terreno (red móvil) y el que el botón promete arreglar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// En vitest `next/dynamic` resuelve a la versión de Pages (react-loadable); el
// App Router la reemplaza por `app-dynamic`, que es la que envuelve `React.lazy`
// y la que corre en producción.
vi.mock("next/dynamic", async () => {
  const appDynamic = await import("next/dist/shared/lib/app-dynamic")
  return { default: appDynamic.default }
})
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { lazyChart } from "./lazy-chart"

function Drawn({ title }: { title: string }) {
  return <p>{title} dibujado</p>
}

let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  consoleError.mockRestore()
})

describe("lazyChart", () => {
  it("«Reintentar» vuelve a pedir el chunk que falló y pinta el gráfico", async () => {
    const chunkError = Object.assign(new Error("Loading chunk 812 failed."), { name: "ChunkLoadError" })
    const load = vi.fn<() => Promise<typeof Drawn>>()
      .mockRejectedValueOnce(chunkError)
      .mockResolvedValue(Drawn)
    const Chart = lazyChart(load, "la tendencia operativa")

    render(<Chart title="Tendencia" />)

    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toContain("No se pudo dibujar la tendencia operativa.")
    expect(load).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))

    expect(await screen.findByText("Tendencia dibujado")).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it("una instancia montada después del reintento usa el módulo ya recuperado", async () => {
    const load = vi.fn<() => Promise<typeof Drawn>>()
      .mockRejectedValueOnce(new Error("Failed to fetch dynamically imported module"))
      .mockResolvedValue(Drawn)
    const Chart = lazyChart(load, "el ranking")

    const { unmount } = render(<Chart title="Primero" />)
    await screen.findByRole("alert")
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
    await screen.findByText("Primero dibujado")
    unmount()

    render(<Chart title="Segundo" />)

    expect(await screen.findByText("Segundo dibujado")).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
    expect(load).toHaveBeenCalledTimes(2)
  })
})
