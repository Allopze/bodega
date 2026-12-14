// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const exportRecordAction = vi.fn()
const downloaded = vi.fn()
const observeRecordAction = vi.hoisted(() => vi.fn())
const markReviewedAction = vi.hoisted(() => vi.fn())
const requestVoidRecordAction = vi.hoisted(() => vi.fn())
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock("@/app/(app)/mantencion/registros/[id]/actions", () => ({
  exportRecordAction: (...args: unknown[]) => exportRecordAction(...args),
  markRecordReviewedAction: (...args: unknown[]) => markReviewedAction(...args),
  observeRecordAction,
  requestVoidRecordAction,
  voidRecordAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast: toastMock }))
// La descarga real crea un <a> con data URI; aquí sólo importa que se pida con el nombre correcto.
HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) { downloaded(this.download) }

const { RecordActions, isReviewShortcut } = await import("./record-actions")

const BASE = {
  recordId: "rec-1", folio: "MP-BIO-0001", status: "vigente" as const, review: "pendiente" as const,
  canExport: true, canObserve: false, canReview: false, canVoid: false, correctHref: null, queue: null,
}

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); localStorage.clear() })

describe("RecordActions: exportar", () => {
  it("el Excel y el PDF van en «Más acciones»: la cabecera no corta la miga (2026-12-01)", async () => {
    exportRecordAction.mockResolvedValue({ ok: true, data: { base64: "AAAA", filename: "registro-MP-BIO-0001.xlsx" } })
    render(<RecordActions {...BASE} />)
    // Ya no hay un menú «Exportar ▾» que esconda las dos descargas.
    expect(screen.queryByRole("button", { name: "Exportar" })).toBeNull()
    // El Excel no se ve en la cabecera: está en el menú «Más acciones».
    expect(screen.queryByRole("button", { name: "Exportar Excel" })).toBeNull()

    // El PDF tampoco va en la cabecera, ni como enlace plano ni como botón.
    expect(screen.queryByRole("link", { name: "Descargar PDF" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Descargar PDF" })).toBeNull()

    fireEvent.pointerDown(screen.getByRole("button", { name: "Más acciones" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Exportar Excel" }))
    await waitFor(() => expect(downloaded).toHaveBeenCalledWith("registro-MP-BIO-0001.xlsx"))
    expect(exportRecordAction).toHaveBeenCalledWith({ recordId: "rec-1" })
  })
  it("sin permiso de exportar no se dibuja ninguna de las dos descargas", () => {
    render(<RecordActions {...BASE} canExport={false} />)
    expect(screen.queryByRole("button", { name: "Más acciones" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Descargar PDF" })).toBeNull()
  })
  it("si el servidor no genera el PDF, avisa con su mensaje `{ error }` y no baja nada", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "El registro no tiene PDF disponible." }), {
      status: 404, headers: { "Content-Type": "application/json" },
    }))
    vi.stubGlobal("fetch", fetchMock)
    render(<RecordActions {...BASE} />)
    fireEvent.pointerDown(screen.getByRole("button", { name: "Más acciones" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Descargar PDF" }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("El registro no tiene PDF disponible."))
    expect(fetchMock).toHaveBeenCalledWith("/api/mantencion/registros/rec-1/pdf")
    expect(downloaded).not.toHaveBeenCalled()
  })
})

describe("RecordActions: observar", () => {
  const observable = { ...BASE, canObserve: true }
  it("cancelar descarta lo escrito: al volver a abrir, el campo sale vacío (UI-REG-2)", () => {
    render(<RecordActions {...observable} />)
    fireEvent.click(screen.getByRole("button", { name: "Observar" }))
    fireEvent.change(screen.getByLabelText(/¿Qué hay que revisar\?/), { target: { value: "Falta la lectura" } })
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    fireEvent.click(screen.getByRole("button", { name: "Observar" }))
    expect((screen.getByLabelText(/¿Qué hay que revisar\?/) as HTMLTextAreaElement).value).toBe("")
  })
  it("al enviar, avisa con el mensaje del servidor además de cerrar (UI-REG-3)", async () => {
    observeRecordAction.mockResolvedValue({ ok: true, message: "Observación enviada al mecánico (MP-BIO-0001)." })
    render(<RecordActions {...observable} />)
    fireEvent.click(screen.getByRole("button", { name: "Observar" }))
    fireEvent.change(screen.getByLabelText(/¿Qué hay que revisar\?/), { target: { value: "Falta la lectura" } })
    fireEvent.click(screen.getByRole("button", { name: "Enviar observación" }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith("Observación enviada al mecánico (MP-BIO-0001)."))
    expect(observeRecordAction).toHaveBeenCalledWith({ recordId: "rec-1", text: "Falta la lectura" })
  })
  it("al cerrar con Esc, el foco vuelve al botón «Observar» (UI-TRV-17)", async () => {
    render(<RecordActions {...observable} />)
    const trigger = screen.getByRole("button", { name: "Observar" })
    trigger.focus()
    fireEvent.click(trigger)
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy())
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })
})

describe("RecordActions: pedir la anulación (AR-10)", () => {
  it("quien no puede anular pero sí pedirlo ve «Pedir anulación» y no «Anular»", () => {
    render(<RecordActions {...BASE} canRequestVoid />)
    expect(screen.getByRole("button", { name: "Pedir anulación" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Anular" })).toBeNull()
  })
  it("quien puede anular ve «Anular» y no el pedido; sin ninguno de los dos, ninguno", () => {
    const { unmount } = render(<RecordActions {...BASE} canVoid canRequestVoid />)
    expect(screen.getByRole("button", { name: "Anular" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Pedir anulación" })).toBeNull()
    unmount()
    render(<RecordActions {...BASE} />)
    expect(screen.queryByRole("button", { name: "Pedir anulación" })).toBeNull()
  })
  it("un registro anulado ya no se puede pedir anular", () => {
    render(<RecordActions {...BASE} status="anulado" canRequestVoid />)
    expect(screen.queryByRole("button", { name: "Pedir anulación" })).toBeNull()
  })
  it("el pedido va con el motivo y avisa con el mensaje del servidor", async () => {
    requestVoidRecordAction.mockResolvedValue({ ok: true, message: "Pedido de anulación enviado (MP-BIO-0001)." })
    render(<RecordActions {...BASE} canRequestVoid />)
    fireEvent.click(screen.getByRole("button", { name: "Pedir anulación" }))
    fireEvent.change(screen.getByLabelText(/¿Por qué debe anularse\?/), { target: { value: "Es un duplicado del anterior" } })
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith("Pedido de anulación enviado (MP-BIO-0001)."))
    expect(requestVoidRecordAction).toHaveBeenCalledWith({ recordId: "rec-1", reason: "Es un duplicado del anterior" })
  })
  it("si el servidor lo rechaza, el motivo se lee en el diálogo y no se cierra", async () => {
    requestVoidRecordAction.mockResolvedValue({ ok: false, message: "No encontramos ese registro." })
    render(<RecordActions {...BASE} canRequestVoid />)
    fireEvent.click(screen.getByRole("button", { name: "Pedir anulación" }))
    fireEvent.change(screen.getByLabelText(/¿Por qué debe anularse\?/), { target: { value: "Es un duplicado del anterior" } })
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }))
    expect(await screen.findByText("No encontramos ese registro.")).toBeTruthy()
    expect(toastMock.success).not.toHaveBeenCalled()
  })
})

describe("RecordActions: lo propio", () => {
  it("donde iría «Marcar revisado», dice por qué no está: lo revisa otra persona", () => {
    render(<RecordActions {...BASE} canReview={false} ownReviewNote="Lo registraste tú: lo revisa otra persona." />)
    expect(screen.queryByRole("button", { name: /Marcar revisado/ })).toBeNull()
    expect(screen.getByText("Lo registraste tú: lo revisa otra persona.")).toBeTruthy()
  })
  it("no lo dice si ya está revisado o anulado: ahí no falta nada", () => {
    const { unmount } = render(<RecordActions {...BASE} review="revisado" ownReviewNote="Lo registraste tú: lo revisa otra persona." />)
    expect(screen.queryByText(/lo revisa otra persona/)).toBeNull()
    unmount()
    render(<RecordActions {...BASE} status="anulado" ownReviewNote="Lo registraste tú: lo revisa otra persona." />)
    expect(screen.queryByText(/lo revisa otra persona/)).toBeNull()
  })
})

describe("RecordActions: atajo R en «Marcar revisado y siguiente»", () => {
  const inQueue = { ...BASE, canReview: true, queue: { nextHref: "/mantencion/registros/rec-2", listHref: "/mantencion/registros" } }
  /** El foco entra en la barra de acciones (WCAG 2.2 2.1.4c: el atajo vive sólo ahí). */
  function focusBar() {
    screen.getByRole("button", { name: "Marcar revisado y siguiente" }).focus()
  }
  it("el botón declara la tecla en aria-keyshortcuts y en el title", () => {
    render(<RecordActions {...inQueue} />)
    const button = screen.getByRole("button", { name: "Marcar revisado y siguiente" })
    expect(button.getAttribute("aria-keyshortcuts")).toBe("R")
    expect(button.getAttribute("title")).toBe("Marcar revisado y siguiente (tecla R, con el foco aquí)")
  })
  it("fuera de una lista no hay atajo: ni tecla ni declaración", () => {
    render(<RecordActions {...BASE} canReview />)
    const button = screen.getByRole("button", { name: "Marcar revisado" })
    expect(button.getAttribute("aria-keyshortcuts")).toBeNull()
    fireEvent.keyDown(document, { key: "r" })
    expect(markReviewedAction).not.toHaveBeenCalled()
  })
  it("con el foco en la barra, la R no marca nada sin confirmar: pide confirmación (UIUX-105)", async () => {
    markReviewedAction.mockResolvedValue({ ok: true, message: "Registro marcado como revisado." })
    render(<RecordActions {...inQueue} />)
    focusBar()
    fireEvent.keyDown(document.body, { key: "r" })
    // La tecla abre el diálogo y NO ejecuta la acción.
    expect(await screen.findByRole("dialog")).toBeTruthy()
    expect(markReviewedAction).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Marcar y seguir" }))
    await waitFor(() => expect(markReviewedAction).toHaveBeenCalledWith({ recordId: "rec-1" }))
  })
  it("tras «Marcar y seguir», el foco queda en «Marcar revisado y siguiente» del siguiente registro, no en el body", async () => {
    markReviewedAction.mockResolvedValue({ ok: true, message: "Registro marcado como revisado." })
    const { rerender } = render(<RecordActions {...inQueue} />)
    focusBar()
    fireEvent.keyDown(document.body, { key: "r" })
    fireEvent.click(await screen.findByRole("button", { name: "Marcar y seguir" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    // La navegación abre el siguiente registro de la lista: otro segmento `[id]`, así que las acciones se montan de
    // nuevo (la `key` lo simula) y el botón que tenía el foco ya no existe.
    rerender(<RecordActions key="rec-2" {...inQueue} recordId="rec-2" folio="MP-BIO-0002" queue={{ nextHref: "/mantencion/registros/rec-3", listHref: "/mantencion/registros" }} />)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Marcar revisado y siguiente" })))
    // Y la R vuelve a servir sin tabular.
    fireEvent.keyDown(document.body, { key: "r" })
    expect(await screen.findByRole("dialog", { name: "Marcar MP-BIO-0002 como revisado" })).toBeTruthy()
  })
  it("si el servidor rechaza la marca, el diálogo del atajo sigue abierto y dice por qué", async () => {
    markReviewedAction.mockResolvedValue({ ok: false, message: "Otra persona ya lo marcó como revisado." })
    render(<RecordActions {...inQueue} />)
    focusBar()
    fireEvent.keyDown(document.body, { key: "r" })
    fireEvent.click(await screen.findByRole("button", { name: "Marcar y seguir" }))
    const dialog = await screen.findByRole("dialog")
    await waitFor(() => expect(dialog.querySelector('[role="alert"]')?.textContent).toBe("Otra persona ya lo marcó como revisado."))
    // El motivo está en el diálogo: no se repite en un aviso que se va.
    expect(toastMock.error).not.toHaveBeenCalled()
  })
  it("con el foco FUERA de la barra no dispara: teclear una «r» en la página no marca el registro", () => {
    render(<RecordActions {...inQueue} />)
    fireEvent.keyDown(document.body, { key: "r" })
    expect(markReviewedAction).not.toHaveBeenCalled()
    expect(screen.queryByRole("dialog")).toBeNull()
  })
  it("dentro de un campo de texto no dispara: escribir una observación no marca el registro", () => {
    render(<RecordActions {...inQueue} />)
    const field = document.createElement("input")
    document.body.append(field)
    try {
      field.focus()
      fireEvent.keyDown(field, { key: "r" })
      expect(markReviewedAction).not.toHaveBeenCalled()
    } finally {
      field.remove()
    }
  })
  it("con un diálogo abierto no dispara", () => {
    render(<RecordActions {...inQueue} canObserve />)
    fireEvent.click(screen.getByRole("button", { name: "Observar" }))
    // Con el diálogo abierto el foco queda atrapado dentro y la barra no es
    // alcanzable; la tecla se pulsa sobre el propio diálogo.
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "r" })
    expect(markReviewedAction).not.toHaveBeenCalled()
  })
  it("se puede apagar: con la preferencia en «0» la R no hace nada (UIUX-105)", () => {
    localStorage.setItem("mant:atajo-revisar", "0")
    render(<RecordActions {...inQueue} />)
    focusBar()
    fireEvent.keyDown(document.body, { key: "r" })
    expect(markReviewedAction).not.toHaveBeenCalled()
    expect(screen.queryByRole("dialog")).toBeNull()
    localStorage.clear()
  })
  it("las combinaciones con Ctrl, Alt, Meta o Shift no cuentan, ni la tecla repetida", () => {
    const base = { key: "r", ctrlKey: false, altKey: false, metaKey: false, target: document.body }
    const on = { layerOpen: false, focusInside: true, enabled: true }
    expect(isReviewShortcut(base, on)).toBe(true)
    expect(isReviewShortcut({ ...base, key: "R" }, on)).toBe(true)
    expect(isReviewShortcut({ ...base, ctrlKey: true }, on)).toBe(false)
    expect(isReviewShortcut({ ...base, altKey: true }, on)).toBe(false)
    expect(isReviewShortcut({ ...base, metaKey: true }, on)).toBe(false)
    expect(isReviewShortcut({ ...base, shiftKey: true }, on)).toBe(false)
    expect(isReviewShortcut({ ...base, repeat: true }, on)).toBe(false)
    expect(isReviewShortcut({ ...base, key: "s" }, on)).toBe(false)
    expect(isReviewShortcut(base, { ...on, layerOpen: true })).toBe(false)
    // Fuera de la barra de acciones o apagado por quien revisa: no dispara (UIUX-105).
    expect(isReviewShortcut(base, { ...on, focusInside: false })).toBe(false)
    expect(isReviewShortcut(base, { ...on, enabled: false })).toBe(false)
    // Un widget que se escribe sin ser <input> (role de campo) tampoco.
    const combobox = document.createElement("div")
    combobox.setAttribute("role", "combobox")
    document.body.append(combobox)
    try {
      expect(isReviewShortcut({ ...base, target: combobox }, on)).toBe(false)
    } finally {
      combobox.remove()
    }
  })
})
