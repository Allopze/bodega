"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from "@/components/ui/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE } from "@/lib/form-state"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { invitePersonAction } from "../actions"
import { ClientField, type ClientChoice } from "./client-field"
import { InviteLink } from "./invite-link"

interface InviteSheetProps {
  clients: ClientChoice[]
  open: boolean
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

export function InviteSheet({ clients, open, onClose, onCloseAutoFocus }: InviteSheetProps) {
  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      {/* El formulario vive dentro del contenido: al cerrar se desmonta y no reaparece lo tecleado. */}
      <SheetContent onCloseAutoFocus={onCloseAutoFocus}><InviteForm clients={clients} onClose={onClose} /></SheetContent>
    </Sheet>
  )
}

/** Botón de la cabecera, con su formulario. */
export function InvitePerson({ clients }: { clients: ClientChoice[] }) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>Invitar al portal</Button>
      <InviteSheet clients={clients} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

function InviteForm({ clients, onClose }: { clients: ClientChoice[]; onClose: () => void }) {
  const only = clients.length === 1 ? clients[0]! : null
  const [clientId, setClientId] = React.useState(only?.id ?? "")
  const [inviteUrl, setInviteUrl] = React.useState<string | null>(null)
  const { pending, message, fieldErrors, run } = useOperation()
  const clientName = clients.find((client) => client.id === clientId)?.name ?? "su empresa"

  // `onSubmit` y no `action`: si el correo ya existe, lo escrito tiene que seguir ahí.
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    data.set("clientId", clientId)
    run(() => invitePersonAction(INITIAL_STATE, data), (result) => {
      if (typeof result.data?.inviteUrl === "string") { setInviteUrl(result.data.inviteUrl); return }
      toast.success(result.message ?? "Invitación enviada")
      onClose()
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <div>
          <SheetTitle>{only ? `Invitar a alguien de ${only.name}` : "Invitar al portal"}</SheetTitle>
          <SheetDescription>
            Verá los equipos de todos los contratos vigentes de {clientName} y los informes publicados. No puede entrar al resto de la plataforma.
          </SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>
      <SheetBody>
        {inviteUrl ? <InviteLink url={inviteUrl} /> : (
          <div className="flex flex-col gap-5">
            {message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{message}</p>}
            <ClientField clients={clients} value={clientId} onChange={setClientId} error={fieldErrors.clientId?.[0]} />
            <Field label="Nombre" required error={fieldErrors.name?.[0]}>
              <Input name="name" autoComplete="off" maxLength={100} />
            </Field>
            <Field label="Correo" required error={fieldErrors.email?.[0]} helper="El de su empresa. Ahí le llega el enlace para crear su contraseña.">
              <Input name="email" type="email" autoComplete="off" />
            </Field>
            <Field label="Cargo" error={fieldErrors.jobTitle?.[0]}>
              <Input name="jobTitle" autoComplete="off" maxLength={120} />
            </Field>
          </div>
        )}
      </SheetBody>
      <SheetFooter>
        {inviteUrl ? <Button type="button" onClick={onClose}>Listo</Button> : (
          <>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <SubmitButton label="Enviar invitación" loadingLabel="Enviando..." pending={pending} />
          </>
        )}
      </SheetFooter>
    </form>
  )
}
