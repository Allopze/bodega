// @vitest-environment jsdom
/**
 * «Curso» (opcional) al registrar una sesión: elegir el curso y la faena dice a
 * qué actividades del programa preventivo va a contar, o que el curso todavía no
 * está vinculado. Nunca obliga a configurar nada.
 */
import { useState } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const listCourses = vi.fn()
const getLinks = vi.fn()
vi.mock("./actions", () => ({ listTrainingCoursesAction: (...args: unknown[]) => listCourses(...args) }))
vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({ getPdtpInstrumentLinksAction: (...args: unknown[]) => getLinks(...args) }))

const { CourseLinkField } = await import("./course-link-field")

const item = (id: string, code: string, title: string, isActive = true) => ({
  id, code, title, itemType: "course", audience: "Todo el personal", origin: "user", isActive, sessionCount: 0, linkCount: 0,
})

const link = (over: Record<string, unknown> = {}) => ({
  linkId: "l-1", bindingId: "b-1", programId: "p-1", programYear: 2026, programVersion: 1, programStatus: "active",
  activityId: "a-12", activityN: 12, activityTitle: "Capacitar en trabajo en altura", catalogActivityId: null,
  worksiteId: null, worksiteName: null, requirementKey: null, validFrom: "2026-01-01", validUntil: null,
  origin: "manual", createdAt: "2026-01-02T00:00:00Z", createdByName: null, instrument: {}, ...over,
})

function Harness({ worksiteId = "ws-1", onDate = "2026-12-01", initial = "" }: { worksiteId?: string; onDate?: string; initial?: string }) {
  const [value, setValue] = useState(initial)
  return <CourseLinkField id="course-link" year={2026} worksiteId={worksiteId} onDate={onDate} value={value} onChange={(next) => setValue(next)} />
}

beforeEach(() => {
  listCourses.mockResolvedValue({
    ok: true,
    data: { items: [item("c-1", "CUR-001", "Primeros auxilios"), item("c-2", "CUR-002", "Manejo defensivo", false)], page: 1, hasMore: false },
  })
  getLinks.mockResolvedValue({ ok: true, data: { links: [], catalogBindings: [], canManage: true, manageHint: null } })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function choose(label: string) {
  const input = await screen.findByRole("combobox", { name: /Curso/ })
  await waitFor(() => expect(input).toHaveProperty("disabled", false))
  fireEvent.focus(input)
  fireEvent.mouseDown(await screen.findByRole("option", { name: new RegExp(label) }))
}

describe("campo «Curso» del registro de sesión", () => {
  it("ofrece sólo los cursos activos del año, con su código", async () => {
    render(<Harness />)
    await waitFor(() => expect(listCourses).toHaveBeenCalledWith({ year: 2026, page: 1 }))
    const input = await screen.findByRole("combobox", { name: /Curso/ })
    await waitFor(() => expect(input).toHaveProperty("disabled", false))
    fireEvent.focus(input)
    expect(await screen.findByRole("option", { name: /Primeros auxilios/ })).toBeTruthy()
    expect(screen.queryByRole("option", { name: /Manejo defensivo/ })).toBeNull()
  })

  it("sin curso elegido no dice nada del programa preventivo (no obliga a configurar nada)", async () => {
    render(<Harness />)
    await screen.findByRole("combobox", { name: /Curso/ })
    expect(getLinks).not.toHaveBeenCalled()
    expect(screen.queryByText(/programa preventivo/i, { selector: "p[role=status]" })).toBeNull()
  })

  it("con el curso y la faena elegidos dice a qué actividades se imputará la sesión", async () => {
    getLinks.mockResolvedValue({ ok: true, data: { links: [link()], catalogBindings: [], canManage: true, manageHint: null } })
    render(<Harness />)
    await choose("Primeros auxilios")
    expect(await screen.findByText("Se imputará a: N° 12 Capacitar en trabajo en altura.")).toBeTruthy()
    expect(getLinks).toHaveBeenCalledWith({ sourceType: "capacitacion_ocurrencia", sourceId: "c-1", eventType: "close" })
  })

  it("un curso sin vínculos lo dice con las palabras de la pantalla", async () => {
    render(<Harness />)
    await choose("Primeros auxilios")
    expect(await screen.findByText("Este curso todavía no está vinculado al programa preventivo.")).toBeTruthy()
  })

  it("un vínculo de otra faena no se cuenta: lo dice sin afirmar que el curso no está vinculado", async () => {
    getLinks.mockResolvedValue({ ok: true, data: { links: [link({ worksiteId: "ws-9" })], catalogBindings: [], canManage: true, manageHint: null } })
    render(<Harness />)
    await choose("Primeros auxilios")
    expect(await screen.findByText(/Ninguna de las actividades vinculadas a este curso cubre esta faena/)).toBeTruthy()
  })

  it("sin faena pide elegirla antes de decir a qué cuenta", async () => {
    getLinks.mockResolvedValue({ ok: true, data: { links: [link()], catalogBindings: [], canManage: true, manageHint: null } })
    render(<Harness worksiteId="" />)
    await choose("Primeros auxilios")
    expect(await screen.findByText("Elige la faena para ver a qué actividades del programa preventivo cuenta.")).toBeTruthy()
  })

  it("si no se puede consultar el programa (sin permiso), calla en vez de afirmar que no está vinculado", async () => {
    getLinks.mockResolvedValue({ ok: false, message: "No tienes permisos para realizar esta acción" })
    render(<Harness />)
    await choose("Primeros auxilios")
    await waitFor(() => expect(getLinks).toHaveBeenCalled())
    expect(screen.queryByText(/todavía no está vinculado/)).toBeNull()
    expect(screen.queryByText(/Se imputará a/)).toBeNull()
  })

  it("si no cargan los cursos lo avisa y el registro sigue siendo posible sin curso", async () => {
    listCourses.mockResolvedValue({ ok: false, message: "No se pudieron cargar los cursos." })
    render(<Harness />)
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar los cursos.")
  })
})
