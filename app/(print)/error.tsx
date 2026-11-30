"use client"

import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { reportBoundaryError } from "@/lib/observability/sentry-client"

/** Impresos y PDF: un fallo al armar el documento ofrece reintentar, no el error global de la plataforma (UI-TRV-4). */
export default function PrintError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
    reportBoundaryError(error)
  }, [error])

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-8">
      <EmptyState
        as="h1"
        title="No se pudo armar el documento"
        description="Vuelve a intentarlo. Si sigue fallando, repórtalo al equipo."
        action={
          <Button variant="secondary" onClick={reset}>
            Reintentar
          </Button>
        }
      />
    </div>
  )
}
