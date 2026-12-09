"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { SignatureCapture, type SignatureCaptureValue } from "@/components/prevention/signature-capture"
import { useOperation } from "@/lib/hooks/use-operation"
import { NO_OPERAR_OVERRIDE_NOTE_MIN, NO_OPERAR_RELEASE_NOTE_MIN } from "@/lib/prevention/inspection-no-operar"
import { toast } from "@/lib/toast"
import { releaseEquipmentHoldAction } from "../../actions"

/**
 * Liberar un equipo del «No operar»: qué se corrigió y la firma de quien lo
 * libera (en pantalla o en papel; aquí no se admite «no pudo firmar»). Con una
 * orden de trabajo correctiva todavía abierta sólo quien revisa inspecciones
 * puede liberar, y debe marcarlo y explicarlo (lo vuelve a exigir el servidor).
 */
export function ReleaseHoldDialog({ holdId, vehicleLabel, openWorkOrders, canReview, signerName }: {
  holdId: string
  vehicleLabel: string
  openWorkOrders: { id: string; folio: string }[]
  canReview: boolean
  signerName: string
}) {
  const [open, setOpen] = React.useState(false)
  const [note, setNote] = React.useState("")
  const [override, setOverride] = React.useState(false)
  const [signature, setSignature] = React.useState<SignatureCaptureValue | null>(null)
  const operation = useOperation()
  const router = useRouter()

  const hasOpenOrder = openWorkOrders.length > 0
  const folios = openWorkOrders.map((order) => order.folio).join(", ")
  const blockedByOrder = hasOpenOrder && !canReview
  const noteMin = hasOpenOrder ? NO_OPERAR_OVERRIDE_NOTE_MIN : NO_OPERAR_RELEASE_NOTE_MIN
  const ready = !blockedByOrder && note.trim().length >= noteMin && signature !== null && (!hasOpenOrder || override)

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!ready || !signature) return
    operation.run(
      () => releaseEquipmentHoldAction({ holdId, releaseNote: note.trim(), signature, overrideOpenWorkOrder: hasOpenOrder ? override : undefined }),
      () => {
        toast.success("Equipo liberado.")
        setOpen(false)
        router.refresh()
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next || !operation.pending) setOpen(next) }}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="secondary" className="min-h-11 sm:min-h-0">Liberar equipo</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Liberar {vehicleLabel}</DialogTitle>
            <DialogDescription>El equipo vuelve a operar. Deja escrito qué se corrigió y firma: queda en el registro del paro.</DialogDescription>
          </DialogHeader>
          {hasOpenOrder && (
            <Callout tone="warning" role="alert" title="La orden de trabajo sigue abierta">
              {canReview
                ? `La orden ${folios} no está cerrada. Libera el equipo sólo si lo decides igual, y explica por qué.`
                : `La orden ${folios} no está cerrada: sólo quien revisa inspecciones puede liberar el equipo antes de que se cierre.`}
            </Callout>
          )}
          <Field label="Qué se corrigió" required hint={`Al menos ${noteMin} caracteres.`}>
            <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={3000} />
          </Field>
          {hasOpenOrder && canReview && (
            <Checkbox label="Libero el equipo con la orden de trabajo abierta" checked={override} onChange={(event) => setOverride(event.target.checked)} />
          )}
          <SignatureCapture name="liberacion" title="Firma de quien libera" defaultSignerName={signerName} allowUnable={false} disabled={blockedByOrder} onChange={setSignature} />
          {operation.messageTone === "error" && operation.message && <Callout tone="danger" role="alert">{operation.message}</Callout>}
          <DialogFooter>
            <Button type="submit" loading={operation.pending} disabled={!ready} className="min-h-11 sm:min-h-0">Liberar equipo</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
