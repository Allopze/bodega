"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { isStaleNoteMessage } from "./parts-notes-format"

/**
 * Diálogo de una acción de la nota que pide un motivo escrito (rechazar una línea, anular una nota, liberar una reserva,
 * conciliar «sin movimiento»): queda en el historial. Es el `ConfirmDialog` del repo con el umbral único del motivo
 * (`REASON_MIN_LENGTH`, UI-NP-30): no hay un segundo diálogo de motivo. Se monta sólo mientras está abierto, así el motivo no
 * sobrevive a la acción anterior. El error del servidor queda dentro, con lo escrito; el éxito avisa con un toast, cierra y
 * refresca la página; un dato ya no vigente (`stale`) refresca la página sin cerrar, para que se vea lo que hay (UI-NP-32).
 *
 * `extra` es un campo propio de la acción (p. ej. la cantidad a liberar). Si `extraValid` es falso, el botón de confirmar
 * queda deshabilitado (`confirmDisabled`) y, si aun así se llega a confirmar, `extraError` queda dentro del diálogo sin llamar a
 * la acción.
 * `returnFocusRef` es el disparador: al cerrar, el foco vuelve ahí (UI-TRV-17).
 */
export function NoteReasonDialog({
  onOpenChange, title, description, label = "Motivo", submitLabel, destructive = false, extra, extraValid = true, extraError,
  action, successMessage, returnFocusRef,
}: {
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  label?: string
  submitLabel: string
  destructive?: boolean
  extra?: React.ReactNode
  /** `false` impide la acción hasta que el campo extra sea válido. */
  extraValid?: boolean
  /** El aviso que se muestra al confirmar con el campo extra no válido. */
  extraError?: string
  /** Llama a la acción de servidor con el motivo ya recortado. */
  action: (reason: string) => Promise<OperationResult>
  successMessage: string
  /** Adonde vuelve el foco al cerrar: el botón que abrió el diálogo. */
  returnFocusRef?: React.RefObject<HTMLElement | null>
}) {
  const router = useRouter()
  const op = useOperation()

  function confirm(reason: string) {
    if (!extraValid) {
      op.setMessage(extraError ?? "Revisa el campo antes de confirmar.", "error")
      return
    }
    op.run(
      () => action(reason),
      (result) => {
        toast.success(result.message ?? successMessage)
        onOpenChange(false)
        router.refresh()
      },
      (result) => {
        // Otra persona resolvió la línea antes: la página se refresca para mostrar el estado vigente (la acción lo marca `stale`).
        if ((result as OperationResult & { stale?: boolean }).stale === true || isStaleNoteMessage(result.message)) router.refresh()
      },
    )
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}
      title={title}
      description={description}
      confirmLabel={submitLabel}
      variant={destructive ? "destructive" : "default"}
      onConfirm={confirm}
      reasonLabel={label}
      confirmDisabled={!extraValid}
      loading={op.pending}
      error={op.message || undefined}
      returnFocusRef={returnFocusRef}
    >
      {extra}
    </ConfirmDialog>
  )
}
