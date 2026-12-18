"use client"

/**
 * app/(public)/ppa/result/[token]/wait-notice.tsx
 *
 * PV-6 (F25). El trabajador que quedó detenido no tiene cuenta ni aviso: nadie
 * le dice que, cuando el supervisor autorice, la respuesta aparece en esta misma
 * página. Antes el único botón era «Hacer otro PPA» y la autorización, aunque
 * llegaba, nadie la veía. Aquí se le dice que guarde la página y se le dan las
 * dos cosas que necesita para volver: copiar el enlace y revisar de nuevo sin
 * salir.
 */

import * as React from "react"
import { useRouter } from "next/navigation"
import { ArrowClockwise } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { CopyButton } from "@/components/ui/copy-button"
import { useOnlineStatus } from "@/lib/pwa/use-online-status"
import { formatDateTime } from "@/lib/utils"

export function ResultWaitNotice() {
  const router = useRouter()
  const online = useOnlineStatus()
  const [refreshing, startRefresh] = React.useTransition()
  const [checkedAt, setCheckedAt] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState<boolean | null>(null)
  // La dirección de ESTA página: sólo existe en el navegador (el render del servidor no la conoce).
  const [href, setHref] = React.useState("")
  React.useEffect(() => { setHref(window.location.href) }, [])

  function refresh() {
    setCopied(null)
    setCheckedAt(formatDateTime(new Date()))
    startRefresh(() => router.refresh())
  }

  /*
   * Un solo aviso a la vez, el más reciente. Sin señal `router.refresh()` no trae
   * nada y la pantalla queda igual: el botón se apaga y se dice por qué, en vez de
   * aparentar que se revisó. Si la respuesta cambia, esta tarjeta desaparece: la
   * página deja de esperar autorización.
   */
  const status = !online
    ? "Sin señal: no se puede actualizar. Prueba de nuevo cuando tengas internet."
    : refreshing
      ? "Revisando…"
      : copied === true
        ? "Enlace copiado. Pégalo en un mensaje para volver a abrirlo cuando quieras."
        : copied === false
          ? "No se pudo copiar el enlace. Deja esta página abierta o márcala en tu navegador."
          : checkedAt
            ? `Revisado el ${checkedAt}. Todavía sin autorización.`
            : ""

  return (
    <section className="mt-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4" aria-labelledby="ppa-wait-title">
      <h2 id="ppa-wait-title" className="text-sm font-semibold">Guarda esta página</h2>
      <p className="mt-1 text-sm text-[var(--color-text-muted)]">
        Cuando el supervisor autorice el inicio, aquí dirá que ya puedes empezar. Vuelve a abrirla y toca «Actualizar» para ver si ya pasó.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={refresh} loading={refreshing} disabled={!online}>
          {!refreshing && <ArrowClockwise size={16} aria-hidden />}
          Actualizar
        </Button>
        {/*
          * El botón confirma con su check, pero el texto de abajo se queda: dice qué hacer con el enlace
          * y, si el navegador no deja copiar, da otra salida. Por eso `onError` (sin toast): el aviso
          * es esa línea, en la que no compiten dos mensajes.
          */}
        <CopyButton
          value={href}
          label="Copiar enlace"
          size="default"
          onCopied={() => setCopied(true)}
          onError={() => setCopied(false)}
        />
      </div>
      <p role="status" className="mt-2 min-h-4 text-xs text-[var(--color-text-muted)]">{status}</p>
    </section>
  )
}
