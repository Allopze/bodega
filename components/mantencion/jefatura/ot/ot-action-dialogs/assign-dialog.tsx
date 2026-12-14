"use client"

import * as React from "react"
import { assignWorkOrderAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { MechanicPicker, type MechanicOption } from "./mechanic-picker"
import { type DialogProps, useFrozenBase, useOtAction } from "./use-ot-action"
import { ErrorLine, Footer } from "./parts"

// ── Asignar / reasignar ──────────────────────────────────────────────────────

/**
 * Cómo le llega la orden a quien se asigna (AV-7, F9): un aviso y un correo; la orden la ve en su app al abrirla. Sólo quien tiene la
 * app conectada la ve ahí: el selector lo dice por cada persona («Sin app conectada», «App conectada · última conexión hace 3 días»).
 */
const HOW_IT_ARRIVES = "Le llega un aviso y un correo, y la ve en la app al abrirla."

/** Qué dice el diálogo según haya o no alguien de la faena del equipo (la lista ya los pone primero). */
export function assignDescription(worksite: { id: string; name: string } | null | undefined, mechanics: readonly MechanicOption[]): string {
  if (!worksite || !mechanics.some((mechanic) => mechanic.worksiteIds)) return `Puedes asignarla a un mecánico de cualquier faena. ${HOW_IT_ARRIVES}`
  const anyNear = mechanics.some((mechanic) => mechanic.worksiteIds?.includes(worksite.id))
  return anyNear
    ? `El equipo está en ${worksite.name}: primero va su gente. También puedes elegir a alguien de otra faena. ${HOW_IT_ARRIVES}`
    : `El equipo está en ${worksite.name} y nadie de esa faena recibe órdenes: elige a alguien de otra. ${HOW_IT_ARRIVES}`
}

export function AssignDialog({
  open, onOpenChange, base, folio, mechanics, currentUserId, worksite, onAssigned, onCloseAutoFocus,
}: DialogProps & {
  mechanics: MechanicOption[]
  currentUserId: string | null
  /** Faena actual del equipo: sus mecánicos van primero. Sin ella, la lista de siempre. */
  worksite?: { id: string; name: string } | null
  /** Tras asignar (antes de refrescar): la lista elige adónde va el foco cuando la fila desaparece. */
  onAssigned?: () => void
  onCloseAutoFocus?: (event: Event) => void
}) {
  const frozen = useFrozenBase(base)
  const [mechanicId, setMechanicId] = React.useState("")
  const op = useOtAction(() => {
    onAssigned?.()
    onOpenChange(false)
  })
  const reassigning = !!currentUserId
  const chosen = mechanics.find((mechanic) => mechanic.id === mechanicId)
  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!mechanicId) return
    const okMessage = chosen
      ? `${folio} ${reassigning ? "reasignada" : "asignada"} a ${chosen.name}`
      : reassigning ? "Mecánico reasignado" : "Mecánico asignado"
    op.run(() => assignWorkOrderAction({ ...frozen, assignedToUserId: mechanicId }), okMessage)
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{reassigning ? "Reasignar" : "Asignar"} {folio}</DialogTitle>
            <DialogDescription>{assignDescription(worksite, mechanics)}</DialogDescription>
          </DialogHeader>
          <MechanicPicker
            mechanics={mechanics}
            worksites={worksite ? [worksite] : []}
            value={mechanicId}
            onChange={setMechanicId}
            currentUserId={currentUserId}
            disabled={op.pending}
          />
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel={reassigning ? "Reasignar" : "Asignar"} disabled={!mechanicId || mechanicId === currentUserId} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
