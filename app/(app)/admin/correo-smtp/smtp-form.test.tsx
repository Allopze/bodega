// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { INITIAL_STATE } from "@/lib/form-state"

const mockTestProviderAction = vi.hoisted(() => vi.fn())
const mockSaveBrevoApiKeyAction = vi.hoisted(() => vi.fn())
const mockSaveResendApiKeyAction = vi.hoisted(() => vi.fn())
const mockRestoreBrevoSettingsAction = vi.hoisted(() => vi.fn())
const mockRestoreResendSettingsAction = vi.hoisted(() => vi.fn())
const mockSaveEmailRoutingAction = vi.hoisted(() => vi.fn())
const mockRestoreEmailRoutingAction = vi.hoisted(() => vi.fn())

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("./actions", () => ({
  setEmailsEnabledAction: vi.fn(async () => INITIAL_STATE),
  testProviderAction: mockTestProviderAction,
  saveBrevoApiKeyAction: mockSaveBrevoApiKeyAction,
  saveResendApiKeyAction: mockSaveResendApiKeyAction,
  restoreBrevoSettingsAction: mockRestoreBrevoSettingsAction,
  restoreResendSettingsAction: mockRestoreResendSettingsAction,
  saveEmailRoutingAction: mockSaveEmailRoutingAction,
  restoreEmailRoutingAction: mockRestoreEmailRoutingAction,
}))

vi.mock("@/components/ui/submit-button", () => ({
  // `done` (el «✓ Guardado» de `Button`) se deja a la vista como `data-done` para poder probarlo.
  SubmitButton: ({ label, disabled, done }: { label: string; disabled?: boolean; done?: boolean }) => (
    <button type="submit" disabled={disabled} data-done={done ? "true" : undefined}>{label}</button>
  ),
}))

import { CorreoForms } from "./smtp-form"
import { toast } from "@/lib/toast"
import type { EmailProviderId } from "@/lib/email/providers/types"
import type { SettingSource } from "@/lib/services/encrypted-settings"
import type { EmailDeliveryStatus, LastDeliveryTest } from "@/lib/services/smtp-settings"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

/* ── Fixtures ────────────────────────────────────────────────────────────── */

type ProviderStatus = EmailDeliveryStatus["providers"][EmailProviderId]

const KEY_FROM_ENV: ProviderStatus = { configured: true, source: "environment", hasStoredSettings: false }
const KEY_STORED: ProviderStatus = { configured: true, source: "system_settings", hasStoredSettings: true }
const KEY_MISSING: ProviderStatus = { configured: false, source: "missing", hasStoredSettings: false }

/**
 * Estado seguro que llega del servidor: dice si hay clave y de dónde, nunca la
 * clave. `route` y `configured` se derivan como en `getEmailDeliveryStatus`.
 */
function makeStatus(options: {
  primary?: EmailProviderId
  secondary?: EmailProviderId | "none"
  brevo?: ProviderStatus
  resend?: ProviderStatus
  routingSource?: { primary: SettingSource; secondary: SettingSource }
  hasStoredRouting?: boolean
  canStoreSecrets?: boolean
} = {}): EmailDeliveryStatus {
  const primary = options.primary ?? "brevo"
  const secondary = options.secondary ?? "resend"
  const providers = { brevo: options.brevo ?? KEY_FROM_ENV, resend: options.resend ?? KEY_FROM_ENV }
  const route: EmailProviderId[] = secondary === "none" ? [primary] : [primary, secondary]
  return {
    primary,
    secondary,
    routingSource: options.routingSource ?? { primary: "environment", secondary: "environment" },
    hasStoredRouting: options.hasStoredRouting ?? false,
    providers,
    canStoreSecrets: options.canStoreSecrets ?? true,
    from: "plataforma@portalchome.cl",
    configured: route.some((id) => providers[id].configured),
    route,
  }
}

function lastTestOf(provider: EmailProviderId | null, patch: Partial<LastDeliveryTest> = {}): LastDeliveryTest {
  return {
    attemptedAt: "2026-08-03T12:00:00.000Z",
    recipient: "admin@x.cl",
    ok: true,
    error: null,
    provider,
    ...patch,
  }
}

function renderForms(options: {
  status?: EmailDeliveryStatus
  emailsEnabled?: boolean
  lastTest?: LastDeliveryTest | null
  providerTests?: Partial<Record<EmailProviderId, LastDeliveryTest | null>>
} = {}) {
  const props = {
    status: options.status ?? makeStatus(),
    initialEmailsEnabled: options.emailsEnabled ?? true,
    lastTest: options.lastTest ?? null,
    providerTests: { brevo: null, resend: null, ...options.providerTests },
  }
  const view = render(<CorreoForms {...props} />)
  return { ...view, props }
}

const card = (name: string) => screen.getByRole("region", { name })
const hiddenValue = (container: HTMLElement, name: string) =>
  (container.querySelector(`input[type="hidden"][name="${name}"]`) as HTMLInputElement | null)?.value

/* ── Estado general y ruta ───────────────────────────────────────────────── */

describe("CorreoForms: estado general y ruta", () => {
  it("muestra la ruta Brevo → Resend con respaldo automático", () => {
    renderForms()
    expect(screen.getByText("Ruta: Brevo → Resend (respaldo automático)")).toBeInTheDocument()
  })

  it("sin respaldo, la ruta es sólo el principal", () => {
    renderForms({ status: makeStatus({ secondary: "none" }) })
    expect(screen.getByText("Ruta: sólo Brevo")).toBeInTheDocument()
  })

  it("marca el proveedor de la ruta que no tiene clave porque el envío lo salta", () => {
    renderForms({ status: makeStatus({ resend: KEY_MISSING }) })
    expect(screen.getByText("Ruta: Brevo → Resend (sin clave, se salta) (respaldo automático)")).toBeInTheDocument()
    // Con el principal sin clave y el respaldo con ella, el correo sale: no está suspendido.
    cleanup()
    renderForms({ status: makeStatus({ brevo: KEY_MISSING }) })
    expect(screen.getByText("Ruta: Brevo (sin clave, se salta) → Resend (respaldo automático)")).toBeInTheDocument()
    expect(screen.queryByText(/^Suspendido/)).not.toBeInTheDocument()
  })

  it("queda suspendido si ningún proveedor de la ruta tiene clave", () => {
    renderForms({ status: makeStatus({ brevo: KEY_MISSING, resend: KEY_MISSING }) })
    expect(screen.getByText("Suspendido: ningún proveedor configurado")).toBeInTheDocument()
    expect(screen.getByText(/hasta guardar una clave de API de Brevo o Resend/)).toBeInTheDocument()
  })

  it("la clave de un proveedor fuera de la ruta no cuenta", () => {
    renderForms({ status: makeStatus({ primary: "brevo", secondary: "none", brevo: KEY_MISSING, resend: KEY_FROM_ENV }) })
    expect(screen.getByText("Suspendido: ningún proveedor configurado")).toBeInTheDocument()
    expect(screen.getByText(/hasta guardar una clave de API de Brevo\./)).toBeInTheDocument()
  })

  it("queda suspendido con el interruptor global apagado aunque haya proveedores", () => {
    renderForms({ emailsEnabled: false })
    expect(screen.getByText("Suspendido: envíos globales desactivados")).toBeInTheDocument()
  })

  it("con clave y sin pruebas, la prueba de envío está pendiente", () => {
    renderForms()
    expect(screen.getByText("Configurado: prueba de envío pendiente")).toBeInTheDocument()
  })

  // El estado "pendiente" no podía cambiar nunca: la prueba se registraba en la
  // auditoría y la pantalla no la leía. Verde sólo con entrega aceptada.
  it("confirma la entrega y dice qué proveedor aceptó la última prueba", () => {
    const lastTest = lastTestOf("brevo")
    renderForms({ lastTest, providerTests: { brevo: lastTest } })
    expect(screen.getByText("Entrega confirmada")).toBeInTheDocument()
    expect(screen.getByText(/Brevo aceptó el último correo de prueba a admin@x\.cl/)).toBeInTheDocument()
    // La fecha de la prueba vive en la tarjeta del proveedor: el aviso general no la repite.
    expect(screen.queryByText(/Última prueba \(Brevo\):/)).not.toBeInTheDocument()
    expect(screen.queryByText("Configurado: prueba de envío pendiente")).not.toBeInTheDocument()
  })

  it("nombra la causa cuando falló la última prueba", () => {
    const lastTest = lastTestOf("resend", { ok: false, error: "Dominio no verificado" })
    // Resend es quien envía: Brevo, el principal, no tiene clave y se salta.
    renderForms({ status: makeStatus({ brevo: KEY_MISSING }), lastTest, providerTests: { resend: lastTest } })
    expect(screen.getByText("La última prueba de envío falló")).toBeInTheDocument()
    // Aparece en el semáforo y en la tarjeta del proveedor que falló.
    expect(screen.getAllByText("Dominio no verificado").length).toBeGreaterThanOrEqual(2)
    expect(within(card("Resend")).getByText("Dominio no verificado")).toBeInTheDocument()
    expect(within(card("Brevo")).queryByText("Dominio no verificado")).not.toBeInTheDocument()
  })

  // La prueba correcta del respaldo no puede pintar verde mientras el principal,
  // que es el que envía, falla: cada correo real gastaría un intento fallido.
  it("se basa en la prueba del proveedor que envía, no en la última de cualquiera", () => {
    const brevoFailed = lastTestOf("brevo", { ok: false, error: "Key not found", attemptedAt: "2026-08-03T11:00:00.000Z" })
    const resendOk = lastTestOf("resend")
    renderForms({ lastTest: resendOk, providerTests: { brevo: brevoFailed, resend: resendOk } })
    expect(screen.getByText("La última prueba de envío falló")).toBeInTheDocument()
    expect(screen.queryByText("Entrega confirmada")).not.toBeInTheDocument()
  })

  it("si el proveedor que envía no tiene pruebas, la prueba queda pendiente", () => {
    const resendOk = lastTestOf("resend")
    renderForms({ lastTest: resendOk, providerTests: { brevo: null, resend: resendOk } })
    expect(screen.getByText("Configurado: prueba de envío pendiente")).toBeInTheDocument()
  })
})

/* ── Ruta de envío ───────────────────────────────────────────────────────── */

describe("CorreoForms: ruta de envío", () => {
  it("los selectores parten del valor vigente y se envían por name", () => {
    const { container } = renderForms()
    expect(screen.getByRole("combobox", { name: "Proveedor principal" })).toHaveTextContent("Brevo")
    expect(screen.getByRole("combobox", { name: "Respaldo automático" })).toHaveTextContent("Resend")
    expect(hiddenValue(container, "primary")).toBe("brevo")
    expect(hiddenValue(container, "secondary")).toBe("resend")
  })

  it("sin respaldo el selector dice «Ninguno» y viaja como none", () => {
    const { container } = renderForms({ status: makeStatus({ secondary: "none" }) })
    expect(screen.getByRole("combobox", { name: "Respaldo automático" })).toHaveTextContent("Ninguno (sin respaldo)")
    expect(hiddenValue(container, "secondary")).toBe("none")
    expect(screen.getByText(/Sin respaldo, si el principal falla el correo no sale/)).toBeInTheDocument()
  })

  it("explica el origen de cada valor, con «Valor por defecto» cuando no hay nada", () => {
    renderForms({ status: makeStatus({ routingSource: { primary: "system_settings", secondary: "missing" } }) })
    const routing = card("Ruta de envío")
    expect(within(routing).getByText("Guardado en la plataforma")).toBeInTheDocument()
    expect(within(routing).getByText("Valor por defecto")).toBeInTheDocument()
  })

  it("avisa que el respaldo queda apagado si principal y respaldo coinciden", () => {
    const { container } = renderForms()
    const routing = card("Ruta de envío")
    expect(within(routing).queryByText(/el respaldo queda apagado/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("combobox", { name: "Respaldo automático" }))
    fireEvent.click(screen.getByRole("option", { name: "Brevo" }))
    expect(within(routing).getByText(/El principal y el respaldo son el mismo proveedor: al guardar, el respaldo queda apagado/)).toBeInTheDocument()
    expect(hiddenValue(container, "secondary")).toBe("brevo")

    fireEvent.click(screen.getByRole("combobox", { name: "Respaldo automático" }))
    fireEvent.click(screen.getByRole("option", { name: "Resend" }))
    expect(within(routing).queryByText(/el respaldo queda apagado/)).not.toBeInTheDocument()
  })

  it("guarda la ruta elegida y lo confirma con el check del botón, sin aviso aparte", async () => {
    mockSaveEmailRoutingAction.mockResolvedValueOnce({ ok: true, message: "Ruta de envío guardada: Resend → Brevo" })
    renderForms()

    fireEvent.click(screen.getByRole("combobox", { name: "Proveedor principal" }))
    fireEvent.click(screen.getByRole("option", { name: "Resend" }))
    fireEvent.click(screen.getByRole("combobox", { name: "Respaldo automático" }))
    fireEvent.click(screen.getByRole("option", { name: "Brevo" }))
    fireEvent.click(within(card("Ruta de envío")).getByRole("button", { name: "Guardar cambios" }))

    await waitFor(() => expect(mockSaveEmailRoutingAction).toHaveBeenCalledOnce())
    const formData = mockSaveEmailRoutingAction.mock.calls[0]![1] as FormData
    expect(formData.get("primary")).toBe("resend")
    expect(formData.get("secondary")).toBe("brevo")
    // La persona se queda en la página: el éxito lo dice el check de «Guardar ruta», no un toast.
    await waitFor(() => expect(within(card("Ruta de envío")).getByRole("button", { name: "Guardar cambios" })).toHaveAttribute("data-done", "true"))
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("pinta el error del campo en el campo, sin un aviso aparte", async () => {
    mockSaveEmailRoutingAction.mockResolvedValueOnce({
      ok: false,
      message: "El proveedor principal no es válido.",
      fieldErrors: { primary: ["Elige Brevo o Resend como proveedor principal."] },
    })
    renderForms()

    fireEvent.click(within(card("Ruta de envío")).getByRole("button", { name: "Guardar cambios" }))

    expect(await screen.findByText("Elige Brevo o Resend como proveedor principal.")).toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("«Restaurar» el orden sólo aparece si hay uno guardado y pide confirmación", async () => {
    const view = renderForms()
    expect(within(card("Ruta de envío")).queryByRole("button", { name: "Restaurar la configuración del servidor" })).not.toBeInTheDocument()
    view.unmount()

    mockRestoreEmailRoutingAction.mockResolvedValueOnce({ ok: true, message: "Se restauró el orden del servidor" })
    renderForms({ status: makeStatus({ hasStoredRouting: true }) })
    fireEvent.click(within(card("Ruta de envío")).getByRole("button", { name: "Restaurar la configuración del servidor" }))

    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("¿Restaurar el orden del servidor?")).toBeInTheDocument()
    expect(mockRestoreEmailRoutingAction).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole("button", { name: "Restaurar" }))
    await waitFor(() => expect(mockRestoreEmailRoutingAction).toHaveBeenCalledOnce())
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Se restauró el orden del servidor"))
  })

  it("la ruta se guarda aunque el servidor no tenga llavero: no hay secretos", () => {
    renderForms({ status: makeStatus({ canStoreSecrets: false }) })
    expect(within(card("Ruta de envío")).getByRole("button", { name: "Guardar cambios" })).toBeEnabled()
    expect(screen.getByRole("combobox", { name: "Proveedor principal" })).toBeEnabled()
  })
})

/* ── Una tarjeta por proveedor ───────────────────────────────────────────── */

describe("CorreoForms: tarjetas de proveedor", () => {
  const titles = () =>
    screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent)
      .filter((text) => text === "Brevo" || text === "Resend")

  it("ordena las tarjetas según la ruta, con el principal primero", () => {
    renderForms()
    expect(titles()).toEqual(["Brevo", "Resend"])
    expect(within(card("Brevo")).getByText("Principal")).toBeInTheDocument()
    expect(within(card("Resend")).getByText("Respaldo")).toBeInTheDocument()

    cleanup()
    renderForms({ status: makeStatus({ primary: "resend", secondary: "brevo" }) })
    expect(titles()).toEqual(["Resend", "Brevo"])
    expect(within(card("Resend")).getByText("Principal")).toBeInTheDocument()
    expect(within(card("Brevo")).getByText("Respaldo")).toBeInTheDocument()
  })

  it("deja al final y marca al proveedor que no está en la ruta", () => {
    renderForms({ status: makeStatus({ primary: "resend", secondary: "none" }) })
    expect(titles()).toEqual(["Resend", "Brevo"])
    expect(within(card("Brevo")).getByText("Fuera de la ruta")).toBeInTheDocument()
    expect(within(card("Resend")).queryByText("Fuera de la ruta")).not.toBeInTheDocument()
  })

  it("muestra estado, origen de la clave y remitente por proveedor", () => {
    renderForms({ status: makeStatus({ brevo: KEY_STORED, resend: KEY_MISSING }) })
    const brevo = card("Brevo")
    expect(within(brevo).getByText("Configurado; requiere prueba")).toBeInTheDocument()
    // El origen de la clave lo dice la ayuda del campo, una sola vez (no una fila aparte).
    expect(within(brevo).queryByText("Origen de la clave")).not.toBeInTheDocument()
    expect(within(brevo).getByText(/Guardado en la plataforma/)).toBeInTheDocument()
    expect(within(brevo).getByText("plataforma@portalchome.cl")).toBeInTheDocument()

    const resend = card("Resend")
    expect(within(resend).getByText("No configurado")).toBeInTheDocument()
    expect(within(resend).getByText("Sin configurar.")).toBeInTheDocument()
    expect(within(resend).getByText(/Guarda una clave de API de Resend/)).toBeInTheDocument()
    expect(within(brevo).queryByText(/Guarda una clave de API/)).not.toBeInTheDocument()
  })

  it("no pide la clave de un proveedor fuera de la ruta que no tiene clave", () => {
    renderForms({ status: makeStatus({ secondary: "none", resend: KEY_MISSING }) })
    expect(within(card("Resend")).getByText("No configurado")).toBeInTheDocument()
    expect(within(card("Resend")).queryByText(/Guarda una clave de API/)).not.toBeInTheDocument()
  })

  it("cada tarjeta muestra su última prueba", () => {
    renderForms({
      providerTests: {
        brevo: lastTestOf("brevo"),
        resend: lastTestOf("resend", { ok: false, error: "Límite diario superado" }),
      },
    })
    const brevo = card("Brevo")
    // El veredicto se dice una sola vez, en «Estado»; la fila «Última prueba» trae sólo el dato.
    expect(within(brevo).queryByText("Aceptada por el proveedor")).not.toBeInTheDocument()
    expect(within(brevo).getByText("Configurado; última prueba correcta")).toBeInTheDocument()

    const resend = card("Resend")
    expect(within(resend).queryByText("Falló")).not.toBeInTheDocument()
    expect(within(resend).getByText("Límite diario superado")).toBeInTheDocument()
    expect(within(resend).getByText("Configurado; la última prueba falló")).toBeInTheDocument()
  })

  it("sin pruebas dice que no las hay", () => {
    renderForms()
    expect(within(card("Brevo")).getByText("Sin pruebas todavía")).toBeInTheDocument()
  })
})

/* ── Prueba de envío por proveedor ───────────────────────────────────────── */

describe("CorreoForms: prueba de envío", () => {
  it("el botón sólo aparece en los proveedores configurados", () => {
    renderForms({ status: makeStatus({ resend: KEY_MISSING }) })
    expect(screen.getByRole("button", { name: "Enviar prueba por Brevo" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Enviar prueba por Resend" })).not.toBeInTheDocument()
    expect(screen.getByText(/La prueba usa sólo Brevo, sin respaldo/)).toBeInTheDocument()
  })

  it("llama a la acción con el proveedor de la tarjeta y avisa el éxito", async () => {
    mockTestProviderAction.mockResolvedValueOnce({ ok: true, message: "Correo de prueba enviado por Resend a admin@x.cl" })
    renderForms()

    fireEvent.click(within(card("Resend")).getByRole("button", { name: "Enviar prueba por Resend" }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Correo de prueba enviado por Resend a admin@x.cl"))
    expect(mockTestProviderAction).toHaveBeenCalledOnce()
    expect(mockTestProviderAction).toHaveBeenCalledWith("resend")
  })

  it("la tarjeta de Brevo prueba a Brevo", async () => {
    mockTestProviderAction.mockResolvedValueOnce({ ok: true, message: "Enviado" })
    renderForms()

    fireEvent.click(within(card("Brevo")).getByRole("button", { name: "Enviar prueba por Brevo" }))

    await waitFor(() => expect(mockTestProviderAction).toHaveBeenCalledWith("brevo"))
    expect(mockTestProviderAction).toHaveBeenCalledOnce()
  })

  it("avisa el motivo cuando el proveedor rechaza la prueba", async () => {
    mockTestProviderAction.mockResolvedValueOnce({ ok: false, message: "Clave de Brevo inválida" })
    renderForms()

    fireEvent.click(screen.getByRole("button", { name: "Enviar prueba por Brevo" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Clave de Brevo inválida"))
  })
})

/* ── Clave de API por proveedor ──────────────────────────────────────────── */

describe("CorreoForms: clave de API", () => {
  it("cada proveedor tiene su campo, de sólo escritura: parte vacío, enmascarado y sin valor en el HTML", () => {
    renderForms({ status: makeStatus({ brevo: KEY_STORED, resend: KEY_STORED }) })
    for (const label of ["Clave API de Brevo", "Clave API de Resend"]) {
      const input = screen.getByLabelText(label)
      expect(input).toHaveValue("")
      expect(input).toHaveAttribute("type", "password")
      expect(input).not.toHaveAttribute("value")
    }
  })

  it("el placeholder orienta el formato de cada clave cuando aún no hay ninguna", () => {
    renderForms({ status: makeStatus({ brevo: KEY_MISSING, resend: KEY_MISSING }) })
    expect(screen.getByLabelText("Clave API de Brevo")).toHaveAttribute("placeholder", "xkeysib-...")
    expect(screen.getByLabelText("Clave API de Resend")).toHaveAttribute("placeholder", "re_...")
  })

  it("nunca pinta una clave ni un prefijo de clave", () => {
    const { container } = renderForms({ status: makeStatus({ brevo: KEY_STORED, resend: KEY_STORED }) })
    expect(container.innerHTML).not.toMatch(/xkeysib-[A-Za-z0-9]{4,}/)
    expect(container.innerHTML).not.toMatch(/\bre_[A-Za-z0-9]{4,}/)
    expect(container.innerHTML).not.toContain("re_liv")
  })

  it("explica de dónde viene cada clave", () => {
    renderForms({ status: makeStatus({ brevo: KEY_FROM_ENV, resend: KEY_STORED }) })
    expect(within(card("Brevo")).getAllByText(/Definido en el servidor/).length).toBeGreaterThan(0)
    expect(within(card("Resend")).getByText(/Guardado en la plataforma/)).toBeInTheDocument()
  })

  it("ofrece borrar sólo lo que se guardó desde la pantalla", () => {
    renderForms({ status: makeStatus({ brevo: KEY_STORED, resend: KEY_FROM_ENV }) })
    expect(screen.getByLabelText("Borrar el valor guardado (Clave API de Brevo)")).toBeInTheDocument()
    expect(screen.queryByLabelText("Borrar el valor guardado (Clave API de Resend)")).not.toBeInTheDocument()
  })

  it("envía la clave escrita sólo a la acción de su proveedor y lo confirma con el check del botón", async () => {
    mockSaveBrevoApiKeyAction.mockResolvedValueOnce({ ok: true, message: "Clave de Brevo guardada" })
    renderForms()

    fireEvent.change(screen.getByLabelText("Clave API de Brevo"), { target: { value: "xkeysib-nueva" } })
    fireEvent.click(within(card("Brevo")).getByRole("button", { name: "Guardar cambios" }))

    await waitFor(() => expect(mockSaveBrevoApiKeyAction).toHaveBeenCalledOnce())
    const formData = mockSaveBrevoApiKeyAction.mock.calls[0]![1] as FormData
    expect(formData.get("apiKey")).toBe("xkeysib-nueva")
    expect(mockSaveResendApiKeyAction).not.toHaveBeenCalled()
    await waitFor(() => expect(within(card("Brevo")).getByRole("button", { name: "Guardar cambios" })).toHaveAttribute("data-done", "true"))
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("la clave de Resend va a la acción de Resend", async () => {
    mockSaveResendApiKeyAction.mockResolvedValueOnce({ ok: true, message: "Clave de Resend guardada" })
    renderForms()

    fireEvent.change(screen.getByLabelText("Clave API de Resend"), { target: { value: "re_nueva_clave" } })
    fireEvent.click(within(card("Resend")).getByRole("button", { name: "Guardar cambios" }))

    await waitFor(() => expect(mockSaveResendApiKeyAction).toHaveBeenCalledOnce())
    expect((mockSaveResendApiKeyAction.mock.calls[0]![1] as FormData).get("apiKey")).toBe("re_nueva_clave")
    expect(mockSaveBrevoApiKeyAction).not.toHaveBeenCalled()
  })

  it("muestra el error del servidor cuando el guardado falla", async () => {
    mockSaveBrevoApiKeyAction.mockResolvedValueOnce({ ok: false, message: "No hay llavero de cifrado activo" })
    renderForms()

    fireEvent.change(screen.getByLabelText("Clave API de Brevo"), { target: { value: "xkeysib-nueva" } })
    fireEvent.click(within(card("Brevo")).getByRole("button", { name: "Guardar cambios" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No hay llavero de cifrado activo"))
  })

  it("sin llavero deshabilita el guardado de claves y explica por qué, sin quitar la prueba de envío", () => {
    renderForms({ status: makeStatus({ canStoreSecrets: false }) })
    expect(screen.getAllByText("No hay llavero de cifrado en el servidor")).toHaveLength(1)
    for (const name of ["Brevo", "Resend"]) {
      expect(within(card(name)).getByRole("button", { name: "Guardar cambios" })).toBeDisabled()
      expect(within(card(name)).getByLabelText(`Clave API de ${name}`)).toBeDisabled()
      expect(within(card(name)).getByRole("button", { name: `Enviar prueba por ${name}` })).toBeEnabled()
    }
  })

  it("con llavero el guardado está habilitado y no hay aviso", () => {
    renderForms()
    for (const name of ["Brevo", "Resend"]) {
      expect(within(card(name)).getByRole("button", { name: "Guardar cambios" })).toBeEnabled()
    }
    expect(screen.queryByText("No hay llavero de cifrado en el servidor")).not.toBeInTheDocument()
    expect(screen.queryByText(/No se puede guardar mientras falte el llavero/)).not.toBeInTheDocument()
  })

  it("sin llavero el aviso es uno solo y el guardado dice por qué está deshabilitado", () => {
    renderForms({ status: makeStatus({ canStoreSecrets: false }) })
    expect(screen.getAllByText("No hay llavero de cifrado en el servidor")).toHaveLength(1)
    expect(screen.getAllByText(/No se puede guardar mientras falte el llavero/)).toHaveLength(2)
  })

  it("«Restaurar» aparece sólo en el proveedor que tiene algo guardado", () => {
    renderForms({ status: makeStatus({ brevo: KEY_FROM_ENV, resend: KEY_STORED }) })
    expect(within(card("Brevo")).queryByRole("button", { name: "Restaurar la configuración del servidor" })).not.toBeInTheDocument()
    expect(within(card("Resend")).getByRole("button", { name: "Restaurar la configuración del servidor" })).toBeInTheDocument()
  })

  it("restaurar pide confirmación y no llama a la acción hasta confirmar", async () => {
    mockRestoreBrevoSettingsAction.mockResolvedValueOnce({ ok: true, message: "Se restauró la configuración del servidor" })
    renderForms({ status: makeStatus({ brevo: KEY_STORED }) })

    fireEvent.click(within(card("Brevo")).getByRole("button", { name: "Restaurar la configuración del servidor" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("¿Restaurar la configuración del servidor?")).toBeInTheDocument()
    expect(within(dialog).getByText(/clave de Brevo guardada en la plataforma/)).toBeInTheDocument()
    expect(mockRestoreBrevoSettingsAction).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole("button", { name: "Restaurar" }))
    await waitFor(() => expect(mockRestoreBrevoSettingsAction).toHaveBeenCalledOnce())
    expect(mockRestoreResendSettingsAction).not.toHaveBeenCalled()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Se restauró la configuración del servidor"))
  })

  it("si restaurar falla, el motivo queda dentro del diálogo, que sigue abierto", async () => {
    mockRestoreResendSettingsAction.mockResolvedValueOnce({ ok: false, message: "No fue posible restaurar" })
    renderForms({ status: makeStatus({ resend: KEY_STORED }) })

    fireEvent.click(within(card("Resend")).getByRole("button", { name: "Restaurar la configuración del servidor" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "Restaurar" }))

    await waitFor(() => expect(within(dialog).getByText("No fue posible restaurar")).toBeInTheDocument())
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(toast.success).not.toHaveBeenCalled()
  })
})
