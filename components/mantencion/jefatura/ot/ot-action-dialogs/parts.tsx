"use client"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DialogFooter } from "@/components/ui/dialog"

export function DiscardConfirm({ open, onCancel, onDiscard }: { open: boolean; onCancel: () => void; onDiscard: () => void }) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!next) onCancel() }}
      title="¿Descartar los cambios?"
      description="Lo que escribiste se pierde."
      confirmLabel="Descartar"
      cancelLabel="Seguir editando"
      variant="destructive"
      onConfirm={onDiscard}
    />
  )
}

function ErrorLine({ message }: { message: string }) {
  if (!message) return null
  return <p role="alert" className="mt-2 text-sm text-[var(--color-danger-ink)]">{message}</p>
}

function Footer({ pending, onCancel, submitLabel, disabled }: { pending: boolean; onCancel: () => void; submitLabel: string; disabled?: boolean }) {
  return (
    <DialogFooter>
      <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>Cancelar</Button>
      <Button type="submit" loading={pending} disabled={disabled}>{submitLabel}</Button>
    </DialogFooter>
  )
}

export { ErrorLine, Footer }
