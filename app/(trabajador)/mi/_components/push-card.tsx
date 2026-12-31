"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { usePlatformPush } from "@/lib/hooks/use-platform-push"
import type { PushUiState } from "@/lib/push/client"
import { isStandalone } from "@/lib/pwa/environment"
import { INSTALL_SNOOZE_MS, readSnooze, writeSnooze } from "@/lib/pwa/install"
import { MI_BUTTON, MI_PAIR, MiCard } from "./mi-screen"

const SNOOZE_KEY = "mi-push-snoozed-at"
const TITLE = "Avisos en este teléfono"
const PURPOSE = "Te avisamos cuando respondan lo que pediste o te toque resolver algo, aunque la app esté cerrada."

const NOTES: Partial<Record<PushUiState, string>> = {
  on: PURPOSE,
  off: PURPOSE,
  unsupported: "Este navegador no permite avisos. Te siguen llegando por correo.",
  "ios-install": "En iPhone funcionan sólo con la app instalada: toca Compartir, elige «Agregar a inicio» y ábrela desde su ícono.",
  blocked: "Los avisos están bloqueados para esta app. Permítelos en los ajustes del teléfono y vuelve aquí.",
  offline: "Para activarlos necesitas señal.",
}

/**
 * Los avisos al teléfono de `/mi`. En «Mis datos» queda siempre, con su estado y cómo quitarlos. Con `prompt`, en el
 * inicio, sólo los ofrece a quien ya instaló la app y todavía no los activa.
 */
export function PushCard({ prompt = false }: { prompt?: boolean }) {
  const { ui, pending, message, activate, deactivate } = usePlatformPush()
  // Hasta montar no se sabe si está instalada ni si se dijo «Ahora no».
  const [offered, setOffered] = React.useState(false)
  React.useEffect(() => {
    const snoozedAt = readSnooze(SNOOZE_KEY)
    setOffered(isStandalone() && (snoozedAt === null || Date.now() - snoozedAt >= INSTALL_SNOOZE_MS))
  }, [])

  if (ui === null || (prompt && !(offered && ui === "off"))) return null

  return (
    <MiCard title={prompt ? "Activa los avisos" : TITLE}>
      <p className="text-sm text-(--color-text-muted)">{NOTES[ui]}</p>
      {ui === "off" && (
        <div className={`mt-4 grid gap-2 ${prompt ? MI_PAIR : ""}`}>
          <Button type="button" size="lg" className={MI_BUTTON} disabled={pending} onClick={activate}>
            {pending ? "Activando..." : "Activar avisos"}
          </Button>
          {prompt && (
            <Button
              type="button" variant="secondary" size="lg" className={MI_BUTTON} disabled={pending}
              onClick={() => { writeSnooze(SNOOZE_KEY, Date.now()); setOffered(false) }}
            >
              Ahora no
            </Button>
          )}
        </div>
      )}
      {ui === "on" && (
        <Button type="button" variant="secondary" size="lg" className={`mt-4 w-full ${MI_BUTTON}`} disabled={pending} onClick={deactivate}>
          {pending ? "Quitando..." : "Desactivar avisos"}
        </Button>
      )}
      {message && <p role="alert" className="mt-3 text-sm text-(--color-danger-ink)">{message}</p>}
    </MiCard>
  )
}
