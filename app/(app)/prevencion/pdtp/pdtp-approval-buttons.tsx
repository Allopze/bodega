"use client"

import * as React from "react"
import { MONTH_LABELS } from "@/lib/utils"
import { PDTP_REASON_MIN_LENGTH } from "@/lib/prevention/pdtp"
import { approvePdtpExecutionAction, rejectPdtpExecutionAction } from "./actions"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

/* PREV-I14: "M7S2" era un código interno. La etiqueta dice el mes y la semana. */
function periodShort(exec: { month: number; week: number }): string {
  return `${MONTH_LABELS[exec.month - 1]} · sem. ${exec.week}`
}
function periodLabel(exec: { month: number; week: number }): string {
  return `${MONTH_LABELS[exec.month - 1]} semana ${exec.week}`
}

type PendingApproval = {
  id: string
  activityId: string
  month: number
  week: number
  /** PRV-02: llegó de otro módulo sin evidencia verificada; aprobarla pide motivo. */
  needsApprovalReason?: boolean
  /** Quien registró la ejecución: no puede aprobarla (segregación). */
  executedByUserId?: string | null
  /** `integration`: llegó de otro módulo, aunque lleve el autor del hecho de origen. */
  origin?: string
  /** Manual y sin respaldo: el servidor no la aprueba, así que sólo se ofrece rechazarla. */
  lacksEvidence?: boolean
}

/** A quién le llega el rechazo, igual que lo decide `notifyPdtpExecutionRejected`. Lo propio no llega aquí: no ofrece rechazar. */
function rejectionNotice(exec: PendingApproval): string {
  if (exec.origin === "integration") return "Llegó desde otro módulo: no se avisa a nadie y el motivo queda en su historial."
  if (!exec.executedByUserId) return "No consta quién la registró: no se avisa a nadie y el motivo queda en su historial."
  return "Quien la registró recibe un aviso con el motivo y puede corregirla y enviarla de nuevo."
}

export function PdtpApprovalButtons({
  activityId,
  pendingApprovals,
  currentUserId,
  context,
  layout = "chips",
}: {
  activityId: string
  pendingApprovals: PendingApproval[]
  currentUserId?: string
  /** Actividad (y faena, si la lista mezcla varias): decenas de botones comparten mes y semana. */
  context?: string
  /** `row`: la semana ya está escrita al lado, así que los botones dicen sólo qué hacen. */
  layout?: "chips" | "row"
}) {
  const [pendingId, setPendingId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [rejectingId, setRejectingId] = React.useState<string | null>(null)
  const [reason, setReason] = React.useState("")
  const [submittingReject, setSubmittingReject] = React.useState(false)
  const [approvingWithReason, setApprovingWithReason] = React.useState<PendingApproval | null>(null)
  const [approvalReason, setApprovalReason] = React.useState("")
  const pending = pendingApprovals.filter((e) => e.activityId === activityId)
  if (pending.length === 0) return null

  const suffix = context ? `, ${context}` : ""
  const rejecting = pending.find((exec) => exec.id === rejectingId)

  async function approve(exec: PendingApproval, reasonText?: string) {
    setPendingId(exec.id)
    setError(null)
    try {
      const { toast } = await import("@/lib/toast")
      const result = await approvePdtpExecutionAction(exec.id, reasonText)
      if (!result.ok) {
        setError(result.message ?? "Error al aprobar la ejecución.")
        toast.error(result.message ?? "Error al aprobar la ejecución.")
      } else {
        toast.success(`Ejecución de ${periodLabel(exec)} aprobada.`)
        setApprovingWithReason(null)
        setApprovalReason("")
      }
    } finally {
      setPendingId(null)
    }
  }

  async function handleReject() {
    if (!rejectingId || !reason.trim()) return
    setSubmittingReject(true)
    setError(null)
    try {
      const { toast } = await import("@/lib/toast")
      const result = await rejectPdtpExecutionAction(rejectingId, reason)
      if (!result.ok) {
        setError(result.message ?? "Error al rechazar la ejecución.")
        toast.error(result.message ?? "Error al rechazar la ejecución.")
      } else {
        toast.success(rejecting?.origin === "integration" || !rejecting?.executedByUserId ? "Ejecución rechazada." : "Ejecución rechazada y devuelta a quien la registró.")
        setRejectingId(null)
        setReason("")
      }
    } finally {
      setSubmittingReject(false)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-1">
        {pending.map((exec) => (
          exec.executedByUserId && exec.executedByUserId === currentUserId ? (
            <span
              key={exec.id}
              className="rounded border border-dashed border-[var(--color-border)] px-2 py-1 text-xs text-[var(--color-text-muted)]"
            >
              {layout === "row" ? "La registraste tú: la aprueba otra persona" : `${periodShort(exec)}: la registraste tú, la aprueba otra persona`}
            </span>
          ) : (
          <React.Fragment key={exec.id}>
            {exec.lacksEvidence ? null : <form
              action={async () => {
                if (exec.needsApprovalReason) {
                  setApprovingWithReason(exec)
                  setApprovalReason("")
                  return
                }
                await approve(exec)
              }}
            >
              <button
                type="submit"
                aria-label={`Aprobar ejecución ${periodLabel(exec)}${suffix}`}
                disabled={pendingId === exec.id || rejectingId !== null}
                className="rounded border border-[var(--color-border)] px-2 py-1 text-xs hover:bg-[var(--color-surface-2)] disabled:opacity-50 pointer-coarse:min-h-11"
              >
                {pendingId === exec.id ? "Aprobando…" : layout === "row" ? "✓ Aprobar" : `✓ ${periodShort(exec)}`}
              </button>
            </form>}
            <button
              type="button"
              aria-label={`Rechazar ejecución ${periodLabel(exec)}${suffix}`}
              disabled={pendingId === exec.id || rejectingId !== null}
              onClick={() => {
                setRejectingId(exec.id)
                setReason("")
                setError(null)
              }}
              className="rounded border border-[var(--color-danger-line)] px-2 py-1 text-xs text-[var(--color-danger)] hover:bg-[var(--color-danger-tint)] disabled:opacity-50 pointer-coarse:min-h-11"
            >
              {layout === "row" ? "✗ Rechazar" : `✗ ${periodShort(exec)}`}
            </button>
          </React.Fragment>
          )
        ))}
      </div>

      <Dialog open={rejectingId !== null} onOpenChange={(open) => { if (!open) { setRejectingId(null); setReason("") } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rechazar ejecución</DialogTitle>
            <DialogDescription>
              {rejecting ? `${periodLabel(rejecting)}${suffix}. ${rejectionNotice(rejecting)}` : ""}
            </DialogDescription>
          </DialogHeader>
          <Field label="Motivo del rechazo" htmlFor={`reject-${activityId}`} required helper={`Al menos ${PDTP_REASON_MIN_LENGTH} caracteres. Di qué falta o qué hay que cambiar.`}>
            <Textarea id={`reject-${activityId}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={4} maxLength={1000} />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => { setRejectingId(null); setReason("") }}
              disabled={submittingReject}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleReject}
              disabled={submittingReject || reason.trim().length < PDTP_REASON_MIN_LENGTH}
            >
              {submittingReject ? "Rechazando…" : rejecting?.origin === "integration" ? "Rechazar" : "Rechazar y devolver"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={approvingWithReason !== null} onOpenChange={(open) => { if (!open) { setApprovingWithReason(null); setApprovalReason("") } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Aprobar sin evidencia verificada</DialogTitle>
            <DialogDescription>
              Esta ejecución llegó desde su módulo de origen sin un archivo que la plataforma pueda verificar. Si la apruebas, indica qué revisaste para darla por cumplida; el motivo queda en el historial del programa.
            </DialogDescription>
          </DialogHeader>
          <Field label="Motivo de la aprobación" htmlFor={`approve-${activityId}`} required helper={`Al menos ${PDTP_REASON_MIN_LENGTH} caracteres. Di qué revisaste.`}>
            <Textarea id={`approve-${activityId}`} value={approvalReason} onChange={(e) => setApprovalReason(e.target.value)} rows={4} maxLength={1000} />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => { setApprovingWithReason(null); setApprovalReason("") }}
              disabled={pendingId !== null}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => { if (approvingWithReason) void approve(approvingWithReason, approvalReason) }}
              disabled={pendingId !== null || approvalReason.trim().length < PDTP_REASON_MIN_LENGTH}
            >
              {pendingId !== null ? "Aprobando…" : "Aprobar con motivo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {error ? (
        <p className="text-xs text-[var(--color-danger)]" role="alert">{error}</p>
      ) : null}
    </div>
  )
}
