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
const getImputation = vi.fn()
vi.mock("./actions", () => ({ listTrainingCoursesAction: (...args: unknown[]) => listCourses(...args) }))
vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({
  getPdtpInstrumentLinksAction: (...args: unknown[]) => getLinks(...args),
  getPdtpFactImputationAction: (...args: unknown[]) => getImputation(...args),
}))

const { CourseLinkField, NOT_COUNTED_TEXT } = await import("./course-link-field")

const item = (id: string, code: string, title: string, isActive = true) => ({
  id, code, title, itemType: "course", audience: "Todo el personal", origin: "user", isActive, sessionCount: 0, linkCount: 0,
})

const imputed = (over: Record<string, unknown> = {}) => ({
  activityId: "a-12", programId: "p-1", programYear: 2026, n: 12, title: "Capacitar en trabajo en altura", href: null, ...over,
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
  getImputation.mockResolvedValue({ ok: true, data: { activities: [] } })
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
    expect(getImputation).not.toHaveBeenCalled()
    expect(getLinks).not.toHaveBeenCalled()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("con el curso y la faena elegidos dice a qué actividades se imputará la sesión, con el motor y la fecha de la sesión", async () => {
    getImputation.mockResolvedValue({ ok: true, data: { activities: [imputed()] } })
    render(<Harness />)
    await choose("Primeros auxilios")
    expect(await screen.findByText(/Se imputará a:/)).toHaveTextContent("Se imputará a: N°12 Capacitar en trabajo en altura (PDTP 2026).")
    expect(getImputation).toHaveBeenCalledWith({ instrument: { sourceType: "capacitacion_ocurrencia", sourceId: "c-1", eventType: "close" }, worksiteId: "ws-1", date: "2026-12-01" })
    // Con actividades no hace falta leer los vínculos.
    expect(getLinks).not.toHaveBeenCalled()
  })

  it("la actividad es un enlace sólo si la respuesta trae `href`", async () => {
    getImputation.mockResolvedValue({ ok: true, data: { activities: [imputed({ href: "/prevencion/pdtp/p-1/habilitacion?actividad=a-12" }), imputed({ activityId: "a-14", n: 14, title: "Revisar arneses" })] } })
    render(<Harness />)
    await choose("Primeros auxilios")
    const open = await screen.findByRole("link", { name: "N°12 Capacitar en trabajo en altura (PDTP 2026)" })
    expect(open.getAttribute("href")).toBe("/prevencion/pdtp/p-1/habilitacion?actividad=a-12")
    expect(screen.queryByRole("link", { name: /N°14/ })).toBeNull()
    expect(screen.getByText(/N°14 Revisar arneses \(PDTP 2026\)/)).toBeTruthy()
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

  it("quien registra sin acceso al programa también ve a qué cuenta; si no cuenta en ninguna, el texto es general (no puede ver por qué)", async () => {
    getLinks.mockResolvedValue({ ok: false, message: "No tienes permisos para realizar esta acción" })
    const { unmount } = render(<Harness />)
    await choose("Primeros auxilios")
    expect(await screen.findByText(NOT_COUNTED_TEXT)).toBeTruthy()
    expect(screen.queryByText(/todavía no está vinculado/)).toBeNull()
    unmount()

    getImputation.mockResolvedValue({ ok: true, data: { activities: [imputed()] } })
    render(<Harness />)
    await choose("Primeros auxilios")
    expect(await screen.findByText(/Se imputará a:/)).toBeTruthy()
  })

  it("si el motor dice que no cuenta en ninguna, aunque los vínculos digan que sí cubren, manda el motor", async () => {
    getLinks.mockResolvedValue({ ok: true, data: { links: [link()], catalogBindings: [], canManage: true, manageHint: null } })
    render(<Harness />)
    await choose("Primeros auxilios")
    expect(await screen.findByText(NOT_COUNTED_TEXT)).toBeTruthy()
    expect(screen.queryByText(/Se imputará a/)).toBeNull()
  })

  it("sin faena pide elegirla y no consulta al motor", async () => {
    render(<Harness worksiteId="" />)
    await choose("Primeros auxilios")
    expect(await screen.findByText("Elige la faena para ver a qué actividades del programa preventivo cuenta.")).toBeTruthy()
    expect(getImputation).not.toHaveBeenCalled()
  })

  it("si la consulta falla (sin permiso, sin conexión) no dice nada: callar es mejor que afirmar que no está vinculado", async () => {
    getImputation.mockResolvedValue({ ok: false, message: "No tienes permisos para realizar esta acción" })
    render(<Harness />)
    await choose("Primeros auxilios")
    await waitFor(() => expect(getImputation).toHaveBeenCalled())
    expect(screen.queryByText(/todavía no está vinculado|no está vinculado|Se imputará a|Ninguna de las actividades/)).toBeNull()
    expect(getLinks).not.toHaveBeenCalled()

    cleanup()
    getImputation.mockRejectedValue(new Error("red"))
    render(<Harness />)
    await choose("Primeros auxilios")
    await waitFor(() => expect(getImputation).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("si no cargan los cursos lo avisa y el registro sigue siendo posible sin curso", async () => {
    listCourses.mockResolvedValue({ ok: false, message: "No se pudieron cargar los cursos." })
    render(<Harness />)
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar los cursos.")
  })
})
