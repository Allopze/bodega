"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Prohibit, Warning } from "@phosphor-icons/react"
import { toast } from "@/lib/toast"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { INITIAL_STATE } from "@/lib/form-state"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { SubmitButton } from "@/components/ui/submit-button"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog"
import type { ActionState } from "@/lib/validation/masters"
import { cn, formatCLP } from "@/lib/utils"
import { voidMaintenanceAction } from "./actions"

/**
 * Anula una mantención mal ingresada.
 *
 * A diferencia de anular una entrega, no hay stock ni estado del activo que
 * reponer: `createMaintenance` nunca toca `it_assets`. Anular solo saca la
 * fila de los agregados de costo (ranking por activo, gasto mensual, reporte
 * de costo de reparación); la mantención sigue visible, tachada, en la lista.
 * El motivo es obligatorio y del mismo mínimo que exige el CHECK de BD.
 */
export function VoidMaintenanceDialog({
  maintenanceId,
  assetCode,
  date,
  cost,
  triggerClassName,
  open: controlledOpen,
  onOpenChange,
}: {
  maintenanceId: string
  assetCode: string
  date: string
  cost: number
  /** Clases extra del disparador (p. ej. objetivo táctil de 44 px en móvil). */
  triggerClassName?: string
  /**
   * Modo controlado: la fila abre el diálogo desde un menú "Más" y no pinta su
   * propio botón. Sin estas props, el componente trae su disparador.
   */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [internalOpen, setInternalOpen] = React.useState(false)
  const controlled = controlledOpen !== undefined
  const open = controlled ? controlledOpen : internalOpen
  // Ref: el efecto de abajo no debe re-ejecutarse (y repetir toast + refresh)
  // porque el padre pase un `onOpenChange` con otra identidad.
  const onOpenChangeRef = React.useRef(onOpenChange)
  React.useEffect(() => { onOpenChangeRef.current = onOpenChange })
  const setOpen = React.useCallback((v: boolean) => {
    if (!controlled) setInternalOpen(v)
    onOpenChangeRef.current?.(v)
  }, [controlled])
  const close = React.useCallback(() => setOpen(false), [setOpen])

  return (
    <>
      {!controlled && <Button
        variant="ghost"
        size="sm"
        className={cn("gap-1 text-[var(--color-danger-ink)] hover:text-[var(--color-danger-ink)]", triggerClassName)}
        onClick={() => setOpen(true)}
        aria-label={`Anular mantención de ${assetCode}`}
      >
        <Prohibit size={12} aria-hidden />
        Anular
      </Button>}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Anular mantención de {assetCode}</DialogTitle>
            <DialogDescription>
              La mantención no se borra: queda marcada como anulada y deja de contar
              en el costo acumulado del equipo, en el gasto mensual y en el reporte
              de costo de reparación.
            </DialogDescription>
          </DialogHeader>

          {/* El formulario —y con él el estado de la acción— vive dentro del contenido, que Radix desmonta al
              cerrar: cada apertura parte sin el motivo ni el error de la vez anterior (revisión 2026-12-06). */}
          <VoidMaintenanceForm maintenanceId={maintenanceId} date={date} cost={cost} onDone={close} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function VoidMaintenanceForm({ maintenanceId, date, cost, onDone }: {
  maintenanceId: string
  date: string
  cost: number
  /** Estable (`useCallback`): el efecto de abajo no debe repetir toast + refresh por un cambio de identidad. */
  onDone: () => void
}) {
  const router = useRouter()
  const [state, action] = useFormAction<ActionState>(voidMaintenanceAction, {
    initialState: INITIAL_STATE,
    keep: ["reason"],
  })
  const kept = keptValues(state)

  React.useEffect(() => {
    if (state.ok && state.message) {
      toast.success(state.message)
      onDone()
      router.refresh()
    } else if (state.ok === false && state.message && state !== INITIAL_STATE) {
      toast.error(state.message)
    }
  }, [router, state, onDone])

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={maintenanceId} />

      <p className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text-muted)]">
        Registrada el <span className="font-medium text-[var(--color-text)]">{date}</span>, costo <span className="font-mono tabular-nums font-medium text-[var(--color-text)]">{formatCLP(cost)}</span>
      </p>

      <Field
        label="Motivo"
        htmlFor="voidMaintenanceReason"
        required
        helper="Mínimo 10 caracteres. Queda en la línea de tiempo del activo."
        error={state.fieldErrors?.reason?.[0]}
      >
        <Textarea
          id="voidMaintenanceReason"
          name="reason"
          rows={3}
          defaultValue={kept("reason")}
          placeholder="Ej: se registró en el equipo equivocado; la mantención real fue en TI-NB-0042"
          error={!!state.fieldErrors?.reason}
        />
      </Field>

      {state.ok === false && state.message && state !== INITIAL_STATE && (
        <p className="flex items-center gap-1.5 text-sm text-[var(--color-danger-ink)]" role="alert">
          <Warning size={15} aria-hidden /> {state.message}
        </p>
      )}

      <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-4">
        <Button type="button" variant="secondary" onClick={onDone}>Cancelar</Button>
        <SubmitButton label="Anular mantención" loadingLabel="Anulando…" variant="destructive" />
      </div>
    </form>
  )
}
