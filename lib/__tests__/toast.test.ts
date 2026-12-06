import { describe, it, expect, vi, beforeEach } from "vitest"

const mocks = vi.hoisted(() => {
  const error = vi.fn()
  const success = vi.fn()
  const defaultFn = vi.fn()
  const mockToastFn = Object.assign(defaultFn, { error, success })
  return { error, success, defaultFn, mockToastFn }
})

vi.mock("sonner", () => ({
  toast: mocks.mockToastFn,
}))

import { toast, DEFAULT_TOAST_DURATION, PERSISTENT_TOAST_DURATION } from "@/lib/toast"

describe("toast wrapper", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  /*
   * UIUX-53: a los 5 s el error desaparecía antes de que quien opera con guantes
   * o mira la máquina alcanzara a leerlo, y quedaba la impresión de que el
   * cambio se había guardado.
   */
  it("los errores duran más y se pueden cerrar a mano", () => {
    toast.error("An error occurred")
    expect(DEFAULT_TOAST_DURATION).toBeGreaterThanOrEqual(8000)
    expect(mocks.error).toHaveBeenCalledWith("An error occurred", {
      duration: DEFAULT_TOAST_DURATION,
      closeButton: true,
      style: { "--progress-duration": `${DEFAULT_TOAST_DURATION}ms` },
    })
  })
  it("respects user option overrides for error toasts", () => {
    toast.error("An error occurred", { duration: 8000, description: "try again" })
    expect(mocks.error).toHaveBeenCalledWith("An error occurred", {
      duration: 8000,
      closeButton: true,
      description: "try again",
      style: { "--progress-duration": "8000ms" },
    })
  })
  it("preserves custom style alongside progress bar CSS variable", () => {
    toast.error("Styled error", { style: { background: "red" } })
    expect(mocks.error).toHaveBeenCalledWith("Styled error", {
      duration: DEFAULT_TOAST_DURATION,
      closeButton: true,
      style: { "--progress-duration": `${DEFAULT_TOAST_DURATION}ms`, background: "red" },
    })
  })
  it("un error persistente no se cierra solo y no deja la barra a medias", () => {
    toast.errorPersistent("Sin conexión: el envío quedó guardado en este equipo.")
    expect(PERSISTENT_TOAST_DURATION).toBe(Infinity)
    expect(mocks.error).toHaveBeenCalledWith("Sin conexión: el envío quedó guardado en este equipo.", {
      duration: Infinity,
      closeButton: true,
      style: { "--progress-duration": "0ms" },
    })
  })
  it("blocks SQL and parameters that reached the client boundary", () => {
    toast.error('Failed query: insert into "system_settings" values ($1)\nparams: secret')

    expect(mocks.error).toHaveBeenCalledWith(
      "No se pudo completar la acción. Intenta nuevamente.",
      expect.objectContaining({ duration: DEFAULT_TOAST_DURATION, closeButton: true }),
    )
  })
  it("blocks oversized strings instead of rendering a wall of text", () => {
    toast.error("x".repeat(2_000))

    expect(mocks.error).toHaveBeenCalledWith(
      "No se pudo completar la acción. Intenta nuevamente.",
      expect.objectContaining({ duration: DEFAULT_TOAST_DURATION, closeButton: true }),
    )
  })
  it("calls sonner success toast with normal options", () => {
    toast.success("Success!")
    expect(mocks.success).toHaveBeenCalledWith("Success!")
  })
  it("calls default toast function", () => {
    toast("Hello world")
    expect(mocks.defaultFn).toHaveBeenCalledWith("Hello world")
  })
})
