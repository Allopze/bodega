import Link from "next/link"
import type { ReactNode } from "react"

/**
 * Un ranking de una sola fila no dibuja un eje con una barra aislada (crítica 2026-12-01, R3; DESIGN.md: «la respuesta
 * va antes que el dibujo»): la cifra ya está en el titular del gráfico y aquí queda sólo el enlace que abría la barra.
 * En móvil mide 44 px de alto, como cualquier objetivo táctil.
 */
export function SingleDatumLink({ href, children }: { href?: string; children: ReactNode }) {
  if (!href) return null
  return (
    <Link href={href} className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--color-primary-ink)] hover:underline sm:min-h-0">
      {children}
    </Link>
  )
}
