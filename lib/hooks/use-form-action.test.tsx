// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react"
import { notFound, redirect } from "next/navigation"
import { startTransition } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { SUCCESS_HOLD_MS } from "@/lib/motion"


import { runFormAction, useFormAction, type FormActionState, type FormServerAction } from "./use-form-action"

const INITIAL: FormActionState = { ok: false }

/** Acción de formulario con la firma real del repo, para que el genérico del hook sea el mismo. */
function formAction(result: FormServerAction) {
  return vi.fn<FormServerAction>(result)
}

/** `useActionState` resuelve el estado al terminar la acción: hay que esperarla dentro de `act`. */
async function submit(dispatch: (payload: FormData) => void, formData: FormData = new FormData()) {
  await act(async () => { startTransition(() => dispatch(formData)) })
}

describe("useFormAction", () => {
  /*
  * Sin conexión, el `fetch` de la Server Action rechaza. Sin try/catch la
   * excepción subía al error boundary de la página —que desmonta el `<form>` con
   * todo lo tecleado— y «Intentar de nuevo» lo remontaba vacío.
   */
  it("un fallo de red queda como estado «sin conexión» y no se propaga", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {})
    const action = formAction(async () => { throw new TypeError("Failed to fetch") })
    const { result } = renderHook(() => useFormAction(action, { initialState: INITIAL }))

    await submit(result.current[1])

    await waitFor(() => expect(result.current[0].message).toBe(
      "Sin conexión: tus datos siguen aquí. Revisa la señal y vuelve a intentarlo.",
    ))
    expect(result.current[0]).toMatchObject({ ok: false, offline: true })
    expect(consola).not.toHaveBeenCalled()
    consola.mockRestore()
  })
  it("un rechazo de la acción se entrega tal cual", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {})
    const rejection: FormActionState = {
      ok: false,
      message: "Revisa los campos marcados: El motivo es obligatorio.",
      fieldErrors: { reason: ["El motivo es obligatorio."] },
    }
    const action = formAction(async () => rejection)
    const { result } = renderHook(() => useFormAction(action, { initialState: INITIAL }))

    await submit(result.current[1])

    await waitFor(() => expect(result.current[0]).toBe(rejection))
    expect(result.current[3]("reason")).toBe("El motivo es obligatorio.")
    expect(consola).not.toHaveBeenCalled()
    consola.mockRestore()
  })
  it("un éxito se entrega tal cual", async () => {
    const action = formAction(async () => ({ ok: true, message: "Ajuste registrado." }))
    const { result } = renderHook(() => useFormAction(action, { initialState: INITIAL }))

    await submit(result.current[1])

    await waitFor(() => expect(result.current[0]).toMatchObject({ ok: true, message: "Ajuste registrado." }))
    expect(result.current[3]("reason")).toBeUndefined()
  })
  /*
   * Una excepción que no es de red sí es un defecto: se absorbe para no tirar la
   * pantalla, pero no puede quedar sin rastro en la consola.
   */
  it("otra excepción devuelve el mensaje genérico, queda en la consola y no se propaga", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {})
    const defecto = new Error("boom")
    const action = formAction(async () => { throw defecto })
    const { result } = renderHook(() => useFormAction(action, { initialState: INITIAL }))

    await submit(result.current[1])

    await waitFor(() => expect(result.current[0].message).toBe(
      "No se pudo completar la acción. Inténtalo de nuevo.",
    ))
    expect(result.current[0].ok).toBe(false)
    expect(result.current[0].offline).toBe(false)
    expect(consola).toHaveBeenCalledWith(defecto)
    consola.mockRestore()
  })

  /*
   * `justSucceeded` (quinto elemento) alimenta el «✓ Guardado» del `SubmitButton`. Se deriva del
   * estado nuevo y vence a los SUCCESS_HOLD_MS.
   */
  describe("justSucceeded", () => {
    afterEach(() => { vi.useRealTimers() })

    it("el estado inicial no cuenta, aunque traiga ok: true", () => {
      const action = formAction(async () => ({ ok: true }))
      const { result } = renderHook(() => useFormAction(action, { initialState: { ok: true } }))
      expect(result.current[4]).toBe(false)
    })

    it("sube con un éxito y vuelve a false tras SUCCESS_HOLD_MS", async () => {
      vi.useFakeTimers()
      const action = formAction(async () => ({ ok: true, message: "Guardado" }))
      const { result } = renderHook(() => useFormAction(action, { initialState: INITIAL }))
      expect(result.current[4]).toBe(false)

      await submit(result.current[1])
      expect(result.current[4]).toBe(true)

      act(() => { vi.advanceTimersByTime(SUCCESS_HOLD_MS - 1) })
      expect(result.current[4]).toBe(true)
      act(() => { vi.advanceTimersByTime(1) })
      expect(result.current[4]).toBe(false)
    })

    it("un ok sin cambios (`unchanged`) no lo enciende", async () => {
      const action = formAction(async () => ({ ok: true, unchanged: true, message: "No hay cambios que guardar" }))
      const { result } = renderHook(() => useFormAction(action, { initialState: INITIAL }))
      await submit(result.current[1])
      await waitFor(() => expect(result.current[0].message).toBe("No hay cambios que guardar"))
      expect(result.current[4]).toBe(false)
    })

    it("un rechazo no lo enciende", async () => {
      const action = formAction(async () => ({ ok: false, message: "No" }))
      const { result } = renderHook(() => useFormAction(action, { initialState: INITIAL }))
      await submit(result.current[1])
      await waitFor(() => expect(result.current[0].message).toBe("No"))
      expect(result.current[4]).toBe(false)
    })

    it("un envío nuevo lo apaga mientras está en curso y otro éxito lo vuelve a encender", async () => {
      vi.useFakeTimers()
      let release: (state: FormActionState) => void = () => {}
      const action = formAction(async () => ({ ok: true, message: "uno" }))
      const { result } = renderHook(() => useFormAction(action, { initialState: INITIAL }))
      await submit(result.current[1])
      expect(result.current[4]).toBe(true)

      action.mockImplementationOnce(() => new Promise<FormActionState>((resolve) => { release = resolve }))
      await submit(result.current[1])
      expect(result.current[2]).toBe(true)
      expect(result.current[4]).toBe(false)

      await act(async () => { release({ ok: true, message: "dos" }) })
      expect(result.current[4]).toBe(true)
    })
  })
})

describe("runFormAction", () => {
  it("recibe el estado anterior y el FormData de la acción", async () => {
    const formData = new FormData()
    formData.set("reason", "Quedó sin stock")
    const action = formAction(async (prev, data) => ({
      ok: true,
      message: `guardado:${prev.ok}:${String(data.get("reason"))}`,
    }))

    await expect(runFormAction(action, { ok: true }, formData)).resolves.toEqual({
      ok: true,
      message: "guardado:true:Quedó sin stock",
    })
    expect(action).toHaveBeenCalledWith({ ok: true }, formData)
  })
  it("no altera un rechazo que no lanza", async () => {
    const rejection: FormActionState = { ok: false, message: "Stock insuficiente" }
    await expect(runFormAction(formAction(async () => rejection), INITIAL, new FormData())).resolves.toBe(rejection)
  })
  it("un fallo de red vuelve como estado en vez de rechazar la promesa", async () => {
    const resultado = await runFormAction(formAction(async () => { throw new TypeError("Failed to fetch") }), INITIAL, new FormData())
    expect(resultado).toMatchObject({ ok: false, offline: true })
  })
  /*
   * Una acción que guarda y termina en `redirect()` (recepción, guías, OC, nueva
   * carga) llega al cliente como promesa rechazada con el error de control de
   * Next. Si se atrapa, el guardado exitoso se pinta como «No se pudo completar
   * la acción» y quien lo ve reintenta: en recepción eso suma el stock dos veces.
   */
  it("relanza el redirect() de la acción sin pintarlo como fallo ni dejarlo en la consola", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {})
    const action = formAction(async () => { redirect("/recepcion/rec-1") })

    await expect(runFormAction(action, INITIAL, new FormData())).rejects.toMatchObject({
      digest: expect.stringMatching(/^NEXT_REDIRECT;/),
    })
    expect(consola).not.toHaveBeenCalled()
    consola.mockRestore()
  })
  it("relanza el notFound() de la acción", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {})
    const action = formAction(async () => { notFound() })

    await expect(runFormAction(action, INITIAL, new FormData())).rejects.toMatchObject({
      digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/),
    })
    expect(consola).not.toHaveBeenCalled()
    consola.mockRestore()
  })
  /* UIUX-02: React 19 vacía los campos no controlados al terminar la acción, aunque rechace. */
  it("con `keep`, un rechazo devuelve lo tecleado en esos campos", async () => {
    const formData = new FormData()
    formData.set("reason", "Quedó sin stock")
    formData.set("notes", "Se revisó el estante")

    const resultado = await runFormAction(
      formAction(async () => ({ ok: false, message: "Revisa los datos" })),
      INITIAL,
      formData,
      { keep: ["reason", "notes"] },
    )

    expect(resultado.data).toEqual({ values: { reason: "Quedó sin stock", notes: "Se revisó el estante" } })
  })
  it("con `keep`, lo que ya devolvió el servidor manda", async () => {
    const formData = new FormData()
    formData.set("reason", "del formulario")

    const resultado = await runFormAction(
      formAction(async () => ({ ok: false, message: "Revisa los datos", data: { values: { reason: "del servidor" } } })),
      INITIAL,
      formData,
      { keep: ["reason"] },
    )

    expect(resultado.data?.values).toEqual({ reason: "del servidor" })
  })
})
