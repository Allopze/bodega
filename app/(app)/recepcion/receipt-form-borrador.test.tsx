// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { INITIAL_STATE } from "@/lib/form-state"
import type { ComponentPropsWithoutRef } from "react"
import { readLocalFormDraft, writeLocalFormDraft } from "@/lib/pwa/local-form-draft"

/**
 * OFF-5 (M2/M27, D51): el borrador local de la recepción. Guarda lo tecleado en este equipo, lo restaura sin que el
 * reinicio en render lo pise, no guarda archivos ni firmas y no se envía solo. F41: con todo en 0 no hay envío.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  // Como el de Next: sólo relanza sus errores de control (`redirect()`), no un fallo de red.
  unstable_rethrow: (error: unknown) => {
    if (typeof error === "object" && error !== null && String((error as { digest?: string }).digest).startsWith("NEXT_REDIRECT")) throw error
  },
}))
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: ComponentPropsWithoutRef<"a">) => <a href={href} {...props}>{children}</a>,
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("./actions", () => ({ registerReceiptAction: vi.fn(async () => INITIAL_STATE) }))
vi.mock("@/components/ui/submit-button", () => ({
  SubmitButton: ({ label, disabled }: { label: string; disabled?: boolean }) => <button type="submit" disabled={disabled}>{label}</button>,
}))

import { ReceiptForm, type ReceiptOcItem } from "./receipt-form"
import { registerReceiptAction } from "./actions"

const USER = "u-recibe"
const KEY = "recepcion-po-1"

function makeItem(overrides: Partial<ReceiptOcItem> = {}): ReceiptOcItem {
  return {
    id: "oci-1", requestItemId: "ri-1", productName: "Casco Seguridad", productSku: "EPP-001",
    quantity: 10, quantityOfficeReceived: 0, quantityReceived: 0, quantityOfficeDisposed: 0, quantityFaenaDisposed: 0,
    unitOfMeasure: "unidad", notes: null, ...overrides,
  }
}

function form(items: ReceiptOcItem[], props: Partial<React.ComponentProps<typeof ReceiptForm>> = {}) {
  return (
    <ReceiptForm
      purchaseOrderId="po-1" orderCode="OC-001" orderWorksiteName="Faena Norte" officeName="Administración"
      items={items} canOffice canFaena={false} userId={USER} {...props}
    />
  )
}

const qty = (label: string) => (screen.getAllByLabelText(label)[0] as HTMLInputElement).value

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())

describe("borrador local de la recepción", () => {
  it("abrir la pantalla no guarda nada: sólo lo tecleado es un borrador", () => {
    render(form([makeItem()]))
    expect(readLocalFormDraft(KEY, { userId: USER })).toBeNull()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("guarda observaciones, guía y cantidades en el equipo, y avisa que aún no se envió", () => {
    render(form([makeItem()]))
    fireEvent.change(screen.getByPlaceholderText("Ej: GD-000123"), { target: { value: "GD-777" } })
    fireEvent.change(screen.getByPlaceholderText(/Estado del embalaje/), { target: { value: "Caja mojada" } })
    fireEvent.change(screen.getAllByLabelText("Cantidad rechazada de Casco Seguridad")[0]!, { target: { value: "2" } })
    const saved = readLocalFormDraft(KEY, { userId: USER })
    expect(saved?.values).toMatchObject({ stage: "office", guideNo: "GD-777", notes: "Caja mojada", "q:oci-1": 10, "r:oci-1": 2, "d:oci-1": 0 })
    expect(screen.getByRole("status").textContent).toMatch(/Guardado en este teléfono.*Aún no se envió/)
  })

  it("nunca guarda el archivo del certificado ni nada parecido a una firma", () => {
    render(form([makeItem({ isEmergencyService: true })], { canOffice: false, canFaena: true, deliveryMode: "directo_faena" }))
    fireEvent.change(screen.getByPlaceholderText(/Estado del embalaje/), { target: { value: "ok" } })
    const keys = Object.keys(readLocalFormDraft(KEY, { userId: USER })?.values ?? {})
    expect(keys.length).toBeGreaterThan(0)
    expect(keys.filter((key) => /certificate|file|firma|signature/i.test(key))).toEqual([])
  })

  it("restaura lo tecleado tras recargar, también la etapa y las cantidades (el reinicio del render no las pisa)", () => {
    writeLocalFormDraft(KEY, { userId: USER }, {
      stage: "faena", guideNo: "GD-9", notes: "Faltó una caja", "q:oci-1": 3, "r:oci-1": 1, "d:oci-1": 0,
    })
    const { container } = render(form([makeItem({ quantityOfficeReceived: 5 })], { canOffice: true, canFaena: true }))
    expect((container.querySelector('input[name="stage"]') as HTMLInputElement).value).toBe("faena")
    expect((screen.getByPlaceholderText("Ej: GD-000123") as HTMLInputElement).value).toBe("GD-9")
    expect((screen.getByPlaceholderText(/Estado del embalaje/) as HTMLTextAreaElement).value).toBe("Faltó una caja")
    expect(qty("Cantidad a recibir de Casco Seguridad")).toBe("3")
    expect(qty("Cantidad rechazada de Casco Seguridad")).toBe("1")
    expect(screen.getByRole("status").textContent).toMatch(/Guardado en este teléfono/)
  })

  it("topa las cantidades restauradas al saldo de hoy", () => {
    writeLocalFormDraft(KEY, { userId: USER }, { stage: "office", "q:oci-1": 99, "r:oci-1": 0, "d:oci-1": 0 })
    render(form([makeItem({ quantity: 6 })]))
    expect(qty("Cantidad a recibir de Casco Seguridad")).toBe("6")
  })

  it("si la etapa guardada ya no está disponible, recupera sólo los textos", () => {
    writeLocalFormDraft(KEY, { userId: USER }, { stage: "faena", notes: "Nota", "q:oci-1": 4 })
    const { container } = render(form([makeItem({ quantityOfficeReceived: 0 })], { canOffice: true, canFaena: true }))
    expect((screen.getByPlaceholderText(/Estado del embalaje/) as HTMLTextAreaElement).value).toBe("Nota")
    expect((container.querySelector('input[name="stage"]') as HTMLInputElement).value).toBe("office")
    expect(qty("Cantidad a recibir de Casco Seguridad")).toBe("10")
  })

  it("no restaura el borrador de otra persona", () => {
    writeLocalFormDraft(KEY, { userId: "otro" }, { notes: "Ajeno" })
    render(form([makeItem()]))
    expect((screen.getByPlaceholderText(/Estado del embalaje/) as HTMLTextAreaElement).value).toBe("")
  })

  it("una recarga de datos del servidor con las mismas cifras no borra lo tecleado", () => {
    const { rerender } = render(form([makeItem()]))
    fireEvent.change(screen.getAllByLabelText("Cantidad a recibir de Casco Seguridad")[0]!, { target: { value: "4" } })
    rerender(form([makeItem()])) // arreglo nuevo, mismo contenido
    expect(qty("Cantidad a recibir de Casco Seguridad")).toBe("4")
    expect(readLocalFormDraft(KEY, { userId: USER })?.values["q:oci-1"]).toBe(4)
  })

  it("«Descartar borrador» lo borra del equipo y deja el formulario como nuevo", () => {
    writeLocalFormDraft(KEY, { userId: USER }, { stage: "office", notes: "Vieja", "q:oci-1": 2, "r:oci-1": 0, "d:oci-1": 0 })
    render(form([makeItem()]))
    expect(qty("Cantidad a recibir de Casco Seguridad")).toBe("2")
    fireEvent.click(screen.getByRole("button", { name: "Descartar borrador" }))
    expect(readLocalFormDraft(KEY, { userId: USER })).toBeNull()
    expect(qty("Cantidad a recibir de Casco Seguridad")).toBe("10")
    expect((screen.getByPlaceholderText(/Estado del embalaje/) as HTMLTextAreaElement).value).toBe("")
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("sin usuario no guarda nada en el equipo", () => {
    render(form([makeItem()], { userId: null }))
    fireEvent.change(screen.getByPlaceholderText(/Estado del embalaje/), { target: { value: "algo" } })
    expect(localStorage.length).toBe(0)
  })
})

describe("el envío y el borrador", () => {
  async function submit(container: HTMLElement) {
    await act(async () => { fireEvent.submit(container.querySelector("form")!) })
  }

  it("si el guardado responde con el redirect, el borrador se borra: ya no hay nada que recuperar", async () => {
    vi.mocked(registerReceiptAction).mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/recepcion/r-1;307;" }))
    const { container } = render(form([makeItem()]))
    fireEvent.change(screen.getByPlaceholderText(/Estado del embalaje/), { target: { value: "Todo bien" } })
    expect(readLocalFormDraft(KEY, { userId: USER })).not.toBeNull()
    await submit(container).catch(() => {})
    expect(readLocalFormDraft(KEY, { userId: USER })).toBeNull()
  })

  it("si la señal se cae el borrador se conserva, con el id del envío para que el reintento no duplique", async () => {
    vi.mocked(registerReceiptAction).mockRejectedValueOnce(new TypeError("Failed to fetch"))
    const { container } = render(form([makeItem()]))
    fireEvent.change(screen.getByPlaceholderText(/Estado del embalaje/), { target: { value: "Todo bien" } })
    await submit(container)
    const saved = readLocalFormDraft(KEY, { userId: USER })
    expect(saved?.values.notes).toBe("Todo bien")
    expect(saved?.submissionId).toMatch(/^[A-Za-z0-9_-]{10,}$/)
  })
})

describe("nada que registrar (F41)", () => {
  it("con todas las cantidades en 0 el envío queda deshabilitado y dice por qué", () => {
    render(form([makeItem()]))
    const submit = screen.getByText("Registrar llegada a oficina").closest("button")!
    expect(submit).not.toHaveAttribute("disabled")
    expect(screen.queryByText(/Ingresa al menos una cantidad/)).toBeNull()
    fireEvent.change(screen.getAllByLabelText("Cantidad a recibir de Casco Seguridad")[0]!, { target: { value: "0" } })
    expect(submit).toHaveAttribute("disabled")
    expect(screen.getByText(/Ingresa al menos una cantidad/)).toBeTruthy()
    // Un rechazo total (recibido en 0) es una cantidad.
    fireEvent.change(screen.getAllByLabelText("Cantidad rechazada de Casco Seguridad")[0]!, { target: { value: "2" } })
    expect(submit).not.toHaveAttribute("disabled")
  })

  it("en faena vía oficina sin nada llegado a la oficina no dice «Completamente recibido»", () => {
    const { container } = render(form([makeItem({ quantityOfficeReceived: 0 })], { canOffice: false, canFaena: true }))
    expect(container.textContent).not.toMatch(/Completamente recibido/)
    expect(container.textContent).toMatch(/Aún no llega a la oficina/)
  })

  it("una línea realmente completa sí lo dice", () => {
    const { container } = render(form([makeItem({ quantityOfficeReceived: 10, quantityOfficeDisposed: 10, quantityReceived: 10, quantityFaenaDisposed: 10 })], { canFaena: true }))
    expect(container.textContent).toMatch(/Completamente recibido/)
  })
})
