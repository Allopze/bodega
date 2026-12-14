// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const reportPreventionIncidentAction = vi.hoisted(() => vi.fn())
const queueIncidentReport = vi.hoisted(() => vi.fn(async () => {}))
const listQueuedIncidentReports = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => []))
const flushIncidentReportQueue = vi.hoisted(() => vi.fn(async () => ({ synchronized: 0, pending: 0, rejected: 0 })))
const migrateLegacyIncidentReportQueue = vi.hoisted(() => vi.fn(async () => 0))
const discardQueuedIncidentReport = vi.hoisted(() => vi.fn(async () => undefined))
const putRe20OfflineDraft = vi.hoisted(() => vi.fn(async () => ({})))
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}))

vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock("../actions", () => ({ reportPreventionIncidentAction }))
vi.mock("./offline-incident-queue", () => ({
  createIncidentSubmissionId: () => "sub-1",
  flushIncidentReportQueue,
  listQueuedIncidentReports,
  migrateLegacyIncidentReportQueue,
  discardQueuedIncidentReport,
  queueIncidentReport,
}))
vi.mock("@/lib/prevention/re20-offline-drafts", () => ({ putRe20OfflineDraft }))

import { IncidentReportForm } from "./incident-report-form"

const NARRATIVE = "relato largo escrito en el celular por el supervisor"

function renderForm() {
  const view = render(
    <IncidentReportForm
      worksites={[{ id: "w1", name: "Faena Norte", code: "FN" }]}
      defaultDate="2026-08-07"
      defaultTime="10:00"
      userId="user-test"
    />,
  )
  fireEvent.change(screen.getByLabelText(/Empresa o empleador/), { target: { value: "Constructora X" } })
  fireEvent.change(screen.getByLabelText(/Lugar exacto/), { target: { value: "Frente 3, cancha de acopio" } })
  fireEvent.change(screen.getByLabelText(/¿Qué ocurrió\?/), { target: { value: NARRATIVE } })
  return view
}

/** La gravedad potencial no trae valor por defecto: hay que elegirla antes de enviar. */
async function pickPotential(name = "Baja") {
  Element.prototype.scrollIntoView = vi.fn()
  fireEvent.click(screen.getByRole("combobox", { name: "Gravedad potencial" }))
  fireEvent.click(await screen.findByRole("option", { name }))
}

function narrative() {
  return screen.getByLabelText(/¿Qué ocurrió\?/) as HTMLTextAreaElement
}

const QUEUED_ENTRY = {
  id: "incident-report:offline-1",
  kind: "incident_report",
  createdAt: "2026-08-07T10:00:00.000Z",
  updatedAt: "2026-08-07T10:00:00.000Z",
  attempts: 0,
  payload: { clientSubmissionId: "offline-1", location: "Patio norte" },
}

describe("IncidentReportForm", () => {
  beforeEach(() => {
    listQueuedIncidentReports.mockReset().mockResolvedValue([])
    flushIncidentReportQueue.mockClear()
    migrateLegacyIncidentReportQueue.mockClear()
    putRe20OfflineDraft.mockClear()
    queueIncidentReport.mockClear()
    discardQueuedIncidentReport.mockClear()
    reportPreventionIncidentAction.mockClear()
  })

  it("conserva el relato cuando el servidor rechaza el reporte", async () => {
    // React 19 resetea el <form> apenas arranca la acción de `action={fn}`, así
    // que un {ok:false} borraba el relato ya escrito.
    reportPreventionIncidentAction.mockResolvedValue({
      ok: false,
      message: "La hora de conocimiento no puede ser anterior a la ocurrencia.",
    })
    const { container } = renderForm()

    await pickPotential()

    fireEvent.submit(container.querySelector("form")!)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("La hora de conocimiento no puede ser anterior a la ocurrencia."))
    expect(narrative().value).toBe(NARRATIVE)
    expect((screen.getByLabelText(/Empresa o empleador/) as HTMLInputElement).value).toBe("Constructora X")
  })

  it("no envía sin gravedad potencial elegida y lo dice", async () => {
    const { container } = renderForm()
    fireEvent.submit(container.querySelector("form")!)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Elige la gravedad potencial, o «No lo sé»."))
    expect(reportPreventionIncidentAction).not.toHaveBeenCalled()
  })

  it("«No lo sé» envía Baja con la marca potentialUnsure", async () => {
    reportPreventionIncidentAction.mockResolvedValue({ ok: true, message: "Incidente reportado", incidentId: "inc-1" })
    const { container } = renderForm()
    await pickPotential("No lo sé: que lo clasifique Prevención")
    fireEvent.submit(container.querySelector("form")!)
    await waitFor(() => expect(reportPreventionIncidentAction).toHaveBeenCalledWith(expect.objectContaining({ potentialSeverity: "low", potentialUnsure: true })))
  })

  it("limpia el formulario cuando el reporte se acepta", async () => {
    reportPreventionIncidentAction.mockResolvedValue({ ok: true, message: "Incidente reportado", incidentId: "inc-1" })
    const { container } = renderForm()

    await pickPotential()

    fireEvent.submit(container.querySelector("form")!)

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Incidente reportado"))
    expect(narrative().value).toBe("")
  })

  it("limpia el formulario cuando el reporte queda encolado sin conexión", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    try {
      const { container } = renderForm()

      await pickPotential()

      fireEvent.submit(container.querySelector("form")!)

      await waitFor(() => expect(queueIncidentReport).toHaveBeenCalled())
      // Sin limpiar, reenviar genera otro clientSubmissionId y duplica el incidente.
      expect(narrative().value).toBe("")
    } finally {
      onLine.mockRestore()
    }
  })

  it("permite crear un reporte desde el shell offline aunque el navegador tenga conexión", async () => {
    reportPreventionIncidentAction.mockClear()
    const view = render(
      <IncidentReportForm
        worksites={[{ id: "w1", name: "Faena Norte", code: "FN" }]}
        defaultDate="2026-08-07"
        defaultTime="10:00"
        userId="user-test"
        offlineOnly
      />,
    )
    fireEvent.change(screen.getByLabelText(/Empresa o empleador/), { target: { value: "Constructora X" } })
    fireEvent.change(screen.getByLabelText(/Lugar exacto/), { target: { value: "Frente 3, cancha de acopio" } })
    fireEvent.change(screen.getByLabelText(/¿Qué ocurrió\?/), { target: { value: NARRATIVE } })
    await pickPotential()
    fireEvent.submit(view.container.querySelector("form")!)
    await waitFor(() => expect(queueIncidentReport).toHaveBeenCalled())
    expect(reportPreventionIncidentAction).not.toHaveBeenCalled()
  })
  it("con conexión y sin nada pendiente no muestra avisos ni pide preparar nada", () => {
    renderForm()
    expect(screen.queryByRole("status")).toBeNull()
    expect(screen.queryByText(/bóveda|frase|cifrad/i)).toBeNull()
    expect(screen.queryByRole("button", { name: /preparar para/i })).toBeNull()
  })

  it("sin conexión avisa, en lenguaje de usuario, que lo escrito se guarda solo y se envía al volver la señal", () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    try {
      renderForm()
      const notice = screen.getByRole("status")
      expect(notice.textContent).toContain("Sin conexión: lo que escribas se guarda en este equipo y se envía al volver la señal.")
      expect(notice.textContent).toContain("No cierres sesión hasta entonces.")
      expect(screen.queryByText(/bóveda|frase|cifrad/i)).toBeNull()
      expect(screen.getByRole("button", { name: "Guardar para enviar después" })).toBeTruthy()
    } finally {
      onLine.mockRestore()
    }
  })

  it("con reportes guardados con conexión los envía solo al cargar y los muestra mientras tanto", async () => {
    listQueuedIncidentReports.mockResolvedValue([QUEUED_ENTRY])
    renderForm()
    await waitFor(() => expect(flushIncidentReportQueue).toHaveBeenCalledWith("user-test", expect.any(Function)))
    expect(await screen.findByText("1 reporte guardado en este equipo, sin enviar.")).toBeTruthy()
    expect(screen.getByText("Reporte en Patio norte")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Enviar ahora" })).toBeTruthy()
  })

  it("sin conexión con reportes guardados dice que se enviarán al volver la conexión y no intenta enviarlos", async () => {
    listQueuedIncidentReports.mockResolvedValue([QUEUED_ENTRY, { ...QUEUED_ENTRY, id: "incident-report:offline-2" }])
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    try {
      renderForm()
      expect(await screen.findByText("2 reportes guardados en este equipo, se enviarán al volver la conexión.")).toBeTruthy()
      expect(flushIncidentReportQueue).not.toHaveBeenCalled()
    } finally {
      onLine.mockRestore()
    }
  })

  it("avisa aparte los reportes que el servidor rechazó y no los cuenta como pendientes", async () => {
    listQueuedIncidentReports.mockResolvedValue([{ ...QUEUED_ENTRY, rejected: true, lastError: "La faena no existe" }])
    renderForm()
    expect(await screen.findByText(/1 reporte fue rechazado por el servidor/)).toBeTruthy()
    expect(screen.queryByText(/guardado en este equipo, sin enviar/)).toBeNull()
  })

  it("al cargar guarda las faenas en este equipo y pasa la cola antigua al almacén de la persona", async () => {
    renderForm()
    await waitFor(() => expect(migrateLegacyIncidentReportQueue).toHaveBeenCalledWith("user-test"))
    expect(putRe20OfflineDraft).toHaveBeenCalledWith("user-test", expect.objectContaining({
      id: "incident-report-config",
      kind: "incident_report_config",
      payload: expect.objectContaining({ worksites: [{ id: "w1", name: "Faena Norte", code: "FN" }] }),
    }))
  })

  it("en la pantalla sin conexión no migra, no guarda faenas ni envía", async () => {
    render(<IncidentReportForm worksites={[{ id: "w1", name: "Faena Norte", code: "FN" }]} defaultDate="2026-08-07" defaultTime="10:00" userId="user-test" offlineOnly />)
    await waitFor(() => expect(listQueuedIncidentReports).toHaveBeenCalled())
    expect(migrateLegacyIncidentReportQueue).not.toHaveBeenCalled()
    expect(putRe20OfflineDraft).not.toHaveBeenCalled()
    expect(flushIncidentReportQueue).not.toHaveBeenCalled()
    expect(screen.getByRole("status").textContent).toContain("se envía cuando abras la aplicación con conexión")
  })

  it("fija el conocimiento en la ocurrencia hasta que se abre «Lo supiste después»", async () => {
    const { container } = renderForm()
    // Por defecto se pide una sola vez la fecha y la hora del evento: el bloque
    // con la segunda pareja nace cerrado.
    expect((container.querySelector("details") as HTMLDetailsElement).open).toBe(false)

    fireEvent.change(screen.getByLabelText("Hora de ocurrencia"), { target: { value: "07:30" } })
    expect((screen.getByLabelText("Hora de conocimiento") as HTMLInputElement).value).toBe("07:30")
  })

  it("con gravedad grave avisa, exige medidas inmediatas y marca la suspensión", async () => {
    // Radix centra la opción elegida con `scrollIntoView`, que jsdom no implementa.
    Element.prototype.scrollIntoView = vi.fn()
    renderForm()
    fireEvent.click(screen.getByRole("combobox", { name: "Gravedad real conocida" }))
    fireEvent.click(await screen.findByRole("option", { name: "Grave" }))

    // La tarjeta de emergencia reemplaza al aviso amarillo (INC-01).
    expect(await screen.findByRole("alert")).toHaveTextContent("600 42 000 22")
    expect(screen.getByRole("link", { name: /Llamar al 600 42 000 22/ })).toHaveAttribute("href", "tel:6004200022")
    expect(screen.getByLabelText(/Medidas inmediatas/)).toBeRequired()
    expect((screen.getByRole("checkbox", { name: "Operación suspendida" }) as HTMLInputElement).checked).toBe(true)
  })

  it("FR-25: las casillas rápidas escriben las medidas inmediatas y marcar «Faena suspendida» suspende la operación", async () => {
    renderForm()
    const measures = screen.getByLabelText(/Medidas inmediatas/) as HTMLTextAreaElement
    fireEvent.click(screen.getByRole("checkbox", { name: "Primeros auxilios" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "Faena suspendida" }))
    expect(measures.value).toContain("primeros auxilios")
    expect(measures.value).toContain("Faena suspendida.")
    expect(measures.value.trim().length).toBeGreaterThanOrEqual(10)
    expect((screen.getByRole("checkbox", { name: "Operación suspendida" }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByRole("checkbox", { name: "Primeros auxilios" }))
    expect(measures.value).not.toContain("primeros auxilios")
  })

  it("sin gravedad ni criterios no muestra la tarjeta de emergencia", () => {
    renderForm()
    expect(screen.queryByRole("link", { name: /Llamar al 600 42 000 22/ })).toBeNull()
  })

  it("un criterio de grave sin lesión muestra la tarjeta, exige medidas, suspende y se envía", async () => {
    reportPreventionIncidentAction.mockResolvedValue({ ok: true, message: "Incidente reportado", incidentId: "inc-1" })
    const { container } = renderForm()
    fireEvent.click(screen.getByRole("checkbox", { name: /Caída de más de 1,8 m/ }))

    expect(await screen.findByRole("link", { name: /Llamar al 600 42 000 22/ })).toHaveAttribute("href", "tel:6004200022")
    expect(screen.getByLabelText(/Medidas inmediatas/)).toBeRequired()
    expect((screen.getByRole("checkbox", { name: "Operación suspendida" }) as HTMLInputElement).checked).toBe(true)

    fireEvent.change(screen.getByLabelText(/Medidas inmediatas/), { target: { value: "Se detuvo la faena y se aisló la zona" } })
    await pickPotential()
    fireEvent.submit(container.querySelector("form")!)
    await waitFor(() => expect(reportPreventionIncidentAction).toHaveBeenCalled())
    const payload = reportPreventionIncidentAction.mock.calls.at(-1)![0]
    expect(payload).toMatchObject({
      isFatalOrSerious: true,
      operationsSuspended: true,
      seriousCriteria: { fallOver18m: true },
    })
    expect(typeof payload.suspendedAt).toBe("string")
  })

  it("«No lo sé» muestra la tarjeta sin exigir medidas", async () => {
    renderForm()
    fireEvent.click(screen.getByRole("checkbox", { name: /No lo sé: avisar a Prevención ahora/ }))
    expect(await screen.findByRole("link", { name: /Llamar al 600 42 000 22/ })).toBeTruthy()
    expect(screen.getByLabelText(/Medidas inmediatas/)).not.toBeRequired()
  })

  it("en accidente de trayecto no pregunta por criterios ni muestra la tarjeta", async () => {
    Element.prototype.scrollIntoView = vi.fn()
    renderForm()
    fireEvent.click(screen.getByRole("combobox", { name: "Tipo de evento" }))
    fireEvent.click(await screen.findByRole("option", { name: "Accidente de trayecto" }))
    expect(screen.queryByRole("checkbox", { name: /Caída de más de 1,8 m/ })).toBeNull()
    expect(screen.queryByRole("link", { name: /Llamar al 600 42 000 22/ })).toBeNull()
  })

  it("H12: un trayecto con gravedad «Grave» no marca ni anuncia la suspensión de la operación", async () => {
    Element.prototype.scrollIntoView = vi.fn()
    renderForm()
    fireEvent.click(screen.getByRole("combobox", { name: "Tipo de evento" }))
    fireEvent.click(await screen.findByRole("option", { name: "Accidente de trayecto" }))
    fireEvent.click(screen.getByRole("combobox", { name: "Gravedad real conocida" }))
    fireEvent.click(await screen.findByRole("option", { name: "Grave" }))
    expect((screen.getByRole("checkbox", { name: "Operación suspendida" }) as HTMLInputElement).checked).toBe(false)
    expect(screen.getByRole("alert")).toHaveTextContent(/no suspende la faena/)
    expect(screen.getByRole("alert")).not.toHaveTextContent(/Dejamos marcada/)
  })

  it("sin conexión con un grave muestra la tarjeta y guarda la hora de la llamada declarada", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    try {
      const { container } = renderForm()
      fireEvent.click(screen.getByRole("checkbox", { name: /Amputación/ }))
      expect(await screen.findByText(/no reemplaza el aviso por teléfono/)).toBeTruthy()
      fireEvent.click(screen.getByRole("checkbox", { name: "Ya llamé por teléfono" }))
      fireEvent.change(screen.getByLabelText("Hora de la llamada"), { target: { value: "09:30" } })
      fireEvent.change(screen.getByLabelText(/Medidas inmediatas/), { target: { value: "Se detuvo la faena y se aisló la zona" } })
      await pickPotential()
      fireEvent.submit(container.querySelector("form")!)
      await waitFor(() => expect(queueIncidentReport).toHaveBeenCalled())
      const queued = (queueIncidentReport.mock.calls as unknown as Array<[string, Record<string, unknown>]>).at(-1)![1]
      expect(queued.phoneNoticeChannel).toBe("telefono")
      expect(typeof queued.phoneNoticeAt).toBe("string")
      // H6: el día sale de ahora, no de la fecha con que se cargó la página (2026-08-07).
      expect(new Date(queued.phoneNoticeAt as string).getFullYear()).toBeGreaterThan(2026 - 1)
      expect(queued.phoneNoticeAt).not.toMatch(/^2026-08-0[67]/)
    } finally {
      onLine.mockRestore()
    }
  })

  it("precarga la razón social recibida", () => {
    render(<IncidentReportForm worksites={[{ id: "w1", name: "Faena Norte", code: "FN" }]} defaultDate="2026-08-07" defaultTime="10:00" userId="user-test" defaultCompanyName="Servicios Chome" />)
    expect((screen.getByLabelText(/Empresa o empleador/) as HTMLInputElement).value).toBe("Servicios Chome")
  })

  it("descartar un reporte guardado pide confirmar y dice qué se pierde antes de borrarlo", async () => {
    listQueuedIncidentReports.mockResolvedValue([QUEUED_ENTRY])
    renderForm()
    fireEvent.click(await screen.findByRole("button", { name: "Descartar" }))

    const dialogo = await screen.findByRole("dialog")
    expect(dialogo.textContent).toContain("Se perderá el reporte guardado en este teléfono. No se puede deshacer.")
    // Un toque en el botón de la fila no borra nada por sí solo.
    expect(discardQueuedIncidentReport).not.toHaveBeenCalled()

    fireEvent.click(within(dialogo).getByRole("button", { name: "Descartar el reporte" }))
    await waitFor(() => expect(discardQueuedIncidentReport).toHaveBeenCalledWith("user-test", QUEUED_ENTRY.id))
  })
})

describe("IncidentReportForm: personas involucradas (INC-05)", () => {
  const ROSTER = [
    { id: "wk-1", worksiteId: "w1", name: "Rosa Díaz", rut: "11.111.111-1", sex: "female", position: "Operadora" },
    { id: "wk-2", worksiteId: "w1", name: "Juan Soto", rut: null, sex: null, position: "Ayudante" },
    { id: "wk-3", worksiteId: "w2", name: "Otra Faena", rut: null, sex: "male", position: null },
  ]

  function renderWithRoster() {
    const view = render(
      <IncidentReportForm
        worksites={[{ id: "w1", name: "Faena Norte", code: "FN" }]}
        defaultDate="2026-08-07"
        defaultTime="10:00"
        userId="user-test"
        defaultCompanyName="Constructora X"
        roster={ROSTER}
      />,
    )
    fireEvent.change(screen.getByLabelText(/Lugar exacto/), { target: { value: "Frente 3, cancha de acopio" } })
    fireEvent.change(screen.getByLabelText(/¿Qué ocurrió\?/), { target: { value: NARRATIVE } })
    return view
  }

  beforeEach(() => {
    reportPreventionIncidentAction.mockReset()
    toast.error.mockClear()
    Element.prototype.scrollIntoView = vi.fn()
  })

  it("al elegir a alguien del padrón copia nombre y sexo, y lo envía vinculado", async () => {
    reportPreventionIncidentAction.mockResolvedValue({ ok: true, message: "Incidente reportado", incidentId: "inc-1" })
    const { container } = renderWithRoster()
    fireEvent.click(screen.getByRole("checkbox", { name: /Hay personas involucradas/ }))

    const search = screen.getByRole("combobox", { name: "Persona 1 del padrón" })
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: "Rosa" } })
    // Sólo la dotación de la faena elegida: «Otra Faena» no se ofrece.
    expect(screen.queryByRole("option", { name: /Otra Faena/ })).toBeNull()
    fireEvent.mouseDown(screen.getByRole("option", { name: /Rosa Díaz/ }))
    expect((screen.getByLabelText("Sexo") as HTMLInputElement).value).toBe("Mujer")

    await pickPotential()

    fireEvent.submit(container.querySelector("form")!)
    await waitFor(() => expect(reportPreventionIncidentAction).toHaveBeenCalled())
    expect(reportPreventionIncidentAction.mock.calls.at(-1)![0].people).toEqual([
      expect.objectContaining({ workerId: "wk-1", displayLabel: "Rosa Díaz", employerName: "Constructora X", sex: "female", relationshipType: "employee" }),
    ])
  })

  it("un tercero sin sexo no se envía y dice qué falta", async () => {
    const { container } = renderWithRoster()
    fireEvent.click(screen.getByRole("checkbox", { name: /Hay personas involucradas/ }))
    fireEvent.click(screen.getByRole("combobox", { name: "Origen" }))
    fireEvent.click(await screen.findByRole("option", { name: /Tercero/ }))
    fireEvent.change(screen.getByLabelText(/Nombre/), { target: { value: "Pedro Contratista" } })

    await pickPotential()

    fireEvent.submit(container.querySelector("form")!)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/indica el sexo/)))
    expect(reportPreventionIncidentAction).not.toHaveBeenCalled()
  })

  it("quien viene del padrón sin sexo registrado tampoco se envía hasta indicarlo (F75)", async () => {
    const { container } = renderWithRoster()
    fireEvent.click(screen.getByRole("checkbox", { name: /Hay personas involucradas/ }))
    const search = screen.getByRole("combobox", { name: "Persona 1 del padrón" })
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: "Juan" } })
    fireEvent.mouseDown(screen.getByRole("option", { name: /Juan Soto/ }))
    // El padrón no lo tiene: se pide aquí, antes de reportar, no recién al cerrar el caso.
    expect(screen.getByText(/El padrón no lo tiene: elígelo aquí/)).toBeTruthy()

    await pickPotential()

    fireEvent.submit(container.querySelector("form")!)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/indica el sexo/)))
    expect(reportPreventionIncidentAction).not.toHaveBeenCalled()
  })

  it("admite varias personas y permite quitar una", () => {
    renderWithRoster()
    fireEvent.click(screen.getByRole("checkbox", { name: /Hay personas involucradas/ }))
    fireEvent.click(screen.getByRole("button", { name: /Agregar persona/ }))
    expect(screen.getByText("Persona 2")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Quitar a la persona 2/ }))
    expect(screen.queryByText("Persona 2")).toBeNull()
  })

  it("sin conexión guarda las personas en la cola", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    try {
      const { container } = renderWithRoster()
      fireEvent.click(screen.getByRole("checkbox", { name: /Hay personas involucradas/ }))
      fireEvent.click(screen.getByRole("combobox", { name: "Origen" }))
      fireEvent.click(await screen.findByRole("option", { name: /Tercero/ }))
      fireEvent.change(screen.getByLabelText(/Nombre/), { target: { value: "Pedro Contratista" } })
      fireEvent.click(screen.getByRole("combobox", { name: /Sexo/ }))
      fireEvent.click(await screen.findByRole("option", { name: "Hombre" }))

      await pickPotential()

      fireEvent.submit(container.querySelector("form")!)
      await waitFor(() => expect(queueIncidentReport).toHaveBeenCalled())
      const queued = (queueIncidentReport.mock.calls.at(-1) as unknown as [string, { people: unknown[] }])[1]
      expect(queued.people).toEqual([expect.objectContaining({ displayLabel: "Pedro Contratista", sex: "male", relationshipType: "contractor" })])
    } finally {
      onLine.mockRestore()
    }
  })
})
