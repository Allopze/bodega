"use client"

import { BellRinging } from "@phosphor-icons/react"
import { usePlatformPush } from "@/lib/hooks/use-platform-push"
import type { PushUiState } from "@/lib/push/client"

const NOTES: Partial<Record<PushUiState, string>> = {
  blocked: "Bloqueaste los avisos en este navegador. Para recibirlos, permítelos en los ajustes del sitio (el candado junto a la dirección).",
}

/**
 * «Activar avisos en este dispositivo» (AV-6), al pie de la campana. Lo urgente (PPA detenido, permiso detenido,
 * accidente grave o fatal) suena en el dispositivo aunque la plataforma esté cerrada; el resto sigue en la campana y el
 * correo. Sólo aparece si el servidor tiene los avisos habilitados y el navegador los admite; nada se registra hasta
 * que la persona lo pide. Un equipo compartido queda con quien los activó último.
 */
export function PushToggle() {
  const { ui, pending, message, activate, deactivate } = usePlatformPush()
  if (ui === null || ui === "unsupported" || ui === "ios-install") return null

  const note = NOTES[ui]
  return (
    <div className="flex flex-col gap-1 border-t border-[var(--color-border)] px-3 py-2.5" role="group" aria-label="Avisos en este dispositivo">
      {ui === "off" || ui === "offline" ? (
        <button
          type="button"
          onClick={activate}
          disabled={pending || ui === "offline"}
          className="inline-flex min-h-11 items-center gap-1.5 text-left text-xs text-[var(--color-primary)] transition-colors hover:text-[var(--color-primary-ink)] disabled:opacity-50 sm:min-h-0"
        >
          <BellRinging size={14} aria-hidden="true" />
          Activar avisos en este dispositivo
        </button>
      ) : null}
      {ui === "on" ? (
        <div className="flex items-center justify-between gap-3">
          <p className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
            <BellRinging size={14} aria-hidden="true" />
            Avisos activados en este dispositivo
          </p>
          <button
            type="button"
            onClick={deactivate}
            disabled={pending}
            className="min-h-11 text-xs text-[var(--color-primary)] transition-colors hover:text-[var(--color-primary-ink)] disabled:opacity-50 sm:min-h-0"
          >
            Desactivar
          </button>
        </div>
      ) : null}
      {note ? <p className="text-xs text-[var(--color-text-muted)]">{note}</p> : null}
      {ui === "off" || ui === "offline" ? (
        <p className="text-2xs text-[var(--color-text-subtle)]">
          {ui === "offline" ? "Sin conexión: para activarlos necesitas señal." : "Lo urgente (un PPA o un permiso detenido, un accidente grave) te suena aquí aunque la plataforma esté cerrada."}
        </p>
      ) : null}
      {message ? <p role="alert" className="text-xs text-[var(--color-danger)]">{message}</p> : null}
    </div>
  )
}
