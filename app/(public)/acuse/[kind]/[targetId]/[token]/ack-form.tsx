"use client"


import { useFormAction } from "@/lib/hooks/use-form-action"
import { Button } from "@/components/ui/button"
import { submitPublicAcknowledgement, type PublicAckState } from "../../../actions"

const INITIAL: PublicAckState = { ok: false, message: "" }

/**
 * F87: qué pasa después de acusar. Antes la persona leía «No hace falta hacer nada más» y no sabía si el trabajo ya
 * podía empezar: no puede hasta que Prevención habilite el permiso.
 */
export const ACK_DONE_TEXT =
  "Acuse registrado. Falta que toda la cuadrilla acuse y que Prevención habilite el permiso: no empieces el trabajo hasta que tu supervisor te diga que está vigente."

/**
 * CAP-002 / PER-002: el formulario no pide identidad porque la identidad la
 * lleva el propio enlace — el token abre exactamente una asistencia o un
 * integrante de cuadrilla, nunca "el acuse de quien sea".
 */
export function PublicAcknowledgementForm({
  kind,
  targetId,
  token,
  alreadyAcknowledgedAt,
  eligible,
  ineligibleReason,
}: {
  kind: "permiso"
  targetId: string
  token: string
  alreadyAcknowledgedAt: string | null
  eligible: boolean
  ineligibleReason: string | null
}) {
  const [state, action, pending] = useFormAction(submitPublicAcknowledgement, { initialState: INITIAL })
  if (alreadyAcknowledgedAt || state.ok) {
    return (
      <p className="mt-3 text-sm font-medium text-[var(--color-success)]">
        {ACK_DONE_TEXT}
      </p>
    )
  }
  if (!eligible) {
    return <p className="mt-3 text-sm text-(--color-text-muted)">{ineligibleReason}</p>
  }
  return (
    <form action={action} className="mt-3 grid gap-2">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="targetId" value={targetId} />
      <input type="hidden" name="token" value={token} />
      <p className="text-sm text-(--color-text-muted)">
        Léelo antes de confirmar: declaras haber recibido el AST, los peligros y los controles de este permiso.
      </p>
      <Button type="submit" disabled={pending}>
        {pending ? "Registrando…" : "Confirmo que lo leí"}
      </Button>
      {state.message && !state.ok && (
        <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{state.message}</p>
      )}
    </form>
  )
}
