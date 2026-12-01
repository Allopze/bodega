/**
 * Las dos secciones de los Indicadores de mantención. Reciben los datos ya cargados: un bloque
 * cuya consulta falló llega como `null` y se pinta «Sin dato» (o no se pinta), nunca como un
 * cero que se lea como «todo en orden». La página es quien envuelve cada consulta.
 *
 * Cada sección vive en `indicators-sections/` (UI-TRV-6). Este archivo es el índice: reexporta lo
 * que ya consumen `hoy-tab.tsx`, `trinorma-sections.tsx` y `reporte-equipos-section.tsx`, así que
 * ninguno de ellos cambia su import.
 */

export type { Common } from "./indicators-sections/shared"
export { enoughSample, equipmentText, excelFor, INSUFFICIENT_DATA, MIN_RATE_SAMPLE, spansFor, withParams } from "./indicators-sections/shared"
export { WorkOrdersSection } from "./indicators-sections/ordenes-trabajo-section"
export { PautasSection } from "./indicators-sections/pautas-section"
