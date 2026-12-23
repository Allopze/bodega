// @vitest-environment jsdom
/**
 * La línea «Se imputará a…» de las pantallas de ejecución: la respuesta la da el
 * motor, la ve quien ejecuta sin tener acceso al PDTP, no pide configurar nada y
 * calla cuando no se pudo consultar.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const action = vi.fn()
vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({ getPdtpFactImputationAction: (...args: unknown[]) => action(...args) }))

const { PdtpFactImputation, imputedActivityLabel } = await import("./pdtp-fact-imputation")

const REF = { sourceType: "inspeccion", sourceId: "tpl-1", eventType: "execute" as const }
const activity = (n: number, over: Record<string, unknown> = {}) => ({ activityId: `a-${n}`, programId: "p-1", programYear: 2026, n, title: `Actividad ${n}`, href: null, ...over })
const EMPTY = "Esta plantilla no está vinculada al programa preventivo en esta faena."

beforeEach(() => { action.mockResolvedValue({ ok: true, data: { activities: [activity(1)] } }) })
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("PdtpFactImputation", () => {
  it("el rótulo de una actividad es «N°12 título (PDTP 2026)»", () => {
    expect(imputedActivityLabel({ n: 12, title: "Capacitar en altura", programYear: 2026 })).toBe("N°12 Capacitar en altura (PDTP 2026)")
  })

  it("«Se imputará a» antes del hecho y «Se imputó a» después; la fecha viaja sólo si se da", async () => {
    const { rerender } = render(<PdtpFactImputation instrument={REF} worksiteId="ws-1" emptyText={EMPTY} />)
    expect(await screen.findByText("Se imputará a: N°1 Actividad 1 (PDTP 2026).")).toBeTruthy()
    expect(action).toHaveBeenCalledWith({ instrument: REF, worksiteId: "ws-1" })

    rerender(<PdtpFactImputation instrument={REF} worksiteId="ws-1" tense="past" date="2026-10-19" emptyText={EMPTY} />)
    expect(await screen.findByText("Se imputó a: N°1 Actividad 1 (PDTP 2026).")).toBeTruthy()
    expect(action).toHaveBeenLastCalledWith({ instrument: REF, worksiteId: "ws-1", date: "2026-10-19" })
  })

  it("nombra hasta tres y cuenta el resto", async () => {
    action.mockResolvedValue({ ok: true, data: { activities: [1, 2, 3, 4, 5].map((n) => activity(n)) } })
    render(<PdtpFactImputation instrument={REF} worksiteId="ws-1" emptyText={EMPTY} />)
    expect(await screen.findByText(/Se imputará a:/)).toHaveTextContent("Se imputará a: N°1 Actividad 1 (PDTP 2026); N°2 Actividad 2 (PDTP 2026); N°3 Actividad 3 (PDTP 2026) y 2 más.")
  })

  it("sin actividades dice lo que se le pasó; con `silentWhenEmpty` calla", async () => {
    action.mockResolvedValue({ ok: true, data: { activities: [] } })
    const { unmount } = render(<PdtpFactImputation instrument={REF} worksiteId="ws-1" emptyText={EMPTY} />)
    expect(await screen.findByText(EMPTY)).toBeTruthy()
    unmount()

    render(<PdtpFactImputation instrument={REF} worksiteId="ws-1" emptyText={EMPTY} silentWhenEmpty />)
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("con error, sin permiso o sin red no dice nada", async () => {
    action.mockResolvedValue({ ok: false, message: "No tienes permisos para realizar esta acción" })
    const { unmount } = render(<PdtpFactImputation instrument={REF} worksiteId="ws-1" emptyText={EMPTY} />)
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole("status")).toBeNull()
    unmount()

    action.mockRejectedValue(new TypeError("Failed to fetch"))
    render(<PdtpFactImputation instrument={REF} worksiteId="ws-1" emptyText={EMPTY} />)
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("sin instrumento o sin faena no consulta", () => {
    const { unmount } = render(<PdtpFactImputation instrument={null} worksiteId="ws-1" emptyText={EMPTY} />)
    unmount()
    render(<PdtpFactImputation instrument={REF} worksiteId="" emptyText={EMPTY} />)
    expect(action).not.toHaveBeenCalled()
  })
})
