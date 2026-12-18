"use client"

import * as React from "react"

/**
 * Transición del contenido de la página al navegar (DESIGN.md § Motion, `<ViewTransition>` de React).
 *
 * Vive en el layout, que persiste entre navegaciones: ahí `<ViewTransition>` no recibe entrada ni
 * salida sino `update`, que React dispara en CUALQUIER transición que cambie su contenido. Por eso
 * `update` sólo anima cuando la transición trae un tipo de `lib/navigation/transition-types.ts`
 * (`default: "none"`): guardar, refrescar o filtrar no llevan tipo y no animan.
 *
 * El menú lateral y la TopBar quedan fuera (`:root { view-transition-name: none }` en globals.css):
 * sólo se mueve el contenido. Con «reducir movimiento» las animaciones quedan en 0 (globals.css).
 *
 * La API vive en el React que trae Next (canary); el `react` instalado —el de las pruebas en
 * jsdom— no la exporta, y ahí el componente sólo deja pasar a sus hijos.
 */
const ViewTransition: React.ComponentType<React.ViewTransitionProps> =
  (React as { ViewTransition?: React.ComponentType<React.ViewTransitionProps> }).ViewTransition ??
  function PassThrough({ children }: React.ViewTransitionProps) {
    return <>{children}</>
  }

const UPDATE_BY_TYPE = {
  navegar: "pagina-fundido",
  avanzar: "pagina-avanzar",
  volver: "pagina-volver",
  default: "none",
} as const

export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition update={UPDATE_BY_TYPE} enter="none" exit="none" default="none">
      {children}
    </ViewTransition>
  )
}
