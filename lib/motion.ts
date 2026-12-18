/**
 * Duraciones y curvas del movimiento para lo que anima por JavaScript (DESIGN.md § Motion).
 *
 * El CSS lee los tokens `--duration-*` / `--ease-*` de `app/globals.css`; una librería que anima
 * por JS (Motion en la app del mecánico, AutoAnimate, la barra de navegación) no puede leerlos, así
 * que usa este espejo. `lib/motion.test.ts` compara ambos: si cambias un token, cambia aquí también.
 *
 * Sin `"use client"`: un Server Component puede importar los números (igual que `lib/chart-motion.ts`).
 */
export const MOTION_MS = {
  /** Hover, foco, presión. */
  fast: 140,
  /** Modales, selects, indicadores, aparición de mensajes. */
  default: 180,
  /** Hojas, drawers, layout. */
  slow: 220,
} as const

export const MOTION_EASE = {
  out: "cubic-bezier(0.20, 0.80, 0.30, 1)",
  inOut: "cubic-bezier(0.60, 0, 0.20, 1)",
  drawer: "cubic-bezier(0.30, 0.80, 0.10, 1)",
  panel: "cubic-bezier(0.22, 1, 0.36, 1)",
} as const

/** Lo que dura el «✓ Guardado» de un botón o el check de «Copiar» antes de volver a su texto. */
export const SUCCESS_HOLD_MS = 1200

/** Lo que tarda en desvanecerse el resaltado de la fila recién creada o editada. */
export const HIGHLIGHT_MS = 1500

/** `true` si el usuario pidió reducir el movimiento. Fuera del navegador, `false`. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}
