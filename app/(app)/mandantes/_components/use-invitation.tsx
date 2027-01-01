"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { resendInvitationAction } from "../actions"
import { InviteLink } from "./invite-link"

export interface Invited { userId: string; name: string }

/**
 * Manda otra vez la invitación de alguien. Si el correo no sale, `linkDialog` entrega el enlace para mandarlo a mano.
 * Va en la tabla y no en la fila: al reenviarla, la fila deja de tener el botón y se llevaría la ventana con el enlace.
 */
export function useInvitation(onCloseAutoFocus?: (event: Event) => void) {
  const { pending, run } = useOperation()
  const [target, setTarget] = React.useState<string | null>(null)
  // `open` aparte: mientras la ventana se cierra, el nombre y el enlace siguen ahí.
  const [link, setLink] = React.useState({ name: "", url: "", open: false })

  const invite = (person: Invited, action: (userId: string) => Promise<OperationResult> = resendInvitationAction) => {
    setTarget(person.userId)
    run(() => action(person.userId), (result) => {
      // La ventana ya dice que el correo no salió: un aviso de éxito al lado lo contradice.
      if (typeof result.data?.inviteUrl === "string") setLink({ name: person.name, url: result.data.inviteUrl, open: true })
      else toast.success(result.message ?? "Invitación enviada")
    }, (result) => toast.error(result.message ?? "No se pudo reenviar la invitación"))
  }
  const close = () => setLink((current) => ({ ...current, open: false }))
  const linkDialog = (
    <Dialog open={link.open} onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Invitación de {link.name}</DialogTitle>
          <DialogDescription>El enlace vence en 14 días.</DialogDescription>
        </DialogHeader>
        <InviteLink url={link.url} />
        <DialogFooter><Button onClick={close}>Listo</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
  /** `sendingTo`: a quién se le está mandando ahora. */
  return { invite, sendingTo: pending ? target : null, linkDialog }
}
