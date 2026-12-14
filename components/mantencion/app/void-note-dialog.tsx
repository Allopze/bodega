"use client"

import { useId, useState } from "react"
import { voidOwnNoteSchema } from "@/lib/mantencion/contracts"
import { VOID_NOTE_OFFLINE_MESSAGE, voidOwnNote } from "@/lib/mantencion/client/note-void"
import { useAppActions, useAppData } from "./app-context"
import { ConfirmDialog } from "./dialog"
import { FieldError, Label } from "./ui"

/**
 * «Anular el pedido» (MEC-COR-4): el mecánico retira su pedido de repuestos mientras siga «Enviada», con su motivo. Es lo que se hace
 * con un pedido duplicado o equivocado: nadie lo aceptó todavía, así que no hace falta pedirle nada a la jefatura. Necesita señal (no
 * se deja pendiente: depende del estado de la nota ahora) y no se puede deshacer; si ya la aceptaron, el servidor lo dice y queda
 * «Pedir corrección». El foco parte en «Conservar el pedido», el botón que no destruye nada.
 */
export function VoidNoteDialog({ noteId, code, onClose }: { noteId: string; code: string; onClose: () => void }) {
  const { account, online } = useAppData()
  const { toast } = useAppActions()
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const reasonId = useId()
  const errorId = useId()

  const submit = async () => {
    if (busy) return
    const parsed = voidOwnNoteSchema.safeParse({ noteId, reason })
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Cuenta por qué lo anulas."); return }
    setError(undefined)
    setBusy(true)
    const outcome = await voidOwnNote(account.userId, parsed.data)
    if (!outcome.ok) { setError(outcome.message); setBusy(false); return }
    toast(`Anulaste el pedido ${code}.`)
    onClose()
  }

  return (
    <ConfirmDialog
      title={`Anular el pedido ${code}`}
      confirmLabel="Anular el pedido"
      cancelLabel="Conservar el pedido"
      danger
      busy={busy || !online}
      onCancel={onClose}
      onConfirm={() => { void submit() }}
    >
      <p>Se retira antes de que alguien lo acepte y tu jefatura ve el motivo. No se puede deshacer: si lo necesitas, pides de nuevo.</p>
      {online ? null : <p className="hint">{VOID_NOTE_OFFLINE_MESSAGE}</p>}
      <Label htmlFor={reasonId}>¿Por qué lo anulas?</Label>
      <textarea
        id={reasonId}
        className={error ? "inp bad" : "inp"}
        rows={3}
        value={reason}
        placeholder="Ej: lo pedí dos veces por error"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => { setReason(event.target.value); setError(undefined) }}
      />
      <FieldError message={error} id={errorId} />
    </ConfirmDialog>
  )
}
