"use client"

import { useFormStatus } from "react-dom"
import { Button, type ButtonProps } from "@/components/ui/button"

interface SubmitButtonProps extends Omit<ButtonProps, "type"> {
  label:        string
  loadingLabel?: string
  /**
   * Estado de envío explícito. `useFormStatus` sólo lo ve en un `<form action>`; un formulario
   * que envía por `onSubmit` (para que React no le vacíe los campos al rechazarse) lo pasa aquí.
   */
  pending?:     boolean
  /**
   * «✓ Guardado» tras un éxito (`done={op.justSucceeded}` de `useOperation`): para el formulario
   * que deja a la persona en la misma vista. Heredan `done`/`doneLabel` de `Button`; se declaran
   * aquí para que quede dicho que `SubmitButton` los pasa. `pending` gana sobre `done`.
   */
  done?:        boolean
  doneLabel?:   string
}

/**
 * A submit button that automatically shows a loading state while
 * the parent Server Action is pending (reads useFormStatus, or `pending` when given).
 */
export function SubmitButton({ label, loadingLabel, children, disabled, pending: pendingProp, done, doneLabel, ...props }: SubmitButtonProps) {
  const status = useFormStatus()
  const pending = pendingProp ?? status.pending
  return (
    <Button type="submit" loading={pending} disabled={pending || disabled} done={done} doneLabel={doneLabel} {...props}>
      {children}
      {pending && loadingLabel ? loadingLabel : label}
    </Button>
  )
}
