"use client"

import { useMemo, useState, useTransition } from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/lib/toast"
import {
  acknowledgeSstDocumentVersionAction,
  assignSstDocumentRecipientsAction,
  exemptSstDocumentRecipientAction,
} from "../actions"
import type { DocumentBundle, DetailViewProps } from "./document-detail.helpers"
import { RIOHS_EXEMPTION_MEDIUM_LABELS, type RiohsExemptionMedium } from "@/lib/prevention/riohs-filing"
import { RiohsExemptionDialog, RiohsSignatureDialog, type RiohsDeliveryTarget } from "./riohs-delivery-dialogs"
import { useIsRiohsDocument } from "./riohs-document-context"
import { CommitteeDeliveryCard } from "./committee-delivery-card"

interface Props {
  documentId: string
  currentVersionId: string | null
  distribution: DocumentBundle["distribution"]
  acks: DocumentBundle["acks"]
  userMap: DetailViewProps["userMap"]
  recipientOptions: DetailViewProps["recipientOptions"]
  currentUserId: string
  canDistribute: boolean
  canAck: boolean
  isArchived: boolean
  onChanged: () => void
}

export function DistributionTab(props: Props) {
  const {
    documentId,
    currentVersionId,
    distribution,
    acks,
    userMap,
    recipientOptions,
    currentUserId,
    canDistribute,
    canAck,
    isArchived,
    onChanged,
  } = props
  const [recipientId, setRecipientId] = useState("")
  const [reason, setReason] = useState("")
  const [isPending, startTransition] = useTransition()
  // Destinatario a eximir: el motivo se pide en un diálogo con etiqueta y foco
  // gestionado, no en un `window.prompt` que el lector de pantalla no anuncia.
  const [exemptingId, setExemptingId] = useState<string | null>(null)
  // GOB-03: en el RIOHS la entrega se prueba con la firma de quien recibe o con
  // una constancia (medio y archivo); la exención con sólo un motivo no existe.
  const isRiohs = useIsRiohsDocument()
  const [signing, setSigning] = useState<RiohsDeliveryTarget | null>(null)
  const [exemptingWithConstancy, setExemptingWithConstancy] = useState<RiohsDeliveryTarget | null>(null)
  const recipientLabel = (target: (typeof distribution)[number]): RiohsDeliveryTarget => ({
    id: target.id,
    recipientName: target.userId ? userMap[target.userId]?.name ?? null : null,
  })
  const currentTargets = useMemo(
    () => distribution.filter((target) => target.versionId === currentVersionId),
    [currentVersionId, distribution],
  )
  const currentUserWorkerId = recipientOptions.find((option) => option.id === currentUserId)?.workerId ?? null
  const myTarget = currentTargets.find((target) =>
    target.userId === currentUserId
    || Boolean(currentUserWorkerId && target.workerId === currentUserWorkerId),
  )
  const alreadyAcknowledged = currentVersionId
    ? acks.some((ack) => ack.versionId === currentVersionId && ack.userId === currentUserId)
    : false

  return (
    <div className="space-y-4">
      {isRiohs && currentVersionId ? (
        <>
          <RiohsSignatureDialog documentId={documentId} versionId={currentVersionId} target={signing} onClose={() => setSigning(null)} onChanged={onChanged} />
          <RiohsExemptionDialog documentId={documentId} target={exemptingWithConstancy} onClose={() => setExemptingWithConstancy(null)} onChanged={onChanged} />
        </>
      ) : null}
      <ConfirmDialog
        open={exemptingId !== null}
        onOpenChange={(open) => { if (!open) setExemptingId(null) }}
        title="Eximir destinatario"
        description="El destinatario deja de contar como pendiente de acuse para esta versión. Queda registrado quién lo eximió y por qué."
        variant="warning"
        confirmLabel="Eximir"
        reasonLabel="Motivo de la exención"
        loading={isPending}
        onConfirm={(exemptionReason) => {
          if (!exemptingId) return
          const targetId = exemptingId
          runAction(
            () => exemptSstDocumentRecipientAction({ documentId, targetId, reason: exemptionReason }),
            () => setExemptingId(null),
          )
        }}
      />
      {canAck && myTarget?.status === "pendiente" && !alreadyAcknowledged && currentVersionId ? (
        <Card>
          <CardHeader><CardTitle>Tu acuse está pendiente</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-2xl text-sm text-[var(--color-text-muted)]">
              Al acusar recibo se firma esta versión exacta y su checksum; el acuse no se traslada a versiones futuras.
            </p>
            <Button
              disabled={isPending}
              onClick={() => runAction(() => acknowledgeSstDocumentVersionAction({ documentId, versionId: currentVersionId }))}
            >
              Acusar recibo
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <CommitteeDeliveryCard documentId={documentId} canDeliver={canDistribute} isArchived={isArchived} />

      {canDistribute && currentVersionId && !isArchived ? (
        <Card>
          <CardHeader><CardTitle>Asignar destinatario</CardTitle></CardHeader>
          <CardContent>
            <form
              className="grid gap-3 md:grid-cols-[minmax(16rem,1fr)_minmax(18rem,2fr)_auto] md:items-end"
              onSubmit={(event) => {
                event.preventDefault()
                if (!recipientId || reason.trim().length < 3) {
                  toast.error("Selecciona un destinatario y registra el motivo de asignación.")
                  return
                }
                runAction(async () => {
                  const result = await assignSstDocumentRecipientsAction({
                    documentId,
                    versionId: currentVersionId,
                    userIds: [recipientId],
                    assignmentReason: reason.trim(),
                  })
                  if (result.ok) {
                    setRecipientId("")
                    setReason("")
                  }
                  return result
                })
              }}
            >
              <Field label="Destinatario" htmlFor="document-recipient" required>
                <Select value={recipientId} onValueChange={setRecipientId} searchable>
                  <SelectTrigger id="document-recipient">
                    <SelectValue placeholder="Seleccionar persona" />
                  </SelectTrigger>
                  <SelectContent>
                    {recipientOptions.map((option) => (
                      <SelectItem key={option.id} value={option.id} textValue={`${option.name} ${option.email}`}>
                        {option.name} · {option.email}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Motivo de asignación" htmlFor="document-assignment-reason" required>
                <Input
                  id="document-assignment-reason"
                  value={reason}
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Ej.: procedimiento aplicable a su cargo"
                />
              </Field>
              <Button type="submit" disabled={isPending}>Asignar</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            Distribución nominativa · {currentTargets.filter((target) => target.status === "pendiente").length} pendiente(s)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {currentTargets.length === 0 ? (
            <EmptyState
              title="Sin destinatarios asignados"
              description="Asigna individualmente a quienes deban conocer y acusar esta versión vigente."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Destinatario</TableHead>
                  <TableHead>Origen</TableHead>
                  <TableHead>Asignado</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Acción</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {currentTargets.map((target) => (
                  <TableRow key={target.id}>
                    <TableCell>
                      <p className="text-sm font-medium">
                        {target.userId ? userMap[target.userId]?.name ?? target.userId : `Trabajador ${target.workerId}`}
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)]">{target.assignmentReason}</p>
                    </TableCell>
                    <TableCell className="text-xs">
                      {[target.positionSnapshot, target.companySnapshot].filter(Boolean).join(" · ") || "Sin snapshot"}
                    </TableCell>
                    <TableCell className="text-xs">{target.assignedAt.slice(0, 10)}</TableCell>
                    <TableCell>
                      <DistributionStatus status={target.status} riohs={isRiohs} constancy={target} />
                    </TableCell>
                    <TableCell>
                      {canDistribute && target.status === "pendiente" ? (
                        isRiohs ? (
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" className="min-h-11 sm:min-h-0" disabled={isPending} onClick={() => setSigning(recipientLabel(target))}>
                              Registrar entrega
                            </Button>
                            <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0" disabled={isPending} onClick={() => setExemptingWithConstancy(recipientLabel(target))}>
                              Eximir con constancia
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={isPending}
                            onClick={() => setExemptingId(target.id)}
                          >
                            Eximir
                          </Button>
                        )
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )

  function runAction(operation: () => Promise<{ ok: boolean; message?: string }>, onSuccess?: () => void) {
    startTransition(async () => {
      const result = await operation()
      if (result.ok) {
        toast.success(result.message ?? "Distribución actualizada.")
        onSuccess?.()
        onChanged()
      } else {
        toast.error(result.message ?? "No se pudo actualizar la distribución.")
      }
    })
  }
}

/** Constancia de la exención (medio y archivo), tal como la trae la fila de distribución. */
type ConstancyFields = { exemptionMedium?: string | null; exemptionEvidencePath?: string | null }

function DistributionStatus({ status, riohs, constancy }: { status: string; riohs: boolean; constancy: ConstancyFields }) {
  if (status === "acusado") return <MetaBadge meta={{ label: "Acusado", variant: "success" }} />
  if (status === "exento") {
    if (!riohs) return <MetaBadge meta={{ label: "Exento", variant: "outline" }} />
    const fileName = constancy.exemptionEvidencePath?.split("/").pop()
    if (!fileName) return <MetaBadge meta={{ label: "Exento sin constancia", variant: "warning" }} />
    const medium = RIOHS_EXEMPTION_MEDIUM_LABELS[constancy.exemptionMedium as RiohsExemptionMedium] ?? constancy.exemptionMedium
    return (
      <div className="space-y-1">
        <MetaBadge meta={{ label: "Exento con constancia", variant: "outline" }} />
        <p className="text-xs text-[var(--color-text-muted)]">
          {medium} ·{" "}
          <a href={`/api/prevencion/riohs/${fileName}`} target="_blank" rel="noreferrer" className="text-[var(--color-primary-ink)] underline">Ver constancia</a>
        </p>
      </div>
    )
  }
  return <MetaBadge meta={{ label: "Pendiente", variant: "warning" }} />
}
