"use client"

import { useState, useTransition } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import { RowActions, type RowAction } from "@/components/ui/row-actions"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { useRouter } from "next/navigation"
import { toast } from "@/lib/toast"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { relateProposalToInvoiceAction, transitionProposalAction } from "./actions"
import type { ProposalStatus, ProposalTransition } from "@/lib/services/billing/proposal-rules"

/**
 * Acciones disponibles sobre una propuesta.
 *
 * Los botones se muestran según estado y permiso, pero eso es solo comodidad: la
 * autorización real y la máquina de estados viven en el servidor. Un usuario que
 * llame la acción sin el permiso correcto recibe un rechazo, no un cambio.
 *
 * Observar y rechazar exigen motivo — sin él, quien preparó la propuesta no sabe
 * qué corregir.
 */

/** La acción que el estado de la fila pide: es la única que va a la vista. */
const PRIMARY_TRANSITION: Partial<Record<ProposalStatus, ProposalTransition>> = {
  draft: "submit",
  observed: "submit",
  in_review: "approve",
  approved: "mark_ready",
  ready: "mark_ready",
  rejected: "reopen",
}

export function ProposalActions({
  proposalId,
  code,
  status,
  hasMissingDocuments,
  canCreate,
  canReview,
  canApprove,
  canLink,
  invoiceOptions,
}: {
  proposalId: string
  code: string
  status: ProposalStatus
  hasMissingDocuments: boolean
  canCreate: boolean
  canReview: boolean
  canApprove: boolean
  canLink: boolean
  invoiceOptions: { id: string; label: string }[]
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [reasonFor, setReasonFor] = useState<ProposalTransition | null>(null)
  const [linking, setLinking] = useState(false)
  // ConfirmDialog en vez de confirm() nativo: mismo texto, pero estilizado,
  // accesible y probable en tests.
  const [confirming, setConfirming] = useState<{ transition: ProposalTransition; message: string } | null>(null)

  function run(transition: ProposalTransition, reason?: string) {
    startTransition(async () => {
      const result = await transitionProposalAction({ proposalId, transition, reason: reason ?? null })
      if (result.ok) {
        toast.success(result.message)
        setReasonFor(null)
        router.refresh()
      } else {
        toast.error(result.message)
      }
    })
  }

  // `danger`: las salidas del flujo (rechazar, anular) no pueden leerse igual
  // que "Aprobar" — mismo peso visual invitaba al click equivocado
  // (UI/UX 2026-08-05, M5).
  const actions: { transition: ProposalTransition; label: string; show: boolean; confirm?: string; danger?: boolean }[] = [
    { transition: "submit",     label: "Enviar a revisión", show: canCreate && (status === "draft" || status === "observed") },
    { transition: "observe",    label: "Observar",          show: canReview && status === "in_review" },
    { transition: "approve",    label: "Aprobar",           show: canApprove && status === "in_review" },
    { transition: "reject",     label: "Rechazar",          show: canApprove && status === "in_review", danger: true },
    { transition: "mark_ready", label: "Marcar lista",      show: canApprove && status === "approved" },
    { transition: "reopen",     label: "Reabrir",           show: canCreate && (status === "observed" || status === "rejected") },
    {
      transition: "cancel",
      label: "Anular",
      show: canCreate && ["draft", "observed", "in_review", "approved", "ready"].includes(status),
      confirm: `¿Anular la propuesta ${code}? Queda registrada como anulada, no se borra.`,
      danger: true,
    },
  ]

  function select(action: { transition: ProposalTransition; confirm?: string }) {
    if (action.transition === "observe" || action.transition === "reject") {
      setReasonFor(action.transition)
      return
    }
    if (action.confirm) {
      setConfirming({ transition: action.transition, message: action.confirm })
      return
    }
    run(action.transition)
  }

  const visible = actions.filter((action) => action.show)
  const canRelate = canLink && (status === "approved" || status === "ready")

  if (visible.length === 0 && !canRelate) {
    return <span className="text-xs text-[var(--color-text-subtle)]">Sin acciones disponibles</span>
  }

  // TB4: una sola acción contextual a la vista —la que el estado de la fila
  // pide— y el resto, incluidas las destructivas, en el menú.
  const primary =
    visible.find((action) => action.transition === PRIMARY_TRANSITION[status] && !action.danger) ??
    visible.find((action) => !action.danger)
  const rest: RowAction[] = visible
    .filter((action) => action !== primary)
    .map((action) => ({
      label: action.label,
      tone: action.danger ? "danger" : "default",
      disabled: isPending || (action.transition === "mark_ready" && hasMissingDocuments),
      onSelect: () => select(action),
    }))
  if (canRelate) {
    rest.push({
      label: "Relacionar con factura",
      disabled: isPending || invoiceOptions.length === 0,
      onSelect: () => setLinking(true),
    })
  }

  return (
    <>
      <div className="flex items-center gap-1">
        {primary && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="text-base"
            disabled={isPending || (primary.transition === "mark_ready" && hasMissingDocuments)}
            title={
              primary.transition === "mark_ready" && hasMissingDocuments
                ? "Hay documentos faltantes declarados: complétalos antes de marcarla lista"
                : undefined
            }
            aria-label={`${primary.label} ${code}`}
            onClick={() => select(primary)}
          >
            {primary.label}
          </Button>
        )}
        <RowActions label={code} actions={rest} inlineLimit={primary ? 0 : 1} />
      </div>

      {/* ── Motivo de observación o rechazo ──────────────────────────────── */}
      <Dialog open={reasonFor !== null} onOpenChange={(open) => !open && setReasonFor(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {reasonFor === "reject" ? `Rechazar ${code}` : `Observar ${code}`}
            </DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3"
            action={(formData) => {
              const reason = String(formData.get("reason") ?? "").trim()
              if (!reason) {
                toast.error("Indica el motivo")
                return
              }
              run(reasonFor!, reason)
            }}
          >
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                Motivo {reasonFor === "reject" ? "del rechazo" : "de la observación"}
              </span>
              <Textarea name="reason" rows={3} required maxLength={1000} className="min-h-0" />
            </label>
            <button type="submit" disabled={isPending} className={cn(buttonVariants(), "w-full")}>
              {isPending ? "Guardando…" : "Confirmar"}
            </button>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Relacionar con una factura emitida ───────────────────────────── */}
      <Dialog open={linking} onOpenChange={setLinking}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Relacionar {code} con una factura</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3"
            action={(formData) => {
              const invoiceId = String(formData.get("invoiceId") ?? "")
              if (!invoiceId) {
                toast.error("Selecciona una factura")
                return
              }
              startTransition(async () => {
                const result = await relateProposalToInvoiceAction({ proposalId, invoiceId })
                if (result.ok) {
                  toast.success(result.message)
                  setLinking(false)
                  router.refresh()
                } else {
                  toast.error(result.message)
                }
              })
            }}
          >
            <p className="text-xs text-[var(--color-text-muted)]">
              Al relacionarla, la factura queda atribuida al cliente, contrato, faena y período de la propuesta, y la
              propuesta pasa a “relacionada con factura”. Si los montos difieren, se informa la diferencia.
            </p>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">Factura emitida</span>
              <OptionSelect
                name="invoiceId"
                options={invoiceOptions.map((invoice) => ({ value: invoice.id, label: invoice.label }))}
                aria-label="Factura emitida"
              />
            </label>
            <button type="submit" disabled={isPending} className={cn(buttonVariants(), "w-full")}>
              {isPending ? "Relacionando…" : "Relacionar"}
            </button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Confirmar acción"
        description={confirming?.message ?? ""}
        confirmLabel="Confirmar"
        variant="warning"
        onConfirm={() => {
          if (!confirming) return
          run(confirming.transition)
          setConfirming(null)
        }}
      />
    </>
  )
}

