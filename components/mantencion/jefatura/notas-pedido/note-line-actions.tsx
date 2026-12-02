"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { rejectNoteItemAction, resolveNoteItemFromStockAction } from "@/app/(app)/mantencion/notas-pedido/actions"
import { decideLinesInBulkAction } from "@/app/(app)/mantencion/notas-pedido/bulk-actions"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { useOperation } from "@/lib/hooks/use-operation"
import type { PartsNoteDetailLine, PartsNoteStockOption } from "@/lib/services/mantencion/parts/types"
import { toast } from "@/lib/toast"
import { pluralize } from "@/lib/utils"
import { NoteReasonDialog } from "./note-reason-dialog"
import { isStaleNoteMessage, parseQty, qtyInputText, quantityWithUnit } from "./parts-notes-format"

/**
 * Reservar de la bodega: qué repuesto (el mecánico pide en texto libre, así que jefatura elige entre los que
 * tienen stock libre en la faena del equipo), cuánto hay libre, cuánto reservar y confirmar.
 */
function TakeFromStockDialog({ noteId, line, worksiteName, stockOptions, onOpenChange, returnFocusRef }: {
  noteId: string
  line: PartsNoteDetailLine
  worksiteName: string
  stockOptions: PartsNoteStockOption[]
  onOpenChange: (open: boolean) => void
  returnFocusRef: React.RefObject<HTMLElement | null>
}) {
  const router = useRouter()
  const op = useOperation()
  // Sin preselección cuando el mecánico pidió en texto libre: aunque haya un solo repuesto con stock, puede no
  // ser el que pidió (un clic reservaría el equivocado). Jefatura elige siempre.
  const [productId, setProductId] = React.useState(line.productId ?? "")
  const chosen = stockOptions.find((option) => option.productId === productId)
  const sameProduct = productId === line.productId
  const free = sameProduct ? (line.freeInWorksite ?? chosen?.free ?? 0) : (chosen?.free ?? 0)
  // La unidad es la del repuesto elegido: la de la línea sólo vale si es el mismo repuesto que pidió el mecánico.
  const unit = sameProduct ? line.unit : (chosen?.unit ?? line.unit)
  const max = Math.min(line.quantity, free)
  const [quantity, setQuantity] = React.useState(qtyInputText(max))
  React.useEffect(() => { setQuantity(qtyInputText(max)) }, [max])
  const parsed = parseQty(quantity)
  const tooMuch = parsed > max
  const valid = Boolean(productId) && max > 0 && parsed > 0 && !tooMuch
  // Reservar menos de lo pedido resuelve sólo esa cantidad: el saldo queda como una línea pendiente nueva (NP4-3).
  const balance = Math.round(line.quantity * 100) - Math.round(parsed * 100)
  const partial = valid && balance > 0
  const name = (sameProduct ? line.productName : chosen?.name) ?? line.description
  const options = stockOptions.map((option) => ({
    value: option.productId,
    label: `${option.name}${option.partNumber ? ` · ${option.partNumber}` : ""} · ${quantityWithUnit(option.free, option.unit)} ${pluralize(option.free, "libre", "libres")}`,
  }))

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!valid) return
    op.run(
      () => resolveNoteItemFromStockAction({ noteId, itemId: line.id, productId, quantity: parsed }),
      (result) => {
        toast.success(result.message ?? "Línea reservada de la bodega")
        onOpenChange(false)
        router.refresh()
      },
      (result) => { if (isStaleNoteMessage(result.message)) router.refresh() },
    )
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); returnFocusRef.current?.focus() }}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Reservar de bodega</DialogTitle>
            <DialogDescription>{name}: queda reservado para esta orden de trabajo y quien ejecuta la orden lo ve disponible.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            {!line.productId && (
              <Field
                label="Repuesto de la bodega"
                htmlFor="np-take-product"
                required
                helper={`Quien la pidió escribió «${line.description}». Elige cuál de los repuestos con stock en ${worksiteName} es.`}
              >
                <OptionSelect id="np-take-product" aria-label="Repuesto de la bodega" value={productId} placeholder="Elige el repuesto…" onValueChange={setProductId} options={options} />
              </Field>
            )}
            {/* Hasta elegir el repuesto no hay saldo que mostrar: «0 libres» se leía como si no hubiera stock. */}
            {productId && (
              <p role="status" className={free > 0 ? "text-sm font-semibold text-[var(--color-text)]" : "text-sm font-semibold text-[var(--color-warning-ink)]"}>
                {`${quantityWithUnit(free, unit)} ${pluralize(free, "libre", "libres")} en ${worksiteName}`}
              </p>
            )}
            {productId && free <= 0 && <p className="text-sm text-[var(--color-text-muted)]">No hay stock libre de este repuesto en la faena: cómpralo o espera a que llegue.</p>}
            <Field
              label="Cantidad a reservar"
              htmlFor="np-take-quantity"
              required
              helper={`Pidió ${quantityWithUnit(line.quantity, line.unit)}${max < line.quantity && free > 0 ? `; el tope es lo libre (${quantityWithUnit(free, unit)}).` : "."}`}
              error={tooMuch ? `Puedes reservar hasta ${quantityWithUnit(max, unit)}.` : undefined}
            >
              <Input id="np-take-quantity" inputMode="decimal" value={quantity} disabled={free <= 0} onChange={(event) => setQuantity(event.target.value)} />
            </Field>
            {partial && (
              <p role="status" className="text-sm text-[var(--color-text)]">
                Reservas {quantityWithUnit(parsed, unit)} de {quantityWithUnit(line.quantity, line.unit)}: el saldo ({quantityWithUnit(balance / 100, unit)}) queda como una línea pendiente nueva de esta nota, para comprarlo o rechazarlo.
              </p>
            )}
          </div>
          {op.message && <p role="alert" className="mt-2 text-sm text-[var(--color-danger-ink)]">{op.message}</p>}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={op.pending}>Cancelar</Button>
            <Button type="submit" loading={op.pending} disabled={!valid}>Reservar de bodega</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Las salidas de una línea pendiente: «Reservar de bodega», «Enviar esta línea a compra» (arma y envía la solicitud de esa
 * línea de una vez, como en el lote de la bandeja), «Armar solicitud…» (abre la solicitud de repuestos con la nota precargada,
 * para completarla antes de enviar) y «Rechazar esta línea» (con motivo). Quien administra la nota ve todas; quien sólo compra
 * (`mant:np:purchase`), «Armar solicitud…». Una nota sin OT no aparta stock: no ofrece «Reservar de bodega». El servidor vuelve
 * a validar permiso, alcance y estado en cada acción.
 *
 * `inHeader`: con una sola línea pendiente la cabecera de la ficha ya ofrece lo mismo para toda la nota («Aceptar y enviar a
 * compra», «Rechazar nota»; `lineActionsCoveredByHeader`): aquí no se repite, para no mostrar el mismo gesto en dos niveles.
 * Si no queda nada que ofrecer, la línea no dibuja la barra de acciones.
 */
export function NoteLineActions({ noteId, line, worksiteName, buyHref, stockOptions = [], canManage = true, canApprove = false, hasWorkOrder = true, inHeader }: {
  noteId: string
  line: PartsNoteDetailLine
  worksiteName: string
  /** `/solicitudes/nueva?tipo=repuestos&np=<id>`; `null` si quien mira no puede crear solicitudes de repuestos. */
  buyHref: string | null
  /** Repuestos con stock libre en la faena del equipo, para elegir cuando la línea vino en texto libre. */
  stockOptions?: PartsNoteStockOption[]
  /** Resolver la línea (reservar, rechazar). Sin él sólo se ofrece armar la solicitud. */
  canManage?: boolean
  /** Enviar la línea a compra es aprobarla (`mant:np:approve`, 2026-12-02): sin él no se ofrece. */
  canApprove?: boolean
  /** La nota tiene OT: sin ella no hay reserva. */
  hasWorkOrder?: boolean
  /** Lo que la cabecera ya ofrece para esta línea, la única pendiente: no se repite aquí. */
  inHeader?: { send: boolean; reject: boolean }
}) {
  const router = useRouter()
  const [dialog, setDialog] = React.useState<"take" | "reject" | null>(null)
  // El botón que abrió cada diálogo: al cerrarlo, el foco vuelve ahí (UI-TRV-17).
  const takeRef = React.useRef<HTMLButtonElement | null>(null)
  const rejectRef = React.useRef<HTMLButtonElement | null>(null)
  // Sin diálogo de confirmación (enviar a compra no es destructivo): el resultado sale en un aviso y la ficha se refresca.
  const send = useOperation({ feedback: "toast" })
  const canTake = line.productId !== null || stockOptions.length > 0
  const showTake = canManage && hasWorkOrder
  const showSend = canApprove && !inHeader?.send
  const showReject = canManage && !inHeader?.reject
  if (!showTake && !showSend && !showReject && !buyHref) return null

  function sendToPurchase() {
    send.run(
      async () => {
        const res = await decideLinesInBulkAction({ lineIds: [line.id], decision: "comprar" })
        // Con una sola línea, «ninguna salió» es un fallo aunque el servidor haya procesado la petición: el motivo viene por nota.
        if (res.result && res.result.ok === 0) return { ok: false, message: res.result.failed[0]?.message ?? res.message }
        return { ok: res.ok, message: res.message }
      },
      () => router.refresh(),
      (result) => { if (isStaleNoteMessage(result.message)) router.refresh() },
    )
  }

  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-[var(--color-border)] pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {showTake && (
          <Button
            ref={takeRef}
            type="button"
            variant="secondary"
            size="sm"
            disabled={!canTake}
            onClick={() => setDialog("take")}
          >
            Reservar de bodega
          </Button>
        )}
        {showSend && <Button type="button" variant="secondary" size="sm" loading={send.pending} onClick={sendToPurchase}>Enviar esta línea a compra</Button>}
        {buyHref && (
          <Button asChild variant="ghost" size="sm" title="Abre la solicitud con esta línea para completarla antes de enviar">
            <Link href={buyHref}>Armar solicitud…</Link>
          </Button>
        )}
        {showReject && (
          <Button ref={rejectRef} type="button" variant="ghost-danger" size="sm" onClick={() => setDialog("reject")}>Rechazar esta línea</Button>
        )}
      </div>
      {showTake && !canTake && <p className="text-xs text-[var(--color-text-muted)]">No hay repuestos con stock libre en {worksiteName}: se puede enviar a compra o rechazar.</p>}
      {dialog === "take" && (
        <TakeFromStockDialog
          noteId={noteId}
          line={line}
          worksiteName={worksiteName}
          stockOptions={stockOptions}
          onOpenChange={(open) => { if (!open) setDialog(null) }}
          returnFocusRef={takeRef}
        />
      )}
      {dialog === "reject" && (
        <NoteReasonDialog
          onOpenChange={(open) => { if (!open) setDialog(null) }}
          title="Rechazar esta línea"
          description={`${line.description}: quien la pidió verá tu motivo y la línea no se compra ni se reserva de la bodega.`}
          submitLabel="Rechazar"
          destructive
          action={(reason) => rejectNoteItemAction({ noteId, itemId: line.id, reason })}
          successMessage="Línea rechazada"
          returnFocusRef={rejectRef}
        />
      )}
    </div>
  )
}
