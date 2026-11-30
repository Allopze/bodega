"use client"

import Link from "next/link"
import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { ReportErrorButton } from "@/components/report-error-button"
import { reportBoundaryError } from "@/lib/observability/sentry-client"

/** Mismo patrón que el Panel: un fallo de notas de pedido vuelve a la bandeja, no al error global (UI-TRV-4). */
export default function MantencionNotasPedidoError({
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
        title="No se pudieron cargar las notas de pedido"
        description="Intenta de nuevo o repórtalo al equipo."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={reset}>
              Intentar de nuevo
            </Button>
            <ReportErrorButton error={error} variant="secondary" />
            <Button variant="ghost" asChild>
              <Link href="/mantencion/notas-pedido">Volver a Notas de pedido</Link>
            </Button>
          </div>
        }
      />
    </div>
  )
}
