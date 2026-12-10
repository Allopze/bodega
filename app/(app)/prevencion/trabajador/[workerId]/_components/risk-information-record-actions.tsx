"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Printer, Prohibit, Signature } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { RowActions } from "@/components/ui/row-actions"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { SignatureCapture } from "@/components/prevention/signature-capture"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { toast } from "@/lib/toast"
import { SIGNATURE_PRESENCE_NOTICE, SIGNATURE_ROLE_LABELS } from "@/lib/prevention/signatures"
import {
  completeRiskInformationSignaturesAction,
  voidRiskInformationAction,
} from "@/app/(app)/prevencion/informacion-riesgos/actions"

type Dialogs = "firma" | "anular" | null

export interface RiskInformationRecordActionsProps {
  recordId: string
  workerId: string
  workerName: string
  status: "pendiente" | "firma_pendiente" | "firmado" | "anulado"
  /** Roles que todavía no tienen una firma efectiva. */
  missingRoles: Array<"trabajador" | "informante">
  informerName: string
  canRecord: boolean
}

/** Acciones de una fila del registro: completar firma a la vista; imprimir y anular en el menú. */
export function RiskInformationRecordActions({ recordId, workerId, workerName, status, missingRoles, informerName, canRecord }: RiskInformationRecordActionsProps) {
  const [dialog, setDialog] = React.useState<Dialogs>(null)
  const printHref = `/prevencion/informacion-riesgos/${recordId}/print`
  const canComplete = canRecord && status === "firma_pendiente" && missingRoles.length > 0
  return (
    <div className="flex items-center gap-1">
      {canComplete && (
        <Button type="button" size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={() => setDialog("firma")}>
          <Signature size={14} aria-hidden="true" />
          Completar firma
        </Button>
      )}
      <RowActions
        label={`registro de información de riesgos de ${workerName}`}
        actions={[
          { label: "Imprimir", icon: <Printer size={15} aria-hidden="true" />, hidden: status === "pendiente", onSelect: () => window.open(printHref, "_blank", "noopener,noreferrer") },
          { label: "Anular", tone: "danger", icon: <Prohibit size={15} aria-hidden="true" />, hidden: !canRecord || status === "anulado", onSelect: () => setDialog("anular") },
        ]}
      />
      {dialog === "firma" && <SignatureDialog recordId={recordId} workerId={workerId} workerName={workerName} informerName={informerName} missingRoles={missingRoles} onClose={() => setDialog(null)} />}
      {dialog === "anular" && <VoidDialog recordId={recordId} workerId={workerId} onClose={() => setDialog(null)} />}
    </div>
  )
}

function SignatureDialog({ recordId, workerId, workerName, informerName, missingRoles, onClose }: {
  recordId: string; workerId: string; workerName: string; informerName: string; missingRoles: Array<"trabajador" | "informante">; onClose: () => void
}) {
  const router = useRouter()
  const [state, action, pending] = useFormAction(completeRiskInformationSignaturesAction)
  const handled = React.useRef<typeof state | null>(null)
  React.useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(state.message ?? "Firma registrada.")
    onClose()
    router.refresh()
  }, [state, onClose, router])

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Completar la firma pendiente</DialogTitle>
          <DialogDescription>La firma anterior («No pudo firmar») queda anulada en el historial y esta ocupa su lugar.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          <input type="hidden" name="recordId" value={recordId} />
          <input type="hidden" name="workerId" value={workerId} />
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <p className="text-xs text-[var(--color-text-subtle)]">{SIGNATURE_PRESENCE_NOTICE}</p>
          {missingRoles.includes("trabajador") && (
            <SignatureCapture name="firmaTrabajador" title={`Firma de ${SIGNATURE_ROLE_LABELS.trabajador.toLowerCase()}`} defaultSignerName={workerName} signerNameEditable={false} allowUnable={false} showPresenceNotice={false} />
          )}
          {missingRoles.includes("informante") && (
            <SignatureCapture name="firmaInformante" title={`Firma de ${SIGNATURE_ROLE_LABELS.informante.toLowerCase()}`} defaultSignerName={informerName} allowUnable={false} showPresenceNotice={false} />
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild><Button type="button" variant="ghost" disabled={pending}>Cancelar</Button></DialogClose>
            <SubmitButton label="Guardar firma" loadingLabel="Guardando… " pending={pending} />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function VoidDialog({ recordId, workerId, onClose }: { recordId: string; workerId: string; onClose: () => void }) {
  const router = useRouter()
  const [state, action, pending] = useFormAction(voidRiskInformationAction, { keep: ["reason"] })
  const kept = keptValues(state)
  const handled = React.useRef<typeof state | null>(null)
  React.useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(state.message ?? "Registro anulado.")
    onClose()
    router.refresh()
  }, [state, onClose, router])

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Anular el registro</DialogTitle>
          <DialogDescription>El registro queda en el historial como anulado, con quién lo anuló y por qué. No se borra.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          <input type="hidden" name="recordId" value={recordId} />
          <input type="hidden" name="workerId" value={workerId} />
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <Field label="Motivo de la anulación" htmlFor="ri-void-reason" required>
            <Textarea id="ri-void-reason" name="reason" rows={3} maxLength={500} defaultValue={kept("reason")} />
          </Field>
          <div className="flex justify-end gap-2">
            <DialogClose asChild><Button type="button" variant="ghost" disabled={pending}>Cancelar</Button></DialogClose>
            <SubmitButton label="Anular registro" loadingLabel="Anulando… " variant="destructive" pending={pending} />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
