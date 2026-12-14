"use client"

import * as React from "react"
import { useFormAction, runFormAction } from "@/lib/hooks/use-form-action"
import { clearLocalFormDraft, readLocalFormDraft, writeLocalFormDraft } from "@/lib/pwa/local-form-draft"
import { formatDateTime } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { submitPublicAcknowledgement, type PublicAckState } from "../../../actions"

const INITIAL: PublicAckState = { ok: false, message: "" }

/** Cada cuánto reintenta un acuse pendiente mientras la página sigue abierta (además de al volver la red o la pestaña). */
export const ACK_RETRY_INTERVAL_MS = 30_000

/**
 * F87: qué pasa después de acusar. Antes la persona leía «No hace falta hacer nada más» y no sabía si el trabajo ya
 * podía empezar: no puede hasta que Prevención habilite el permiso.
 */
export const ACK_DONE_TEXT =
  "Acuse registrado. Falta que toda la cuadrilla acuse y que Prevención habilite el permiso: no empieces el trabajo hasta que tu supervisor te diga que está vigente."

const pendingKey = (targetId: string) => `acuse-pendiente:${targetId}`
/** Sin usuario (página pública) y en `localStorage`: la marca tiene que sobrevivir a cerrar la pestaña sin señal. */
const PENDING_SCOPE = { mode: "local", userId: null } as const

/**
 * CAP-002 / PER-002: el formulario no pide identidad porque la identidad la
 * lleva el propio enlace — el token abre exactamente una asistencia o un
 * integrante de cuadrilla, nunca "el acuse de quien sea".
 *
 * OFF-7 (D53): un acuse tocado sin señal VALE. Queda una marca `{targetId, queuedAt}` en el teléfono —SIN el token: el
 * enlace lo trae la propia página— y se reintenta solo al volver la red, al volver a la pestaña y cada 30 s. La hora
 * que queda registrada es la del servidor cuando llega; `queuedAt` solo le dice a la persona cuándo lo tocó. Si el primer
 * envío sí había llegado, el servidor contesta ok al reintento (`acknowledgePermitCrewByPublicToken`).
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
  /** Cuándo tocó «Confirmo» sin señal; `null` si no hay acuse pendiente. */
  const [queuedAt, setQueuedAt] = React.useState<string | null>(null)
  /** ¿Quedó guardada la marca en el teléfono? Si no, el reintento vale solo mientras la página siga abierta. */
  const [persisted, setPersisted] = React.useState(true)
  const [retrying, setRetrying] = React.useState(false)
  const [sentLate, setSentLate] = React.useState(false)
  const [retryError, setRetryError] = React.useState("")
  // La guarda va en una ref: dos disparadores seguidos (la red vuelve y la pestaña se muestra) no mandan dos veces.
  const inFlight = React.useRef(false)

  const clearPending = React.useCallback(() => {
    clearLocalFormDraft(pendingKey(targetId), PENDING_SCOPE.mode)
    setQueuedAt(null)
  }, [targetId])

  // La acción se despacha dentro de una transición (Next: «from an event handler or useEffect wrapped in startTransition»),
  // como cualquier acción que no sale de un <form>.
  const retry = React.useCallback(() => {
    if (inFlight.current) return
    inFlight.current = true
    setRetrying(true)
    React.startTransition(async () => {
      try {
        const formData = new FormData()
        formData.set("kind", kind)
        formData.set("targetId", targetId)
        formData.set("token", token)
        const result = await runFormAction(submitPublicAcknowledgement, INITIAL, formData)
        if (result.ok) {
          clearPending()
          setRetryError("")
          setSentLate(true)
        } else if (!result.offline) {
          // El servidor sí contestó y dijo que no (enlace vencido, permiso cerrado): reintentar solo repetiría el rechazo
          // y sumaría intentos fallidos al límite de tasa. Se vuelve al botón con el motivo.
          clearPending()
          setRetryError(result.message)
        }
        // Sin señal todavía: la marca sigue y el próximo disparador lo vuelve a intentar.
      } finally {
        inFlight.current = false
        setRetrying(false)
      }
    })
  }, [kind, targetId, token, clearPending])

  // Al montar: una marca de un toque anterior sin señal se reintenta de inmediato (la página ya cargó, hay señal). Si el
  // servidor ya tiene el acuse o el permiso ya no admite acuses, la marca sobra.
  React.useEffect(() => {
    const found = readLocalFormDraft(pendingKey(targetId), PENDING_SCOPE)
    if (!found) return
    if (alreadyAcknowledgedAt || !eligible) {
      clearLocalFormDraft(pendingKey(targetId), PENDING_SCOPE.mode)
      return
    }
    const touchedAt = found.values.queuedAt
    setQueuedAt(typeof touchedAt === "string" ? touchedAt : found.savedAt)
    retry()
  }, [targetId, alreadyAcknowledgedAt, eligible, retry])

  // Un envío manual que no llegó al servidor queda pendiente en vez de pedirle a la persona que insista.
  React.useEffect(() => {
    if (!state.offline) return
    const touchedAt = new Date().toISOString()
    setRetryError("")
    setPersisted(writeLocalFormDraft(pendingKey(targetId), PENDING_SCOPE, { targetId, queuedAt: touchedAt }, null))
    setQueuedAt(touchedAt)
  }, [state, targetId])

  // Mientras hay un acuse pendiente: al volver la red, al volver a la pestaña y cada 30 s.
  React.useEffect(() => {
    if (queuedAt === null) return
    const tryNow = () => { if (typeof navigator === "undefined" || navigator.onLine !== false) retry() }
    const onVisible = () => { if (document.visibilityState === "visible") tryNow() }
    const onOnline = () => retry()
    window.addEventListener("online", onOnline)
    document.addEventListener("visibilitychange", onVisible)
    const timer = window.setInterval(tryNow, ACK_RETRY_INTERVAL_MS)
    return () => {
      window.removeEventListener("online", onOnline)
      document.removeEventListener("visibilitychange", onVisible)
      window.clearInterval(timer)
    }
  }, [queuedAt, retry])

  if (alreadyAcknowledgedAt || state.ok || sentLate) {
    return (
      <p className="mt-3 text-sm font-medium text-[var(--color-success)]">
        {ACK_DONE_TEXT}
      </p>
    )
  }
  if (!eligible) {
    return <p className="mt-3 text-sm text-(--color-text-muted)">{ineligibleReason}</p>
  }
  if (queuedAt !== null) {
    return (
      <div role="status" aria-live="polite" className="mt-3 grid gap-2">
        <p className="text-sm font-medium text-(--color-text)">Sin señal: tu acuse quedó pendiente.</p>
        <p className="text-sm text-(--color-text-muted)">
          Lo tocaste el {formatDateTime(queuedAt)}. Se envía solo mientras esta página siga abierta y vuelva la señal; recién entonces
          queda registrado, con la hora en que llegue.{" "}
          {persisted
            ? "Si la cierras, vuelve a abrir tu enlace con señal y se envía al abrirlo."
            : "Deja esta página abierta: si la cierras, tendrás que volver a tocar el botón."}
        </p>
        <Button type="button" variant="secondary" disabled={retrying} onClick={retry}>
          {retrying ? "Enviando…" : "Enviar ahora"}
        </Button>
      </div>
    )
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
      {(retryError || (state.message && !state.ok && !state.offline)) && (
        <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{retryError || state.message}</p>
      )}
    </form>
  )
}
