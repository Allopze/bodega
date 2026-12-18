// @vitest-environment jsdom
import * as React from "react"
import { render, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { MOTION_EASE, MOTION_MS } from "@/lib/motion"

// El módulo de la librería se simula: lo que se prueba es qué opciones le pasa el hook, no la animación.
const autoAnimateRef = vi.hoisted(() => vi.fn())
const useAutoAnimate = vi.hoisted(() => vi.fn(() => [autoAnimateRef, vi.fn()] as const))
vi.mock("@formkit/auto-animate/react", () => ({ useAutoAnimate }))

import { useListMotion } from "./use-list-motion"

beforeEach(() => {
  useAutoAnimate.mockClear()
  autoAnimateRef.mockClear()
})

describe("useListMotion", () => {
  it("pasa a AutoAnimate la duración y la curva de los tokens", () => {
    renderHook(() => useListMotion())
    expect(useAutoAnimate).toHaveBeenCalledTimes(1)
    const [options] = useAutoAnimate.mock.calls[0] as unknown as [Record<string, unknown>]
    expect(options).toEqual({ duration: MOTION_MS.fast, easing: MOTION_EASE.out })
  })

  it("respeta «reducir movimiento»: nunca pasa disrespectUserMotionPreference", () => {
    renderHook(() => useListMotion())
    const [options] = useAutoAnimate.mock.calls[0] as unknown as [Record<string, unknown>]
    expect(options).not.toHaveProperty("disrespectUserMotionPreference")
  })

  it("la entrada (duración × 1,5 en la librería) no pasa del tope de 300 ms de DESIGN.md", () => {
    renderHook(() => useListMotion())
    const [options] = useAutoAnimate.mock.calls[0] as unknown as [{ duration: number }]
    expect(options.duration * 1.5).toBeLessThanOrEqual(300)
  })

  it("devuelve el ref de la librería, que va en el contenedor padre", () => {
    const { result } = renderHook(() => useListMotion<HTMLUListElement>())
    expect(result.current).toBe(autoAnimateRef)
    function List() {
      const ref = useListMotion<HTMLUListElement>()
      return <ul ref={ref}><li>uno</li></ul>
    }
    const { container } = render(<List />)
    expect(autoAnimateRef).toHaveBeenCalledWith(container.querySelector("ul"))
  })

  it("las opciones son el mismo objeto en cada render (la librería las captura una vez)", () => {
    const { rerender } = renderHook(() => useListMotion())
    rerender()
    const first = (useAutoAnimate.mock.calls[0] as unknown[])[0]
    const second = (useAutoAnimate.mock.calls[1] as unknown[])[0]
    expect(second).toBe(first)
  })
})
