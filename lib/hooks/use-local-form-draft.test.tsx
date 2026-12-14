// @vitest-environment jsdom
import { act, render, renderHook, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { LocalDraftNotice } from "@/components/pwa/local-draft-notice"
import { writeLocalFormDraft } from "@/lib/pwa/local-form-draft"
import { useLocalFormDraft } from "./use-local-form-draft"

describe("useLocalFormDraft", () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear() })

  it("restaura el borrador del usuario tras hidratar y no el de otro", () => {
    writeLocalFormDraft("f", { userId: "u-1" }, { a: "x" })
    const mine = renderHook(() => useLocalFormDraft({ formKey: "f", userId: "u-1" }))
    expect(mine.result.current.restored?.values).toEqual({ a: "x" })
    expect(mine.result.current.status).toBe("saved")
    const other = renderHook(() => useLocalFormDraft({ formKey: "f", userId: "u-2" }))
    expect(other.result.current.restored).toBeNull()
  })

  it("tras clear (enviado) un guardado tardío no revive el borrador, hasta rearm", () => {
    const { result } = renderHook(() => useLocalFormDraft({ formKey: "f", userId: "u-1" }))
    act(() => result.current.save({ a: "1" }))
    expect(localStorage.getItem("chome:draft:f")).not.toBeNull()
    act(() => result.current.clear())
    act(() => result.current.save({ a: "2" }))
    expect(localStorage.getItem("chome:draft:f")).toBeNull()
    expect(result.current.status).toBe("sent")
    act(() => result.current.rearm())
    act(() => result.current.save({ a: "3" }))
    expect(localStorage.getItem("chome:draft:f")).not.toBeNull()
  })

  it("modo session no escribe en localStorage", () => {
    const { result } = renderHook(() => useLocalFormDraft({ formKey: "p", userId: null, mode: "session" }))
    act(() => result.current.save({ a: "1" }))
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.getItem("chome:draft:p")).not.toBeNull()
  })
})

describe("LocalDraftNotice", () => {
  it("distingue guardado en el teléfono de enviado", () => {
    const { rerender } = render(<LocalDraftNotice status="saved" savedAt="2026-12-13T15:00:00Z" />)
    expect(screen.getByRole("status").textContent).toMatch(/Guardado en este teléfono.*Aún no se envió/)
    rerender(<LocalDraftNotice status="sent" />)
    expect(screen.getByRole("status").textContent).toBe("Enviado.")
    rerender(<LocalDraftNotice status="idle" />)
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("en escritorio dice «este equipo» y no «este teléfono»", () => {
    const { rerender } = render(<LocalDraftNotice status="saved" savedAt="2026-12-13T15:00:00Z" place="este equipo" />)
    expect(screen.getByRole("status").textContent).toMatch(/Guardado en este equipo.*Aún no se envió/)
    rerender(<LocalDraftNotice status="unavailable" place="este equipo" />)
    expect(screen.getByRole("status").textContent).toMatch(/No se pudo guardar en este equipo/)
  })
})
