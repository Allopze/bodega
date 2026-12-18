/**
 * Tipos de transición de navegación (React `addTransitionType`, vía `transitionTypes` de `<Link>` y
 * `router.push`). `PageTransition` (components/layout/page-transition.tsx) decide la animación del
 * contenido según el tipo; una transición SIN tipo (guardar con `startTransition`, `router.refresh`,
 * filtros con `useTransition`) no anima nada: así un guardado no hace parpadear la página.
 *
 * - `navegar`: cambio de sección (menú, paleta de comandos) → fundido.
 * - `avanzar`: de una lista a un detalle → el contenido entra desde la derecha.
 * - `volver`: hacia arriba en la jerarquía (migas de pan) → entra desde la izquierda.
 */
export const NAV_TRANSITION = {
  navegar: ["navegar"],
  avanzar: ["avanzar"],
  volver: ["volver"],
} as const satisfies Record<string, readonly string[]>

/** `transitionTypes` espera un arreglo mutable. */
export function navTransition(kind: keyof typeof NAV_TRANSITION): string[] {
  return [...NAV_TRANSITION[kind]]
}
