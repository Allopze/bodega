"use client"

import { useEffect } from "react"
import { WarningOctagon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { reportBoundaryError } from "@/lib/observability/sentry-client"

/**
 * UIUX-253: sin este límite, una caída de transporte dentro de una Server Action
 * de los formularios públicos subía hasta `app/global-error.tsx`, que reemplaza
 * el `<html>` entero: el trabajador perdía la página y no sabía si su envío
 * quedó registrado. El mensaje dice qué pasó con SU envío y ofrece reintentar.
 */
export default function PublicError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    reportBoundaryError(error)
  }, [error])
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 py-8">
      <div
        role="alert"
        className="rounded-[var(--radius-2xl)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-4 text-[var(--color-danger-ink)]"
      >
        <p className="flex items-center gap-2 text-sm font-semibold">
          <WarningOctagon size={18} weight="fill" aria-hidden />
          Sin conexión o el servidor no respondió
        </p>
        <p className="mt-2 text-sm">
          Lo que enviaste no quedó registrado en este intento. Revisa la señal y vuelve a intentarlo.
        </p>
      </div>
      <Button type="button" size="lg" onClick={reset}>Reintentar</Button>
    </main>
  )
}
