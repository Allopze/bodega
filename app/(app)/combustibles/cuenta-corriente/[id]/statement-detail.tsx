"use client"

import { useActionState, useState, type ReactNode } from "react"
import Link from "next/link"
import { Plus, Prohibit } from "@phosphor-icons/react"
import { addPaymentAction, voidPaymentAction } from "../../actions"
import type { ActionState } from "@/lib/validation/masters"
import { FuelTerm } from "@/components/combustibles/fuel-glossary"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { MetaBadge, metaFor } from "@/components/states/state-badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { EmptyState } from "@/components/ui/empty-state"
import { OptionSelect } from "@/components/ui/option-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Callout } from "@/components/ui/callout"
import { describeStatementStatus, getStatementDisplayStatus, statementPendingAmount } from "@/lib/combustibles/calculations"
import { FUEL_PAYMENT_METHODS, FUEL_PAYMENT_METHOD_LABELS, FUEL_STATEMENT_STATUS_LABELS, fuelPaymentMethodLabel } from "@/lib/combustibles/labels"
import { FUEL_PATHS, fuelLoadHref } from "@/lib/combustibles/routes"
import { toast } from "@/lib/toast"
import { formatCLP, formatDate, formatQty, todayInChile } from "@/lib/utils"

interface StatementData {
  id: string
  month: string
  totalLiters: number
  totalBaseAmount: number
  totalIec: number
  totalIva: number
  totalAmount: number
  paidAmount: number
  dueDate: string | null
  status: string
  supplier: { name: string } | null
  payments: Array<{
    id: string
    paymentDate: string
    amount: number
    paymentMethod: string | null
    reference: string | null
  }>
  loads: Array<{
    id: string
    loadDate: string
    product: string
    receiptNumber: string | null
    liters: number
    totalAmount: number
    vehicle: { plate: string; code?: string | null } | null
    worksite: { name: string } | null
  }>
}

const CARD_TITLE = "text-base"

/**
 * Detalle de un estado de cuenta: el estado dicho en una frase (cuánto se pagó,
 * cuánto falta y para cuándo), el desglose, los pagos y las cargas que lo forman.
 * «Registrar pago» no está aquí sino en la cabecera de la página (`AddPaymentDialog`).
 * `today` es la fecha civil de Chile que calcula el servidor (`todayInChile()`).
 * `canManage` habilita la anulación de un pago: es la misma potestad que registrar uno.
 */
export function StatementDetail({ statement, today, canManage = false }: { statement: StatementData; today: string; canManage?: boolean }) {
  const pending = statementPendingAmount(statement)
  const display = getStatementDisplayStatus(statement, today)
  const status = metaFor(FUEL_STATEMENT_STATUS_LABELS, display)
  const loads = statement.loads ?? []
  const canVoid = canManage && display !== "cancelled"
  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <MetaBadge meta={status} />
            <p className="text-sm text-[var(--color-text)]">{describeStatementStatus(statement, today)}</p>
          </div>
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <SummaryFigure label="Total a pagar" value={formatCLP(statement.totalAmount)} />
            <SummaryFigure label="Pagado" value={formatCLP(statement.paidAmount)} tone="success" />
            <SummaryFigure label="Por pagar" value={formatCLP(pending)} tone={pending > 0 ? "warning" : undefined} />
            <SummaryFigure label="Vence" value={statement.dueDate ? formatDate(statement.dueDate) : "Sin fecha"} valueKind={statement.dueDate ? "number" : "text"} />
          </dl>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle as="h2" className={CARD_TITLE}>Pagos registrados</CardTitle></CardHeader>
          <CardContent>
            {statement.payments.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)]">
                Todavía no se registra ningún pago. Anótalo con «Registrar pago», arriba.
              </p>
            ) : (
              <TableRoot framed={false} aria-label="Pagos registrados del estado de cuenta">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                      <TableHead>Método</TableHead>
                      <TableHead>Comprobante</TableHead>
                      {canVoid ? <TableHead><span className="sr-only">Anular</span></TableHead> : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {statement.payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="whitespace-nowrap font-mono text-sm">{formatDate(p.paymentDate)}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatCLP(p.amount)}</TableCell>
                        <TableCell>{fuelPaymentMethodLabel(p.paymentMethod)}</TableCell>
                        <TableCell className="font-mono text-sm">{p.reference ?? "—"}</TableCell>
                        {canVoid ? <TableCell><VoidPaymentButton payment={p} /></TableCell> : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableRoot>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle as="h2" className={CARD_TITLE}>Desglose</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <SummaryFigure label="Litros" value={`${formatQty(statement.totalLiters)} L`} />
              <SummaryFigure label="Neto" value={formatCLP(statement.totalBaseAmount)} />
              <SummaryFigure label={<FuelTerm term="IEC">IEC</FuelTerm>} value={formatCLP(statement.totalIec)} />
              <SummaryFigure label={<FuelTerm term="IVA">IVA</FuelTerm>} value={formatCLP(statement.totalIva)} />
            </dl>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle as="h2" className={CARD_TITLE}>Cargas del estado de cuenta ({loads.length})</CardTitle></CardHeader>
        <CardContent>
          {loads.length === 0 ? (
            <EmptyState
              compact
              title="Este estado de cuenta no tiene cargas"
              description="Se arma con las facturas del proveedor en el mes. Revisa si falta alguna."
              action={<Button asChild variant="secondary" size="sm"><Link href={FUEL_PATHS.pagos}>Ver facturas</Link></Button>}
            />
          ) : (
            <TableRoot framed={false} aria-label="Cargas del estado de cuenta">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Equipo</TableHead>
                    <TableHead>Faena</TableHead>
                    <TableHead>Producto</TableHead>
                    <TableHead>N.º factura</TableHead>
                    <TableHead className="text-right">Litros</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loads.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="whitespace-nowrap font-mono text-sm">
                        <Link href={fuelLoadHref({ origen: "factura", id: l.id })} className="underline-offset-2 hover:underline">{formatDate(l.loadDate)}</Link>
                      </TableCell>
                      <TableCell>
                        <VehicleIdentity code={l.vehicle?.code} plate={l.vehicle?.plate} />
                      </TableCell>
                      <TableCell className="max-w-40 truncate">{l.worksite?.name ?? "—"}</TableCell>
                      <TableCell>{l.product}</TableCell>
                      <TableCell className="font-mono text-sm">{l.receiptNumber ?? "—"}</TableCell>
                      <TableCell className="text-right font-mono">{formatQty(l.liters)}</TableCell>
                      <TableCell className="text-right font-mono">{formatCLP(l.totalAmount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableRoot>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

/** `valueKind="text"` es para palabras («Sin fecha»): en sans y gris, no con el estilo de cifra. */
function SummaryFigure({ label, value, tone, valueKind = "number" }: { label: ReactNode; value: string; tone?: "success" | "warning"; valueKind?: "number" | "text" }) {
  const color = tone === "success" ? "text-[var(--color-success-ink)]" : tone === "warning" ? "text-[var(--color-warning-ink)]" : "text-[var(--color-text)]"
  return (
    <div>
      <dt className="text-sm text-[var(--color-text-muted)]">{label}</dt>
      <dd className={valueKind === "text" ? "mt-0.5 text-base font-medium text-[var(--color-text-muted)]" : `mt-0.5 font-mono text-xl font-semibold tabular-nums ${color}`}>{value}</dd>
    </div>
  )
}

/**
 * «Registrar pago». Vive en la cabecera de la página del detalle (acciones de
 * página, A3). Es de dos pasos: el formulario y, antes de enviar, la consecuencia
 * dicha en palabras («quedan $Y por pagar» o «el estado quedará Pagado»): el pago
 * no se deshace con un clic, así que se confirma sabiendo qué cambia. El medio
 * sale del catálogo (`FUEL_PAYMENT_METHODS`) y el monto va en pesos sin centavos,
 * salvo que el saldo los traiga.
 */
export function AddPaymentDialog({ statementId, pendingAmount }: { statementId: string; pendingAmount: number }) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<"form" | "confirm">("form")
  const [paymentDate, setPaymentDate] = useState(todayInChile())
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState("")
  const [reference, setReference] = useState("")
  const [methodError, setMethodError] = useState("")
  // El diálogo sigue montado después de revalidar (la página no le pone `key`):
  // cerrar sin vaciarlo dejaba `step` en «confirm» con el monto anterior en los
  // campos ocultos, y al reabrir «Registrar pago» un clic en «Confirmar pago»
  // registraba el mismo pago otra vez.
  function resetForm() {
    setStep("form")
    setPaymentDate(todayInChile())
    setAmount("")
    setMethod("")
    setReference("")
    setMethodError("")
  }
  const [state, formAction, isPending] = useActionState<ActionState, FormData>(async (previous, formData) => {
    const result = await addPaymentAction(previous, formData)
    if (result.ok) {
      toast.success(result.message ?? "Pago registrado")
      setOpen(false)
      resetForm()
    } else {
      setStep("form")
    }
    return result
  }, { ok: false, message: "" })
  // Pesos enteros, salvo que el saldo mismo traiga centavos (un total calculado
  // a dos decimales): con `step="1"` y el tope en el peso de abajo, esos
  // centavos no se podían pagar y el estado no llegaba nunca a Pagado.
  const maxAmount = Math.round(pendingAmount * 100) / 100
  const amountStep = Number.isInteger(maxAmount) ? "1" : "0.01"
  const typed = Number(amount)
  const remaining = Number.isFinite(typed) && typed > 0 ? Math.max(0, Math.round((maxAmount - typed) * 100) / 100) : null
  const amountError = amount !== "" && (!Number.isFinite(typed) || typed <= 0)
    ? "Escribe un monto mayor que cero"
    : Number.isFinite(typed) && typed > maxAmount
      ? `El monto no puede superar lo que falta por pagar (${formatCLP(maxAmount)})`
      : ""
  // Cancelar conserva lo tecleado (se puede reabrir y seguir), pero siempre
  // vuelve al primer paso: la confirmación nunca es lo primero que se ve.
  function changeOpen(next: boolean) {
    setOpen(next)
    if (!next) {
      setStep("form")
      setMethodError("")
    }
  }
  function review() {
    if (!method) {
      setMethodError("Elige el medio de pago")
      return
    }
    setMethodError("")
    setStep("confirm")
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="primary"><Plus aria-hidden="true" />Registrar pago</Button>
      </DialogTrigger>
      <DialogContent stableHeight>
        <DialogHeader>
          <DialogTitle>Registrar pago</DialogTitle>
          <DialogDescription>
            Por pagar: <span className="font-mono tabular-nums">{formatCLP(pendingAmount)}</span>.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-4">
          <input type="hidden" name="statementId" value={statementId} />
          {/* El envío lleva siempre los mismos campos: en el paso de confirmación los
              controles visibles se reemplazan por el resumen y estos ocultos sostienen
              el `FormData`. */}
          <input type="hidden" name="paymentDate" value={paymentDate} />
          <input type="hidden" name="amount" value={amount} />
          <input type="hidden" name="paymentMethod" value={method} />
          <input type="hidden" name="reference" value={reference} />

          {step === "form" ? (
            <>
              <Field label="Fecha de pago" htmlFor="payment-date" required error={state.fieldErrors?.paymentDate?.[0]}>
                <DatePicker id="payment-date" value={paymentDate} onChange={setPaymentDate} />
              </Field>
              <Field label="Monto (en pesos)" htmlFor="payment-amount" required error={state.fieldErrors?.amount?.[0] ?? amountError}>
                <Input
                  id="payment-amount"
                  type="number"
                  step={amountStep}
                  min={amountStep}
                  max={maxAmount}
                  inputMode={amountStep === "1" ? "numeric" : "decimal"}
                  required
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </Field>
              <Field label="Medio de pago" htmlFor="payment-method" required error={state.fieldErrors?.paymentMethod?.[0] ?? methodError}>
                <OptionSelect
                  id="payment-method"
                  value={method}
                  onValueChange={(next) => { setMethod(next); setMethodError("") }}
                  emptyLabel="Elige el medio"
                  options={FUEL_PAYMENT_METHODS.map((value) => ({ value, label: FUEL_PAYMENT_METHOD_LABELS[value] }))}
                />
              </Field>
              <Field label="N.º de comprobante" htmlFor="payment-reference">
                <Input id="payment-reference" value={reference} onChange={(event) => setReference(event.target.value)} />
              </Field>
            </>
          ) : (
            <div className="space-y-3">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt className="text-[var(--color-text-muted)]">Monto</dt>
                <dd className="text-right font-mono font-semibold tabular-nums">{formatCLP(Number.isFinite(typed) ? typed : 0)}</dd>
                <dt className="text-[var(--color-text-muted)]">Medio</dt>
                <dd className="text-right">{FUEL_PAYMENT_METHOD_LABELS[method as keyof typeof FUEL_PAYMENT_METHOD_LABELS] ?? "Sin elegir"}</dd>
                <dt className="text-[var(--color-text-muted)]">Fecha</dt>
                <dd className="text-right font-mono tabular-nums">{formatDate(paymentDate)}</dd>
              </dl>
              <Callout tone={remaining === 0 ? "success" : "info"} role="status">
                {remaining === 0
                  ? "Con este pago el estado de cuenta quedará Pagado."
                  : <>Con este pago quedarán <span className="font-mono font-semibold tabular-nums">{formatCLP(remaining ?? 0)}</span> por pagar.</>}
              </Callout>
              <p className="text-xs text-[var(--color-text-muted)]">
                El pago queda registrado y el saldo se recalcula al instante. Se puede anular después desde «Pagos registrados», dejando el motivo.
              </p>
            </div>
          )}

          {state.message && !state.ok && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{state.message}</p>}
          <DialogFooter>
            {/* `key` distinto en cada botón primario: sin él React reutiliza el mismo
                <button> y le cambia `type` de "button" a "submit" durante el clic de
                «Ver el efecto del pago»; la acción por defecto del clic, que el
                navegador evalúa después, encontraba un submit y registraba el pago
                sin pasar por la confirmación. */}
            {step === "confirm" ? (
              <>
                <Button key="back" type="button" variant="secondary" onClick={() => setStep("form")} disabled={isPending}>Volver</Button>
                <Button key="confirm" type="submit" variant="primary" loading={isPending}>{isPending ? "Registrando…" : "Confirmar pago"}</Button>
              </>
            ) : (
              <>
                <Button key="cancel" type="button" variant="secondary" onClick={() => changeOpen(false)}>Cancelar</Button>
                <Button key="review" type="button" variant="primary" onClick={review} disabled={Boolean(amountError) || amount === ""}>Ver el efecto del pago</Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Anular un pago registrado. Pide el motivo (10 caracteres, como todo acto
 * irreversible) y deja el estado de cuenta recalculado: la acción borra el pago,
 * rehace `paidAmount` y el estado dentro de una transacción con bloqueo sobre el
 * estado de cuenta, y lo deja en la bitácora.
 */
export function VoidPaymentButton({ payment }: { payment: { id: string; paymentDate: string; amount: number } }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState("")
  const [isPending, setPending] = useState(false)
  async function voidPayment(reason: string) {
    setPending(true)
    setError("")
    const result = await voidPaymentAction(payment.id, reason)
    setPending(false)
    if (result.ok) {
      toast.success(result.message ?? "Pago anulado")
      setOpen(false)
      return
    }
    setError(result.fieldErrors?.reason?.[0] ?? result.message ?? "No se pudo anular el pago")
  }
  return (
    <>
      <Button type="button" size="sm" variant="ghost-danger" onClick={() => setOpen(true)} aria-label={`Anular el pago de ${formatCLP(payment.amount)} del ${formatDate(payment.paymentDate)}`}>
        <Prohibit size={14} aria-hidden />Anular
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => { setOpen(next); if (!next) setError("") }}
        title="Anular el pago"
        description={`Se borra el pago de ${formatCLP(payment.amount)} del ${formatDate(payment.paymentDate)} y el estado de cuenta vuelve a calcular su saldo. No se puede deshacer.`}
        confirmLabel="Anular el pago"
        variant="destructive"
        reasonLabel="¿Por qué se anula?"
        reasonPlaceholder="Qué pasó con el pago y quién lo constató (mínimo 10 caracteres)"
        loading={isPending}
        error={error}
        onConfirm={voidPayment}
      />
    </>
  )
}
