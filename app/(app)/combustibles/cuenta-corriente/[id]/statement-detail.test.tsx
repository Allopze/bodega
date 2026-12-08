// @vitest-environment jsdom
/**
 * Detalle de un estado de cuenta (Pagos › Estados de cuenta): el estado dicho en
 * palabras, fechas legibles y ningún valor crudo de enum. `statement-detail.tsx`
 * se queda en esta carpeta (su conteo de colores literales estaba congelado), por
 * eso su prueba también.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockAddPayment = vi.hoisted(() => vi.fn())
const mockToast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("../../actions", () => ({ addPaymentAction: mockAddPayment }))
vi.mock("@/lib/toast", () => ({ toast: mockToast }))

import { AddPaymentDialog, StatementDetail } from "./statement-detail"

const statement = {
  id: "st-1",
  month: "2026-09",
  totalLiters: 9410,
  totalBaseAmount: 9_780_000,
  totalIec: 2_180_000,
  totalIva: 2_270_000,
  totalAmount: 14_230_000,
  paidAmount: 5_830_000,
  dueDate: "2026-11-05",
  status: "partial",
  supplier: { name: "Otro proveedor" },
  payments: [{ id: "p-1", paymentDate: "2026-10-15", amount: 5_830_000, paymentMethod: "Transferencia", reference: "TRF-88120" }],
  loads: [
    { id: "load-1", loadDate: "2026-09-12", product: "PETROLEO DIESEL", receiptNumber: "F-55120", liters: 240, totalAmount: 428_760, vehicle: { plate: "AA-BB-11", code: "CA-09" }, worksite: { name: "Santa Fe" } },
  ],
}

describe("StatementDetail", () => {
  it("dice el estado en palabras: cuánto se pagó, cuánto falta y cuándo vence", () => {
    render(<StatementDetail statement={statement} today="2026-10-30" />)

    expect(screen.getByText("Pago parcial")).toBeInTheDocument()
    expect(screen.getByText(/se pagó el 41%/i)).toBeInTheDocument()
    expect(screen.getByText(/vence el 05-11-2026 \(en 6 días\)/i)).toBeInTheDocument()
    expect(screen.queryByText("partial")).toBeNull()
  })
  it("un estado de cuenta vencido se dice vencido aunque la fila siga «abierta»", () => {
    render(<StatementDetail statement={{ ...statement, status: "open", paidAmount: 0, payments: [], dueDate: "2026-10-10" }} today="2026-10-30" />)

    expect(screen.getByText("Vencido")).toBeInTheDocument()
    expect(screen.getByText(/venció el 10-10-2026 \(hace 20 días\)/i)).toBeInTheDocument()
    expect(screen.getByText(/todavía no se registra ningún pago/i)).toBeInTheDocument()
  })
  it("muestra el desglose con IEC e IVA explicados, y las fechas legibles", () => {
    render(<StatementDetail statement={statement} today="2026-10-30" />)

    expect(screen.getByText("IEC")).toHaveAttribute("title", expect.stringMatching(/impuesto específico/i))
    expect(screen.getByText("IVA")).toHaveAttribute("title", expect.stringMatching(/19 %/))
    expect(screen.getByText("$2.180.000")).toBeInTheDocument()
    expect(screen.getByText("15-10-2026")).toBeInTheDocument()
    expect(screen.getByText("05-11-2026")).toBeInTheDocument()
    expect(screen.queryByText("2026-10-15")).toBeNull()
  })
  it("cada carga del estado de cuenta lleva a su ficha desde su fecha", () => {
    render(<StatementDetail statement={statement} today="2026-10-30" />)

    const row = screen.getByRole("link", { name: "12-09-2026" })
    expect(row).toHaveAttribute("href", "/combustibles/cargas/factura/load-1")
  })
  it("la tabla de cargas va sin marco propio dentro de su tarjeta (no una tarjeta dentro de otra)", () => {
    render(<StatementDetail statement={statement} today="2026-10-30" />)

    const region = screen.getByRole("region", { name: "Cargas del estado de cuenta" })
    expect(region.className).not.toMatch(/\bborder\b/)
    expect(region.className).not.toMatch(/rounded-/)
  })
  it("sin cargas dice qué significa y lleva a las facturas, en vez de una cabecera sola", () => {
    render(<StatementDetail statement={{ ...statement, loads: [] }} today="2026-10-30" />)

    expect(screen.getByText("Este estado de cuenta no tiene cargas")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Ver facturas" })).toHaveAttribute("href", "/combustibles/pagos")
    expect(screen.queryByRole("columnheader", { name: "N.º factura" })).toBeNull()
  })
  it("anular un pago sólo se ofrece a quien puede gestionar el estado de cuenta", () => {
    const { unmount } = render(<StatementDetail statement={statement} today="2026-10-30" />)
    expect(screen.queryByRole("button", { name: /anular/i })).toBeNull()
    unmount()

    render(<StatementDetail statement={statement} today="2026-10-30" canManage />)
    expect(screen.getByRole("button", { name: /anular el pago de \$5\.830\.000/i })).toBeInTheDocument()
  })
})

describe("AddPaymentDialog", () => {
  beforeEach(() => vi.clearAllMocks())
  /** Llena el formulario y pasa al paso de confirmación. */
  function completeForm(dialog: HTMLElement, amount: string, method = "Transferencia") {
    fireEvent.change(within(dialog).getByLabelText(/monto/i), { target: { value: amount } })
    fireEvent.click(within(dialog).getByRole("combobox", { name: /medio de pago/i }))
    fireEvent.click(screen.getByRole("option", { name: method }))
  }
  it("dice la consecuencia antes de enviar y registra el pago en el segundo paso", async () => {
    mockAddPayment.mockResolvedValue({ ok: true, message: "Pago registrado" })
    render(<AddPaymentDialog statementId="st-1" pendingAmount={8_400_000} />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }))
    const dialog = await screen.findByRole("dialog", { name: "Registrar pago" })
    expect(dialog).toHaveTextContent("Por pagar: $8.400.000")
    const amount = within(dialog).getByLabelText(/monto/i)
    expect(amount).toHaveAttribute("max", "8400000")
    // Pesos chilenos: el campo no acepta centavos.
    expect(amount).toHaveAttribute("step", "1")

    completeForm(dialog, "1000000")
    fireEvent.click(within(dialog).getByRole("button", { name: "Ver el efecto del pago" }))

    // La consecuencia, antes de enviar: cuánto queda por pagar.
    expect(await within(dialog).findByRole("status")).toHaveTextContent("quedarán $7.400.000 por pagar")
    expect(mockAddPayment).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar pago" }))

    await waitFor(() => expect(mockAddPayment).toHaveBeenCalledTimes(1))
    const form = mockAddPayment.mock.calls[0]![1] as FormData
    expect(form.get("statementId")).toBe("st-1")
    expect(form.get("amount")).toBe("1000000")
    expect(form.get("paymentMethod")).toBe("transferencia")
    await waitFor(() => expect(mockToast.success).toHaveBeenCalledWith("Pago registrado"))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })
  /*
   * El diálogo sigue montado tras revalidar. Si al registrar se cerraba sin
   * vaciarse, reabría en «Confirmar pago» con el monto anterior en los campos
   * ocultos, y un clic registraba el mismo pago dos veces.
   */
  it("después de registrar un pago, reabrir empieza vacío y en el primer paso", async () => {
    mockAddPayment.mockResolvedValue({ ok: true, message: "Pago registrado" })
    render(<AddPaymentDialog statementId="st-1" pendingAmount={8_400_000} />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }))
    let dialog = await screen.findByRole("dialog", { name: "Registrar pago" })
    completeForm(dialog, "400000")
    fireEvent.click(within(dialog).getByRole("button", { name: "Ver el efecto del pago" }))
    fireEvent.click(await within(dialog).findByRole("button", { name: "Confirmar pago" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }))
    dialog = await screen.findByRole("dialog", { name: "Registrar pago" })
    expect(within(dialog).queryByRole("button", { name: "Confirmar pago" })).toBeNull()
    expect(within(dialog).getByLabelText(/monto/i)).toHaveValue(null)
    expect(dialog.querySelector<HTMLInputElement>('input[type="hidden"][name="amount"]')?.value).toBe("")
    expect(dialog.querySelector<HTMLInputElement>('input[type="hidden"][name="paymentMethod"]')?.value).toBe("")
    expect(mockAddPayment).toHaveBeenCalledTimes(1)
  })
  it("un pago que salda el estado dice que quedará Pagado", async () => {
    render(<AddPaymentDialog statementId="st-1" pendingAmount={8_400_000} />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }))
    const dialog = await screen.findByRole("dialog", { name: "Registrar pago" })
    completeForm(dialog, "8400000", "Cheque")
    fireEvent.click(within(dialog).getByRole("button", { name: "Ver el efecto del pago" }))

    expect(await within(dialog).findByRole("status")).toHaveTextContent("quedará Pagado")
  })
  /*
   * Si React reutiliza el <button> de «Ver el efecto del pago» como «Confirmar
   * pago», le cambia `type` a "submit" durante el mismo clic y el navegador envía
   * el formulario: el pago se registraba sin la confirmación. jsdom no ejecuta esa
   * acción por defecto, así que se comprueba la causa: tienen que ser dos nodos.
   */
  it("«Confirmar pago» es un botón nuevo, no el de «Ver el efecto del pago» reutilizado", async () => {
    render(<AddPaymentDialog statementId="st-1" pendingAmount={8_400_000} />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }))
    const dialog = await screen.findByRole("dialog", { name: "Registrar pago" })
    completeForm(dialog, "1000000")
    const review = within(dialog).getByRole("button", { name: "Ver el efecto del pago" })
    fireEvent.click(review)

    const confirm = await within(dialog).findByRole("button", { name: "Confirmar pago" })
    expect(confirm).not.toBe(review)
    expect(review.isConnected).toBe(false)
    expect(mockAddPayment).not.toHaveBeenCalled()
  })
  /* Un total calculado puede traer centavos: el saldo exacto tiene que poder pagarse. */
  it("un saldo con centavos se puede pagar completo y queda Pagado", async () => {
    render(<AddPaymentDialog statementId="st-1" pendingAmount={1_234_567.45} />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }))
    const dialog = await screen.findByRole("dialog", { name: "Registrar pago" })
    const amount = within(dialog).getByLabelText(/monto/i)
    expect(amount).toHaveAttribute("step", "0.01")
    expect(amount).toHaveAttribute("max", "1234567.45")

    completeForm(dialog, "1234567.45")
    expect(within(dialog).queryByText(/no puede superar/i)).toBeNull()
    fireEvent.click(within(dialog).getByRole("button", { name: "Ver el efecto del pago" }))

    expect(await within(dialog).findByRole("status")).toHaveTextContent("quedará Pagado")
  })
  it("no deja confirmar sin medio de pago: el catálogo es obligatorio", async () => {
    render(<AddPaymentDialog statementId="st-1" pendingAmount={8_400_000} />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }))
    const dialog = await screen.findByRole("dialog", { name: "Registrar pago" })
    fireEvent.change(within(dialog).getByLabelText(/monto/i), { target: { value: "1000000" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Ver el efecto del pago" }))

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/elige el medio de pago/i)
    expect(within(dialog).queryByRole("button", { name: "Confirmar pago" })).toBeNull()
    expect(mockAddPayment).not.toHaveBeenCalled()
  })
  it("si el servidor lo rechaza, deja el diálogo abierto con el motivo", async () => {
    // Otra persona pagó lo que faltaba mientras esta pantalla estaba abierta: el servidor es quien decide.
    mockAddPayment.mockResolvedValue({ ok: false, message: "El pago excede lo que falta por pagar ($0)" })
    render(<AddPaymentDialog statementId="st-1" pendingAmount={8_400_000} />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }))
    const dialog = await screen.findByRole("dialog", { name: "Registrar pago" })
    completeForm(dialog, "1000000")
    fireEvent.click(within(dialog).getByRole("button", { name: "Ver el efecto del pago" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar pago" }))

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/excede lo que falta por pagar/i)
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })
})
