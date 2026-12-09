import * as React from "react"

/**
 * Abreviatura con su significado en `title` (para el puntero) y `aria-label`
 * (para el lector de pantalla). Mínima a propósito: sin estado ni cliente, para
 * poder usarla en páginas de servidor. Es el mismo patrón `<abbr title>` que ya
 * usan el tablero y Combustible.
 */
export function Abbreviation({
  expansion,
  definition,
  children,
}: {
  /** Nombre completo; va al `aria-label`. */
  expansion: string
  /** Texto del `title`; por omisión, el nombre completo. */
  definition?: string
  children: React.ReactNode
}) {
  return (
    <abbr
      title={definition ?? expansion}
      aria-label={`${typeof children === "string" ? children : ""} ${expansion}`.trim()}
      className="cursor-help no-underline decoration-dotted underline-offset-2 hover:underline"
    >
      {children}
    </abbr>
  )
}
