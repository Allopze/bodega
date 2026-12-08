// @vitest-environment jsdom

/**
 * Revisión UI/UX 2026-12-08 (Baja): `keep` suele escribirse literal en cada
 * render (`keep: ["reason"]`) y por identidad del arreglo la acción envuelta que
 * recibe `useActionState` cambiaba en cada render. Va en su propio archivo
 * porque necesita espiar `useActionState` para ver esa identidad.
 */
import { act, renderHook, waitFor } from "@testing-library/react"
import { startTransition } from "react"
import { describe, expect, it, vi } from "vitest"

const seenActions = vi.hoisted(() => [] as unknown[])

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>()
  return {
    ...actual,
    useActionState: ((action: unknown, ...rest: unknown[]) => {
      seenActions.push(action)
      return (actual.useActionState as (...args: unknown[]) => unknown)(action, ...rest)
    }) as unknown as typeof actual.useActionState,
  }
})
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { useFormAction, type FormActionState, type FormServerAction } from "./use-form-action"

const INITIAL: FormActionState = { ok: false }

describe("useFormAction · keep literal", () => {
  it("un `keep` nuevo con el mismo contenido no recrea la acción envuelta", () => {
    const action = vi.fn<FormServerAction>(async () => ({ ok: true }))
    seenActions.length = 0
    const { rerender } = renderHook(() => useFormAction(action, { initialState: INITIAL, keep: ["reason", "notes"] }))

    rerender()
    rerender()

    expect(seenActions.length).toBeGreaterThanOrEqual(3)
    expect(new Set(seenActions).size).toBe(1)
  })

  it("si cambia el contenido de `keep`, la acción conserva los campos nuevos", async () => {
    const action = vi.fn<FormServerAction>(async () => ({ ok: false, message: "Revisa los datos" }))
    let keep: string[] = ["reason"]
    const { result, rerender } = renderHook(() => useFormAction(action, { initialState: INITIAL, keep }))

    keep = ["notes"]
    rerender()
    const formData = new FormData()
    formData.set("reason", "Quedó sin stock")
    formData.set("notes", "Se revisó el estante")
    await act(async () => { startTransition(() => result.current[1](formData)) })

    await waitFor(() => expect(result.current[0].data).toEqual({ values: { notes: "Se revisó el estante" } }))
  })
})
