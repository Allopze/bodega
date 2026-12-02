/**
 * Densidad «compacta» de los tres tableros de Control operacional (Paneles de Mantención y Combustible,
 * `/flota/indicadores`). Pedido del usuario (2026-12-02): que se parezcan a Looker Studio, donde una buena
 * parte de los gráficos se ve sin desplazarse.
 *
 * Medido a 1920×1080 antes del cambio: cada gráfico del Panel de mantención medía 417–640 px (margen de 20 px,
 * descripción de dos líneas, cifra de 28 px, trazado de 240 px), así que entraban 1 o 2 por pantalla. Looker
 * quita a cada gráfico todo lo que no es el gráfico: título de una línea, trazado bajo, márgenes cortos.
 *
 * Se esparce en el contenedor del tablero (`<div {...COMPACT_BOARD}>`) y las piezas compartidas reaccionan con la
 * variante `board-compact:` de `app/globals.css`, sin props que pasar por cada gráfico:
 * - `ChartFrame`: margen de 16/12 px, cifra de 20 px, y desde `xl` la descripción pasa a un ⓘ (`ChartDescriptionTip`)
 *   y queda en el DOM sólo para lectores de pantalla.
 * - `ChartContainer` (Recharts): trazado de 176 px en vez de 208–240.
 * - `BarRow` (filas del Panel de mantención): 24 px desde `xl` (el mínimo de WCAG 2.2 para un objetivo táctil).
 * - El esqueleto de `lazyChart`: el mismo alto que el gráfico que reemplaza, para que nada salte al cargar.
 *
 * Inicio (`/dashboard`) no lo usa: conserva su densidad.
 */
export const COMPACT_BOARD = { "data-board-density": "compact" } as const
