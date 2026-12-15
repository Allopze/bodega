"use client"

import * as React from "react"
import {
  Dialog, DialogContent, DialogHeader, DialogFooter,
  DialogTitle, DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { isValidReason, REASON_MAX_LENGTH, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: "destructive" | "warning" | "default"
  /**
   * Recibe el motivo escrito cuando el diálogo lo pide; vacío cuando no.
   */
  onConfirm: (reason: string) => void
  /**
   * Contenido propio entre la descripción y el motivo: la consecuencia concreta
   * de la acción, que el texto fijo de `description` no puede decir.
   */
  children?: React.ReactNode
  loading?: boolean
  /**
   * Deshabilita el botón de confirmar aunque el motivo sea válido: un campo propio de `children` no lo está
   * (p. ej. una cantidad a liberar fuera de rango). Por defecto, no.
   */
  confirmDisabled?: boolean
  /**
   * Patrones P5 y P6 de la auditoría 2026-09-14: un acto irreversible se
   * explica. Cuando se pasa una etiqueta, el diálogo muestra el campo y no deja
   * confirmar hasta que el motivo alcanza el umbral único del repositorio
   * (`lib/validation/reason-thresholds.ts`).
   */
  reasonLabel?: string
  reasonPlaceholder?: string
  /**
   * Motivo por el que la acción falló. Se muestra dentro del diálogo, que
   * sigue abierto, como `role="alert"`: el resultado no se pierde en un toast
   * que desaparece mientras la persona decide qué hacer.
   */
  error?: string
  /**
   * A dónde vuelve el foco al cerrar. Abierto desde un ítem de menú, Radix lo
   * devolvía al ítem —que ya no existe— y caía al `body`; el disparador del
   * menú es el lugar natural.
   */
  returnFocusRef?: React.RefObject<HTMLElement | null>
  /**
   * Durante estos milisegundos desde que se abre, un toque FUERA del diálogo no lo cierra. Un doble toque sobre el botón
   * que lo abre dejaba el segundo toque caer sobre el fondo y el aviso aparecía y desaparecía sin que nadie lo leyera
   * (F100). Cancelar, la X y Escape siguen funcionando desde el primer instante. Por defecto no hay guarda.
   */
  outsideTapGuardMs?: number
}

const variantConfig = {
  destructive: { buttonVariant: "destructive" as const },
  warning:     { buttonVariant: "signal" as const },
  default:     { buttonVariant: "primary" as const },
}

/**
 * Reusable confirmation dialog for destructive or important actions.
 *
 * Replaces the ~6 inline confirmation dialogs scattered across pages.
 * Usage:
 *   <ConfirmDialog
 *     open={open}
 *     onOpenChange={setOpen}
 *     title="Cancelar solicitud"
 *     description="Esta acción no se puede deshacer."
 *     variant="destructive"
 *     onConfirm={handleCancel}
 *   />
 */
const ConfirmDialogInner = React.memo(function ConfirmDialogInner({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "default",
  onConfirm,
  children,
  loading = false,
  confirmDisabled = false,
  reasonLabel,
  reasonPlaceholder,
  error,
  returnFocusRef,
  outsideTapGuardMs,
}: ConfirmDialogProps) {
  const config = variantConfig[variant]
  const [reason, setReason] = React.useState("")

  // El campo se vacía al cerrar: reabrir no debe heredar el motivo de un acto
  // anterior, que es justo el modo de que alguien confirme algo con la
  // explicación equivocada.
  React.useEffect(() => { if (!open) setReason("") }, [open])

  // Hora de apertura, para la guarda de toques fuera (`outsideTapGuardMs`).
  const openedAtRef = React.useRef(0)
  React.useEffect(() => { if (open) openedAtRef.current = performance.now() }, [open])

  const reasonOk = !reasonLabel || isValidReason(reason)
  const reasonId = React.useId()

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!loading) onOpenChange(next) }}>
      <DialogContent
        onCloseAutoFocus={returnFocusRef ? (event) => { event.preventDefault(); returnFocusRef.current?.focus() } : undefined}
        onPointerDownOutside={outsideTapGuardMs
          ? (event) => { if (performance.now() - openedAtRef.current < outsideTapGuardMs) event.preventDefault() }
          : undefined}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && (
            <DialogDescription>{description}</DialogDescription>
          )}
        </DialogHeader>
        {children}
        {reasonLabel && (
          <div className="px-1 pb-2">
            <Field
              label={reasonLabel}
              htmlFor={reasonId}
              helper={`Mínimo ${REASON_MIN_LENGTH} caracteres.`}
            >
              <Textarea
                id={reasonId}
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={reasonPlaceholder}
                maxLength={REASON_MAX_LENGTH}
              />
            </Field>
          </div>
        )}
        {error && <p role="alert" className="px-1 pb-2 text-sm text-[var(--color-danger-ink)]">{error}</p>}
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={config.buttonVariant}
            onClick={() => onConfirm(reason.trim())}
            loading={loading}
            disabled={!reasonOk || confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
})

export const ConfirmDialog = ConfirmDialogInner
