"use client"

import * as React from "react"
import { Tray } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { MetaBadge } from "@/components/states/state-badge"
import { OperationMessage } from "@/components/prevention/operation-message"
import { SignatureCapture } from "@/components/prevention/signature-capture"
import { useOperation } from "@/lib/hooks/use-operation"
import { COMMITTEE_DELIVERY_KINDS, COMMITTEE_DELIVERY_KIND_LABEL, type CommitteeDeliveryKind } from "@/lib/prevention/cphs-deliveries"
import type { SignatureCaptureInput } from "@/lib/prevention/signatures"
import { formatDate, todayInChile } from "@/lib/utils"
import { registerCommitteeDeliveryAction } from "../actions"

export interface DeliveryInfo {
  id: string
  kind: CommitteeDeliveryKind
  title: string
  deliveredOn: string
  receivedByName: string | null
  notes: string | null
  automatic: boolean
}

/**
 * Documentación preventiva recibida por el comité (art. 46 DS 44). Las entregas
 * del informe mensual, la MIPER y los PTS las deja el proceso que las origina;
 * lo demás se registra aquí, con firma opcional de quien recibe.
 */
export function CommitteeReceivedDocuments({ committeeId, deliveries, canManage, active }: {
  committeeId: string
  deliveries: DeliveryInfo[]
  canManage: boolean
  active: boolean
}) {
  return (
    <section id="documentacion-recibida" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Documentación recibida ({deliveries.length})</h2>
        {deliveries.length > 0 && canManage && active && <RegisterDeliveryDialog committeeId={committeeId} />}
      </div>
      {deliveries.length === 0 ? (
        <EmptyState
          icon={<Tray size={24} />}
          title="El comité aún no registra documentos recibidos"
          description="Registra cada documento preventivo que se le entrega al comité, con la fecha y quién lo recibió."
          action={canManage && active ? <RegisterDeliveryDialog committeeId={committeeId} /> : undefined}
          compact
        />
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {deliveries.map((delivery) => (
              <ResponsiveDataListCard
                key={delivery.id}
                title={<span className="whitespace-normal break-words">{delivery.title}</span>}
                description={COMMITTEE_DELIVERY_KIND_LABEL[delivery.kind]}
                status={<MetaBadge meta={{ label: delivery.automatic ? "Automática" : "Manual", variant: "outline" }} />}
              >
                <ResponsiveDataListField label="Entregado">{formatDate(delivery.deliveredOn)}</ResponsiveDataListField>
                <ResponsiveDataListField label="Recibió">{delivery.receivedByName ?? "—"}</ResponsiveDataListField>
              </ResponsiveDataListCard>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Documento</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Entregado</TableHead>
                  <TableHead>Recibió</TableHead>
                  <TableHead>Origen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deliveries.map((delivery) => (
                  <TableRow key={delivery.id}>
                    <TableCell className="text-sm">
                      {delivery.title}
                      {delivery.notes && <span className="block text-xs text-[var(--color-text-subtle)]">{delivery.notes}</span>}
                    </TableCell>
                    <TableCell className="text-sm">{COMMITTEE_DELIVERY_KIND_LABEL[delivery.kind]}</TableCell>
                    <TableCell className="text-sm tabular-nums">{formatDate(delivery.deliveredOn)}</TableCell>
                    <TableCell className="text-sm">{delivery.receivedByName ?? "—"}</TableCell>
                    <TableCell><MetaBadge meta={{ label: delivery.automatic ? "Automática" : "Manual", variant: "outline" }} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </section>
  )
}

function RegisterDeliveryDialog({ committeeId }: { committeeId: string }) {
  const [open, setOpen] = React.useState(false)
  const [kind, setKind] = React.useState<string>("")
  const [title, setTitle] = React.useState("")
  const [deliveredOn, setDeliveredOn] = React.useState("")
  const [receivedBy, setReceivedBy] = React.useState("")
  const [notes, setNotes] = React.useState("")
  const [signature, setSignature] = React.useState<SignatureCaptureInput | null>(null)
  const operation = useOperation()
  const ready = kind !== "" && title.trim().length >= 3 && deliveredOn !== "" && receivedBy.trim().length >= 3
  function submit(event: React.FormEvent) {
    event.preventDefault()
    operation.run(() => registerCommitteeDeliveryAction({
      committeeId,
      kind,
      title,
      deliveredOn,
      receivedByName: receivedBy,
      notes: notes.trim() || null,
      receiverSignature: signature,
    }), () => { setOpen(false); setTitle(""); setNotes("") })
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" className="min-h-11 sm:min-h-0">Registrar entrega</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="max-h-[75vh] space-y-4 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Registrar entrega al comité</DialogTitle>
            <DialogDescription>Deja constancia de qué documento recibió el comité, cuándo y quién lo recibió.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Tipo de documento" htmlFor="cphs-delivery-kind" required>
              <OptionSelect id="cphs-delivery-kind" value={kind} onValueChange={setKind} placeholder="Elige el tipo" options={COMMITTEE_DELIVERY_KINDS.map((value) => ({ value, label: COMMITTEE_DELIVERY_KIND_LABEL[value] }))} />
            </Field>
            <Field label="Fecha de entrega" htmlFor="cphs-delivery-date" required><DatePicker id="cphs-delivery-date" value={deliveredOn} onChange={setDeliveredOn} max={todayInChile()} /></Field>
          </div>
          <Field label="Documento" htmlFor="cphs-delivery-title" required hint="Nombre y versión, por ejemplo: «Matriz de riesgos, versión 3».">
            <Input id="cphs-delivery-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={300} />
          </Field>
          <Field label="Recibió" htmlFor="cphs-delivery-by" required hint="Persona del comité que recibe.">
            <Input id="cphs-delivery-by" value={receivedBy} onChange={(event) => setReceivedBy(event.target.value)} maxLength={200} />
          </Field>
          <Field label="Observaciones" htmlFor="cphs-delivery-notes" hint="Opcional."><Textarea id="cphs-delivery-notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} maxLength={1000} /></Field>
          <SignatureCapture name="firmaReceptor" title="Firma de quien recibe (opcional)" defaultSignerName={receivedBy} allowUnable={false} onChange={setSignature} disabled={operation.pending} />
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending || !ready}>Registrar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
