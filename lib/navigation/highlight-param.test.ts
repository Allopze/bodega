// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { HIGHLIGHT_MS } from "@/lib/motion"
import {
  HIGHLIGHT_ATTR,
  HIGHLIGHT_PARAM,
  clearHighlightParam,
  currentUrlWithHighlight,
  markHighlighted,
  readHighlightId,
  withHighlight,
  withoutHighlight,
} from "./highlight-param"

afterEach(() => {
  vi.useRealTimers()
  window.history.replaceState(null, "", "/")
})

describe("withHighlight", () => {
  it("agrega el parámetro a una ruta sin query", () => {
    expect(withHighlight("/solicitudes", "42")).toBe("/solicitudes?resaltar=42")
  })

  it("conserva el resto de la query tal como venía", () => {
    expect(withHighlight("/compras?estado=abierta&q=tornillo%20m8", "42")).toBe(
      "/compras?estado=abierta&q=tornillo%20m8&resaltar=42",
    )
  })

  it("reemplaza un `resaltar` anterior en vez de duplicarlo", () => {
    expect(withHighlight("/compras?resaltar=1&estado=abierta", "2")).toBe("/compras?estado=abierta&resaltar=2")
  })

  it("conserva el hash", () => {
    expect(withHighlight("/compras?estado=abierta#lista", "7")).toBe("/compras?estado=abierta&resaltar=7#lista")
    expect(withHighlight("/compras#lista", "7")).toBe("/compras?resaltar=7#lista")
  })

  it("codifica el id", () => {
    expect(withHighlight("/x", "a b&c")).toBe("/x?resaltar=a%20b%26c")
  })

  it("el parámetro se llama `resaltar`", () => {
    expect(HIGHLIGHT_PARAM).toBe("resaltar")
  })
})

describe("withoutHighlight", () => {
  it("quita el parámetro y la `?` si era el único", () => {
    expect(withoutHighlight("/x?resaltar=2")).toBe("/x")
    expect(withoutHighlight("/x?resaltar=2#h")).toBe("/x#h")
  })

  it("deja intacto el resto de la query", () => {
    expect(withoutHighlight("/x?a=1&resaltar=2&b=3")).toBe("/x?a=1&b=3")
  })

  it("sin el parámetro no cambia nada", () => {
    expect(withoutHighlight("/x?a=1#h")).toBe("/x?a=1#h")
  })
})

describe("currentUrlWithHighlight", () => {
  it("agrega `resaltar` a la URL que se está viendo, con sus filtros y su hash", () => {
    window.history.replaceState(null, "", "/admin/faenas?estado=activa&q=sur#lista")
    expect(currentUrlWithHighlight("ws-9")).toBe("/admin/faenas?estado=activa&q=sur&resaltar=ws-9#lista")
  })

  it("reemplaza un `resaltar` que la URL ya traía", () => {
    window.history.replaceState(null, "", "/admin/faenas?resaltar=ws-1")
    expect(currentUrlWithHighlight("ws-2")).toBe("/admin/faenas?resaltar=ws-2")
  })
})

describe("readHighlightId", () => {
  it("lee el id de un URLSearchParams", () => {
    expect(readHighlightId(new URLSearchParams("resaltar=abc&x=1"))).toBe("abc")
  })

  it("devuelve null sin parámetro, vacío o sin searchParams", () => {
    expect(readHighlightId(new URLSearchParams("x=1"))).toBeNull()
    expect(readHighlightId(new URLSearchParams("resaltar="))).toBeNull()
    expect(readHighlightId(null)).toBeNull()
    expect(readHighlightId(undefined)).toBeNull()
  })
})

describe("clearHighlightParam", () => {
  it("quita `resaltar` de la barra de direcciones y conserva query y hash", () => {
    window.history.replaceState(null, "", "/lista?estado=abierta&resaltar=9#fin")
    const replace = vi.spyOn(window.history, "replaceState")
    clearHighlightParam()
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/lista?estado=abierta#fin")
    expect(replace).toHaveBeenCalledTimes(1)
    replace.mockRestore()
  })

  it("no toca el historial si la URL no trae el parámetro", () => {
    window.history.replaceState(null, "", "/lista?estado=abierta")
    const replace = vi.spyOn(window.history, "replaceState")
    clearHighlightParam()
    expect(replace).not.toHaveBeenCalled()
    replace.mockRestore()
  })
})

describe("markHighlighted", () => {
  it("marca el elemento, lo trae a la vista y quita la marca al terminar", () => {
    vi.useFakeTimers()
    const element = document.createElement("tr")
    const scrollIntoView = vi.fn()
    element.scrollIntoView = scrollIntoView
    markHighlighted(element)
    expect(element.hasAttribute(HIGHLIGHT_ATTR)).toBe(true)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
    vi.advanceTimersByTime(HIGHLIGHT_MS - 1)
    expect(element.hasAttribute(HIGHLIGHT_ATTR)).toBe(true)
    vi.advanceTimersByTime(200)
    expect(element.hasAttribute(HIGHLIGHT_ATTR)).toBe(false)
  })

  it("devuelve una función que cancela y quita la marca de inmediato", () => {
    vi.useFakeTimers()
    const element = document.createElement("div")
    const cancel = markHighlighted(element)
    cancel()
    expect(element.hasAttribute(HIGHLIGHT_ATTR)).toBe(false)
  })

  it("no falla donde `scrollIntoView` no existe (jsdom)", () => {
    vi.useFakeTimers()
    const element = document.createElement("div")
    expect(() => markHighlighted(element)).not.toThrow()
  })
})
