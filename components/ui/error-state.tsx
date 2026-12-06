import * as React from "react"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"

/**
 * Error de carga de una lista, un panel o un bloque de datos.
 *
 * Existe porque un `error.tsx` de ruta no sirve para el caso frecuente: una
 * consulta que falla dentro de una página que sí cargó. Ahí hace falta el
 * mismo aviso en el hueco del contenido, con la causa a la vista y un
 * reintento que no recargue la pantalla entera. No reemplaza a `error.tsx`:
 * una excepción de render sigue cayendo en el límite de la ruta.
 */
export function ErrorState({
  title = "No se pudo cargar",
  cause,
  onRetry,
  retryLabel = "Reintentar",
  className,
  compact = false,
}: {
  title?: string
  /** Qué falló, en lenguaje de usuario. Sin jerga ni códigos internos. */
  cause: string
  /** Cuando se omite, el aviso queda sin botón (no hay nada que reintentar). */
  onRetry?: () => void
  retryLabel?: string
  className?: string
  compact?: boolean
}) {
  return (
    <EmptyState
      title={title}
      description={cause}
      tone="danger"
      compact={compact}
      align="start"
      className={className}
      action={
        onRetry ? (
          <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        ) : undefined
      }
    />
  )
}
