"use client"

/**
 * Constancia de entrega del Reglamento Interno a una persona (GOB-03, art. 56 y
 * 72 DS 44): o firma quien recibe —en pantalla, en papel o «no pudo firmar»—, o
 * se exime con el medio de entrega y el archivo de la constancia. Un motivo de
 * texto sin archivo no prueba la entrega.
 */
import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { OperationMessage } from "@/components/prevention/operation-message"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { SignatureCapture } from "@/components/prevention/signature-capture"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { RIOHS_EXEMPTION_MEDIUMS, RIOHS_EXEMPTION_MEDIUM_LABELS } from "@/lib/prevention/riohs-filing"
import { toast } from "@/lib/toast"
import { exemptSstDocumentRecipientAction, registerSstDocumentDeliveryAction } from "../actions"

export type RiohsDeliveryTarget = { id: string; recipientName: string | null }

/** Entrega con la firma de quien recibe. */
export function RiohsSignatureDialog({
  documentId,
  versionId,
  target,
  onClose,
  onChanged,
}: {
  documentId: string
  versionId: string
  target: RiohsDeliveryTarget | null
  onClose: () => void
  onChanged: () => void
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        {target && <SignatureForm key={target.id} documentId={documentId} versionId={versionId} target={target} onClose={onClose} onChanged={onChanged} />}
      </DialogContent>
    </Dialog>
  )
}

function SignatureForm({ documentId, versionId, target, onClose, onChanged }: {
  documentId: string
  versionId: string
  target: RiohsDeliveryTarget
  onClose: () => void
  onChanged: () => void
}) {
  const [state, action, pending] = useFormAction(registerSstDocumentDeliveryAction)
  React.useEffect(() => {
    if (!state.ok) return
    toast.success(state.message ?? "Entrega registrada.")
    onChanged()
    onClose()
    // Sólo cuando llega un resultado nuevo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  return (
    <form action={action} className="space-y-4">
      <DialogHeader>
        <DialogTitle>Registrar entrega del reglamento</DialogTitle>
        <DialogDescription>
          La persona recibe el Reglamento Interno sin costo y firma la constancia. Si no puede firmar, queda registrado y la entrega sigue pendiente.
        </DialogDescription>
      </DialogHeader>
      <input type="hidden" name="documentId" value={documentId} />
      <input type="hidden" name="versionId" value={versionId} />
      <input type="hidden" name="targetId" value={target.id} />
      <SignatureCapture
        name="firmaReceptor"
        title="Firma de la persona trabajadora"
        defaultSignerName={target.recipientName ?? ""}
        signerNameEditable
        allowUnable
        disabled={pending}
      />
      <OperationMessage operation={{ message: state.ok ? undefined : state.message, messageTone: "error" }} />
      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-0" onClick={onClose} disabled={pending}>Cancelar</Button>
        <Button type="submit" size="sm" className="min-h-11 sm:min-h-0" disabled={pending}>{pending ? "Registrando…" : "Registrar entrega"}</Button>
      </DialogFooter>
    </form>
  )
}

/** Exención con constancia: motivo, medio de entrega y archivo. */
export function RiohsExemptionDialog({
  documentId,
  target,
  onClose,
  onChanged,
}: {
  documentId: string
  target: RiohsDeliveryTarget | null
  onClose: () => void
  onChanged: () => void
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        {target && <ExemptionForm key={target.id} documentId={documentId} target={target} onClose={onClose} onChanged={onChanged} />}
      </DialogContent>
    </Dialog>
  )
}

function ExemptionForm({ documentId, target, onClose, onChanged }: {
  documentId: string
  target: RiohsDeliveryTarget
  onClose: () => void
  onChanged: () => void
}) {
  const operation = useOperation()
  const [reason, setReason] = React.useState("")
  const [medium, setMedium] = React.useState("")
  const [evidencePath, setEvidencePath] = React.useState("")
  const ready = reason.trim().length >= 3 && medium !== "" && evidencePath !== ""

  function submit(event: React.FormEvent) {
    event.preventDefault()
    operation.run(
      () => exemptSstDocumentRecipientAction({ documentId, targetId: target.id, reason, medium, evidencePath }),
      () => { toast.success("Entrega registrada con su constancia."); onChanged(); onClose() },
    )
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>Eximir con constancia de entrega</DialogTitle>
        <DialogDescription>
          Para quien ya recibió el reglamento por otra vía. Adjunta el acta o la planilla firmada: sin archivo no se acepta.
        </DialogDescription>
      </DialogHeader>
      <Field label="Medio de entrega" htmlFor="riohs-exempt-medium" required>
        <OptionSelect
          id="riohs-exempt-medium"
          value={medium}
          onValueChange={setMedium}
          placeholder="Cómo se entregó"
          options={RIOHS_EXEMPTION_MEDIUMS.map((value) => ({ value, label: RIOHS_EXEMPTION_MEDIUM_LABELS[value] }))}
        />
      </Field>
      <EvidenceField
        label="Constancia de entrega"
        helper="PDF o imagen del acta, la planilla firmada o el comprobante de envío."
        uploadUrl="/api/prevencion/riohs"
        value={evidencePath}
        onChange={setEvidencePath}
        disabled={operation.pending}
      />
      <Field label="Motivo" htmlFor="riohs-exempt-reason" required helper="Por ejemplo: «Recibió el reglamento impreso al ingresar, el 02-10-2026».">
        <Textarea id="riohs-exempt-reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={1000} />
      </Field>
      <OperationMessage operation={operation} />
      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-0" onClick={onClose} disabled={operation.pending}>Cancelar</Button>
        <Button type="submit" size="sm" className="min-h-11 sm:min-h-0" disabled={operation.pending || !ready}>{operation.pending ? "Registrando…" : "Eximir"}</Button>
      </DialogFooter>
    </form>
  )
}
