/**
 * Las 16 regiones de Chile con su nombre oficial corto, de norte a sur. Es el catálogo de la «Región» de una
 * faena: escrita a mano se anotaba de tres maneras («Biobío», «Biobio», «VIII») y no se podía filtrar.
 *
 * Es un módulo liviano a propósito: lo importa el formulario del cliente. La lista de comunas, que sale de un
 * JSON grande, vive aparte en `lib/fleet/chile-communes.ts` y sólo se arma en el servidor.
 */
export const CHILE_REGIONS = [
  "Arica y Parinacota",
  "Tarapacá",
  "Antofagasta",
  "Atacama",
  "Coquimbo",
  "Valparaíso",
  "Metropolitana",
  "O'Higgins",
  "Maule",
  "Ñuble",
  "Biobío",
  "La Araucanía",
  "Los Ríos",
  "Los Lagos",
  "Aysén",
  "Magallanes",
] as const

export type ChileRegion = (typeof CHILE_REGIONS)[number]

export function isChileRegion(value: string): value is ChileRegion {
  return (CHILE_REGIONS as readonly string[]).includes(value)
}
