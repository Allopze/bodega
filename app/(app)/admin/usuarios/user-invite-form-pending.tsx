"use client"

import { Envelope } from "@phosphor-icons/react"
import { SheetHeader, SheetBody, SheetFooter, SheetTitle, SheetDescription, SheetCloseButton } from "@/components/admin/sheet"
import { Button } from "@/components/ui/button"
import { CopyButton } from "@/components/ui/copy-button"
import type { PendingInvite } from "./user-invite-form.types"

interface PendingInvitePanelProps {
  pending: PendingInvite
  onCreateAnother: () => void
  onClose: () => void
}

export function PendingInvitePanel({ pending, onCreateAnother, onClose }: PendingInvitePanelProps) {
  return (
    <>
      <SheetHeader>
        <div>
          <SheetTitle>Invitación pendiente</SheetTitle>
          <SheetDescription>
            SMTP no está configurado. Comparte este enlace con {pending.email || "el destinatario"} por un canal seguro.
          </SheetDescription>
        </div>
        <SheetCloseButton onClick={() => { onCreateAnother(); onClose() }} />
      </SheetHeader>

      <SheetBody>
        <div
          role="status"
          aria-live="polite"
          className="rounded-(--radius) border border-(--color-warning-line) bg-(--color-warning-tint) p-4"
        >
          <div className="flex items-start gap-2">
            <Envelope size={16} weight="bold" className="mt-0.5 text-(--color-warning-ink)" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-(--color-text)">
                Enlace de registro
              </p>
              <p className="mt-1 text-xs text-(--color-text-muted)">
                Caduca automáticamente. No lo pegues en canales públicos.
              </p>
              <div className="mt-3 flex items-stretch gap-2">
                <code className="flex-1 break-all rounded-(--radius-sm) border border-(--color-border) bg-surface px-2 py-1.5 text-xs font-mono text-(--color-text)">
                  {pending.inviteUrl}
                </code>
                <CopyButton value={pending.inviteUrl} aria-label="Copiar enlace al portapapeles" />
              </div>
            </div>
          </div>
        </div>
      </SheetBody>

      <SheetFooter>
        <Button
          type="button"
          variant="primary"
          onClick={() => { onCreateAnother() }}
        >
          Crear otra invitación
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
        >
          Cerrar
        </Button>
      </SheetFooter>
    </>
  )
}
