// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Sheet, useSheetDirty } from "../dialog"

/**
 * Movimiento de la hoja inferior: asa de arrastre, bajada animada antes de avisar al padre, cierre inmediato con «reducir movimiento»
 * y arrastre de la cabecera con eventos de puntero (sin librerías: `useSheetDrag` en dialog.tsx).
 * jsdom no trae Web Animations ni `setPointerCapture`, así que cada prueba pone su propio `Element.animate` y su propio `matchMedia`;
 * el reloj del arrastre (`performance.now`) y el alto de la hoja (`offsetHeight`) se fijan a mano para controlar la velocidad y el 25 %.
 */

const originalMatchMedia = window.matchMedia

function reduceMotion(reduce: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion: reduce"),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
}

/** Una `Animation` de mentira que termina cuando la prueba lo decide. */
function fakeAnimation() {
  let finish: () => void = () => {}
  const finished = new Promise<void>((resolve) => { finish = resolve })
  return { animation: { finished, cancel: vi.fn() }, finish }
}

let animate: ReturnType<typeof vi.fn>
let running: ReturnType<typeof fakeAnimation>[]

function installAnimate() {
  running = []
  animate = vi.fn(() => {
    const next = fakeAnimation()
    running.push(next)
    return next.animation
  })
  Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, writable: true, value: animate })
}

const backdrop = () => document.querySelector<HTMLElement>(".sheetbg")!
const asking = () => screen.queryByRole("alertdialog", { name: "¿Descartar lo que escribiste?" })

beforeEach(() => {
  document.body.innerHTML = '<div id="mant-content"></div><div id="mant-modals"></div>'
})
afterEach(() => {
  cleanup()
  window.matchMedia = originalMatchMedia
  delete (HTMLElement.prototype as { animate?: unknown }).animate
})

describe("Sheet: asa de arrastre", () => {
  it("la cabecera lleva un asa decorativa (aria-hidden) y no es un control", () => {
    reduceMotion(false)
    render(<Sheet title="Hoja" onClose={() => {}}><p>Contenido</p></Sheet>)
    const head = document.querySelector(".sheet-head")!
    const grip = head.querySelector(".sheet-grip")
    expect(grip).not.toBeNull()
    expect(grip).toHaveAttribute("aria-hidden", "true")
    // El asa no entra en el árbol de accesibilidad ni en el orden de Tab: «Cerrar» sigue siendo la salida con teclado.
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Cerrar"])
  })

  it("un pointerdown en la cabecera, o en uno de sus botones, no rompe nada ni cierra la hoja", () => {
    reduceMotion(false)
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose} back={{ label: "Volver", onClick: () => {} }}><p>Contenido</p></Sheet>)
    fireEvent.pointerDown(document.querySelector(".sheet-head")!)
    fireEvent.pointerDown(screen.getByRole("button", { name: /Volver/ }))
    fireEvent.pointerDown(screen.getByRole("button", { name: "Cerrar" }))
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe("Sheet: cierre con movimiento reducido", () => {
  it("cierra al instante, sin esperar ninguna animación", () => {
    reduceMotion(true)
    installAnimate()
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(animate).not.toHaveBeenCalled()
  })

  it("el fondo y Esc también cierran al instante", () => {
    reduceMotion(true)
    installAnimate()
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)

    fireEvent.click(backdrop())
    fireEvent.keyDown(document, { key: "Escape" })
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(animate).not.toHaveBeenCalled()
  })
})

describe("Sheet: cierre con movimiento", () => {
  it("anima la bajada y avisa al padre sólo cuando termina", async () => {
    reduceMotion(false)
    installAnimate()
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    // La hoja baja y el fondo se funde, en paralelo.
    expect(animate).toHaveBeenCalledTimes(2)
    const keyframes = animate.mock.calls.map((call) => call[0] as Keyframe[])
    expect(keyframes.some((frames) => frames.some((frame) => String(frame.transform).includes("translateY(100%)")))).toBe(true)
    expect(keyframes.some((frames) => frames.some((frame) => "backgroundColor" in frame))).toBe(true)
    expect(onClose).not.toHaveBeenCalled()

    await act(async () => { running[1]!.finish() })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it("mientras baja, un segundo toque no lo cierra dos veces ni reinicia la animación", async () => {
    reduceMotion(false)
    installAnimate()
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    fireEvent.keyDown(document, { key: "Escape" })
    expect(animate).toHaveBeenCalledTimes(2)

    await act(async () => { running[1]!.finish() })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it("si la animación nunca termina (pestaña en segundo plano), un temporizador cierra igual", async () => {
    reduceMotion(false)
    installAnimate()
    vi.useFakeTimers()
    try {
      const onClose = vi.fn()
      render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
      fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
      expect(onClose).not.toHaveBeenCalled()
      await act(async () => { vi.advanceTimersByTime(500) })
      expect(onClose).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("con cambios sin guardar pregunta primero: no baja hasta que se descarta", async () => {
    reduceMotion(false)
    installAnimate()
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose} dirty><p>Contenido</p></Sheet>)

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    expect(asking()).toBeTruthy()
    expect(animate).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // «Seguir editando»: la hoja se queda donde estaba.
    fireEvent.click(screen.getByRole("button", { name: "Seguir editando" }))
    await waitFor(() => expect(asking()).toBeNull())
    expect(animate).not.toHaveBeenCalled()

    // «Descartar»: ahora sí baja, y el padre se entera al final.
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }))
    expect(animate).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => { running[1]!.finish() })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it("si el padre desmonta la hoja antes de que termine la bajada, no se le avisa dos veces", async () => {
    reduceMotion(false)
    installAnimate()
    const onClose = vi.fn()
    const { unmount } = render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    unmount()
    await act(async () => { running[1]!.finish() })
    expect(onClose).not.toHaveBeenCalled()
  })

  it("los botones de dentro que cierran con `useSheetGuard().confirmThen(onClose)` bajan igual que «Cerrar»", async () => {
    reduceMotion(false)
    installAnimate()
    const onClose = vi.fn()
    const { useSheetGuard } = await import("../dialog")
    function Cancel() {
      const { confirmThen } = useSheetGuard()
      return <button type="button" onClick={() => confirmThen(onClose)}>Cancelar</button>
    }
    render(<Sheet title="Hoja" onClose={onClose}><Cancel /></Sheet>)

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    expect(animate).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => { running[1]!.finish() })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })
})

describe("Sheet: arrastre de la cabecera", () => {
  /** Alto de la hoja en la prueba: el 25 % son 100 px. */
  const HEIGHT = 400
  let now = 0
  const pointer = { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0 }

  beforeEach(() => {
    now = 0
    vi.spyOn(performance, "now").mockImplementation(() => now)
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(HEIGHT)
  })
  afterEach(() => { vi.restoreAllMocks() })

  const head = () => document.querySelector<HTMLElement>(".sheet-head")!
  const panel = () => document.querySelector<HTMLElement>(".sheet")!
  const down = (target: Element, y: number) => fireEvent.pointerDown(target, { ...pointer, clientY: y })
  const move = (y: number, atMs: number) => { now = atMs; fireEvent.pointerMove(head(), { ...pointer, clientY: y }) }
  const up = (y: number, atMs: number) => { now = atMs; fireEvent.pointerUp(head(), { ...pointer, clientY: y }) }

  it("la hoja sigue al puntero hacia abajo mientras se arrastra la cabecera", () => {
    reduceMotion(false)
    render(<Sheet title="Hoja" onClose={() => {}}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(140, 50)
    expect(panel().style.transform).toBe("translateY(40px)")
    move(180, 100)
    expect(panel().style.transform).toBe("translateY(80px)")
  })

  it("hacia arriba casi no sube: un 4 % del recorrido y nunca más de 6 px", () => {
    reduceMotion(false)
    render(<Sheet title="Hoja" onClose={() => {}}><p>Contenido</p></Sheet>)
    down(head(), 300)
    move(200, 50)
    expect(panel().style.transform).toBe("translateY(-4px)")
    move(-500, 100)
    expect(panel().style.transform).toBe("translateY(-6px)")
  })

  it("un arrastre corto y lento vuelve a su sitio con una transición corta y no cierra", async () => {
    reduceMotion(false)
    installAnimate()
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(160, 400)
    // Frenó antes de soltar: nada de velocidad en los últimos 100 ms.
    up(160, 900)

    expect(onClose).not.toHaveBeenCalled()
    // El estilo en línea se limpia y la vuelta es una animación desde donde se soltó, en 180 ms.
    expect(panel().style.transform).toBe("")
    expect(animate).toHaveBeenCalledTimes(1)
    expect(animate.mock.calls[0]![0]).toEqual([{ transform: "translateY(60px)" }, { transform: "translateY(0)" }])
    expect(animate.mock.calls[0]![1]).toMatchObject({ duration: 180 })
  })

  it("con movimiento reducido el arrastre sigue a la mano, pero la vuelta es de golpe y sin animación", () => {
    reduceMotion(true)
    installAnimate()
    render(<Sheet title="Hoja" onClose={() => {}}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(160, 400)
    expect(panel().style.transform).toBe("translateY(60px)")
    up(160, 900)
    expect(panel().style.transform).toBe("")
    expect(animate).not.toHaveBeenCalled()
  })

  it("un arrastre de más del 25 % del alto llama a onClose (de inmediato con movimiento reducido)", () => {
    reduceMotion(true)
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(180, 300)
    move(260, 700)
    up(260, 1200)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("con movimiento, el arrastre largo baja desde donde se soltó y avisa al terminar la bajada", async () => {
    reduceMotion(false)
    installAnimate()
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(260, 400)
    up(260, 1200)

    expect(onClose).not.toHaveBeenCalled()
    const frames = animate.mock.calls.map((call) => call[0] as Keyframe[])
    expect(frames.some((keyframes) => String(keyframes[0]?.transform) === "translateY(160px)" && String(keyframes[1]?.transform) === "translateY(100%)")).toBe(true)
    await act(async () => { running[1]!.finish() })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it("un arrastre justo debajo del 25 % vuelve; justo encima cierra", () => {
    reduceMotion(true)
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(199, 400)
    up(199, 900)
    expect(onClose).not.toHaveBeenCalled()

    down(head(), 100)
    move(201, 1400)
    up(201, 1900)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("un arrastre corto pero rápido (más de 500 px/s en los últimos 100 ms) cierra", () => {
    reduceMotion(true)
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(112, 20)
    move(140, 50)
    // 40 px en 50 ms = 800 px/s, muy por debajo del 25 % del alto.
    up(140, 60)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("lo lento no cuenta como flick: 40 px en 90 ms son unos 440 px/s y vuelve", () => {
    reduceMotion(true)
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(120, 20)
    move(140, 90)
    up(140, 100)
    expect(onClose).not.toHaveBeenCalled()
  })

  it("con cambios sin guardar vuelve a su sitio y pregunta; «Descartar» cierra", async () => {
    reduceMotion(true)
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose} dirty><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(260, 400)
    up(260, 1200)

    expect(asking()).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    expect(panel().style.transform).toBe("")

    fireEvent.click(screen.getByRole("button", { name: "Descartar" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("con cambios sin guardar, un arrastre corto no pregunta nada", () => {
    reduceMotion(true)
    render(<Sheet title="Hoja" onClose={() => {}} dirty><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(130, 400)
    up(130, 900)
    expect(asking()).toBeNull()
  })

  it("«Seguir editando» tras un arrastre largo deja la hoja abierta", async () => {
    reduceMotion(true)
    const onClose = vi.fn()
    function Typing() {
      useSheetDirty(true)
      return <p>Escribiendo</p>
    }
    render(<Sheet title="Hoja" onClose={onClose}><Typing /></Sheet>)
    down(head(), 100)
    move(260, 400)
    up(260, 1200)
    expect(asking()).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Seguir editando" }))
    await waitFor(() => expect(asking()).toBeNull())
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog", { name: "Hoja" })).toBeTruthy()
  })

  it("un pointerdown sobre un botón de la cabecera no inicia el arrastre", () => {
    reduceMotion(false)
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose} back={{ label: "Volver", onClick: () => {} }}><p>Contenido</p></Sheet>)
    for (const name of [/Volver/, "Cerrar"]) {
      down(screen.getByRole("button", { name }), 100)
      move(300, 400)
      up(300, 900)
    }
    expect(panel().style.transform).toBe("")
    expect(onClose).not.toHaveBeenCalled()
  })

  it("un pointerdown sobre el contenido no arrastra la hoja", () => {
    reduceMotion(false)
    render(<Sheet title="Hoja" onClose={() => {}}><p>Contenido</p></Sheet>)
    down(screen.getByText("Contenido"), 100)
    move(300, 400)
    expect(panel().style.transform).toBe("")
  })

  it("el botón derecho del ratón y un segundo dedo no arrastran", () => {
    reduceMotion(false)
    render(<Sheet title="Hoja" onClose={() => {}}><p>Contenido</p></Sheet>)
    fireEvent.pointerDown(head(), { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 2, clientY: 100 })
    move(300, 400)
    expect(panel().style.transform).toBe("")
    fireEvent.pointerDown(head(), { pointerId: 2, pointerType: "touch", isPrimary: false, button: 0, clientY: 100 })
    fireEvent.pointerMove(head(), { pointerId: 2, pointerType: "touch", isPrimary: false, clientY: 300 })
    expect(panel().style.transform).toBe("")
  })

  it("un toque en la cabecera, sin moverse más de unos píxeles, no es un arrastre", () => {
    reduceMotion(false)
    render(<Sheet title="Hoja" onClose={() => {}}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(102, 30)
    expect(panel().style.transform).toBe("")
  })

  it("pointercancel devuelve la hoja a su sitio y no la cierra, aunque se haya arrastrado mucho", () => {
    reduceMotion(true)
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(300, 400)
    expect(panel().style.transform).toBe("translateY(200px)")
    fireEvent.pointerCancel(head(), { ...pointer, clientY: 300 })
    expect(panel().style.transform).toBe("")
    expect(onClose).not.toHaveBeenCalled()
  })

  it("pide la captura del puntero cuando el navegador la tiene (jsdom no la trae)", () => {
    reduceMotion(false)
    const capture = vi.fn()
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, writable: true, value: capture })
    try {
      render(<Sheet title="Hoja" onClose={() => {}}><p>Contenido</p></Sheet>)
      down(head(), 100)
      expect(capture).toHaveBeenCalledWith(1)
    } finally {
      delete (HTMLElement.prototype as { setPointerCapture?: unknown }).setPointerCapture
    }
  })

  it("el clic que algunos navegadores disparan al soltar no cierra por el fondo, y un rato después sí", async () => {
    reduceMotion(true)
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
    down(head(), 100)
    move(160, 400)
    up(160, 900)
    fireEvent.click(backdrop())
    expect(onClose).not.toHaveBeenCalled()

    await new Promise((resolve) => setTimeout(resolve, 100))
    fireEvent.click(backdrop())
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("mientras baja animada, soltar otro arrastre no vuelve a cerrar", async () => {
    reduceMotion(false)
    installAnimate()
    const onClose = vi.fn()
    render(<Sheet title="Hoja" onClose={onClose}><p>Contenido</p></Sheet>)
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    expect(animate).toHaveBeenCalledTimes(2)
    down(head(), 100)
    move(300, 400)
    up(300, 900)
    expect(animate).toHaveBeenCalledTimes(2)
    await act(async () => { running[1]!.finish() })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })
})
