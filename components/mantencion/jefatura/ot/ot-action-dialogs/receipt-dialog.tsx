"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { receiveWorkOrderAction, conformWorkOrderAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { ClosureBlockerItem } from "@/lib/mantencion/parts-notes-closure"
import { chileLocalDateTimeToUtc } from "@/lib/utils"
import { reservedUnusedText, type ReservedUnusedNotice } from "../../notas-pedido/reserved-unused"
import { type DialogProps, useFrozenBase, useOtAction } from "./use-ot-action"
import { ErrorLine, Footer } from "./parts"
import { chileNowLocal, isoToChileLocal } from "./ot-clock"

// ── Recepción y recepción en faena (conformidad) ─────────────────────────────

export function ReceiptDialog({
  open, onOpenChange, base, folio, mode, defaultName, reservedUnused = null, hasInspectionCapa = false, exitAt = null, receivedAt = null, blockers = [],
}: DialogProps & {
  mode: "receive" | "conform"
  defaultName: string
  /** Repuestos reservados para la OT y sin usar: la conformidad la cierra y pasan a stock libre de la faena (ADR 0001, D5). */
  reservedUnused?: ReservedUnusedNotice | null
  /** Nació de un hallazgo de inspección: la conformidad acredita su CAPA y cierra el hallazgo (UI-OT-4). */
  hasInspectionCapa?: boolean
  /** Salida de taller de la OT (ISO): la recepción no puede ser anterior (UI-OT-14). */
  exitAt?: string | null
  /** Recepción del equipo de la OT (ISO): la conformidad no puede ser anterior (UI-OT-14). */
  receivedAt?: string | null
  /**
   * Lo que falta para cerrar y quién lo resuelve (F36): el servidor rechaza el cierre por esto y quien da la conformidad no
   * lo puede arreglar. Se lista en el diálogo y «Dar conformidad» queda deshabilitado; el servidor lo vuelve a exigir.
   */
  blockers?: readonly ClosureBlockerItem[]
}) {
  const router = useRouter()
  const frozen = useFrozenBase(base)
  const [at, setAt] = React.useState(chileNowLocal)
  const [name, setName] = React.useState(defaultName)
  const op = useOtAction(() => onOpenChange(false))
  const conform = mode === "conform"
  const blocked = conform && blockers.length > 0
  const notBefore = conform ? receivedAt : exitAt
  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (blocked) return
    const when = chileLocalDateTimeToUtc(at)
    op.run(
      () => (conform
        ? conformWorkOrderAction({ ...frozen, faenaReceivedAt: when, faenaReceiverName: name.trim() })
        : receiveWorkOrderAction({ ...frozen, receivedAt: when, receiverName: name.trim() })),
      conform ? "Conformidad registrada: la orden quedó cerrada" : "Equipo recibido",
    )
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{conform ? "Dar conformidad a" : "Recibir equipo"} {folio}</DialogTitle>
            <DialogDescription>
              {conform
                ? "Confirma que el equipo llegó bien y cierra la orden."
                : "La registra quien retira el equipo del taller."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            {blocked && (
              <Callout tone="warning" role="alert" title="Todavía no se puede cerrar esta orden">
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {blockers.map((blocker) => (
                    <li key={blocker.text}>{blocker.text} <span className="font-medium">Lo resuelve {blocker.owner}.</span></li>
                  ))}
                </ul>
                {/* Lo que falta viene del servidor al cargar la ficha: «Actualizar» la vuelve a leer, con el cuadro abierto, y si ya no falta nada se habilita. */}
                <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>Cuando lo resuelvan, actualiza para verlo.</span>
                  <Button type="button" variant="secondary" size="sm" onClick={() => router.refresh()}>Actualizar</Button>
                </p>
              </Callout>
            )}
            {conform && hasInspectionCapa && (
              <Callout tone="info"><p>Nació de un hallazgo de inspección: al dar la conformidad se acredita su acción correctiva (CAPA) y el hallazgo se cierra.</p></Callout>
            )}
            {conform && reservedUnused && <Callout tone="info"><p>{reservedUnusedText(reservedUnused)}</p></Callout>}
            <Field label={conform ? "Fecha y hora de la conformidad" : "Fecha y hora de la recepción"} htmlFor="ot-receipt-at-date" required error={op.fieldError(conform ? "faenaReceivedAt" : "receivedAt")}>
              <DateTimePicker
                id="ot-receipt-at"
                value={at}
                onChange={setAt}
                max={chileNowLocal()}
                min={notBefore ? isoToChileLocal(notBefore) : undefined}
                dateLabel={conform ? "Fecha de conformidad" : "Fecha de recepción"}
                timeLabel={conform ? "Hora de conformidad" : "Hora de recepción"}
              />
            </Field>
            <Field label="Recibió" htmlFor="ot-receipt-name" required>
              <Input id="ot-receipt-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
            </Field>
          </div>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel={conform ? "Dar conformidad" : "Recibir equipo"} disabled={blocked || !at || name.trim().length < 2} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
