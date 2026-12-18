import { permanentRedirect } from "next/navigation"

type SearchParams = Record<string, string | string[] | undefined>

/**
 * Los Indicadores de mantención son ahora el Panel (decisión del usuario 2026-11-14): esta
 * dirección sólo conserva los enlaces viejos y lleva al Panel con el mismo período y faena.
 * Redirigir no es autorización: el Panel vuelve a pedir su permiso.
 *
 * Esta redirección se retira el 01-03-2027, junto con la compatibilidad de `pestana=camiones|maquinas` del Panel
 * (SIM-PAN-8): hasta entonces sigue aquí, sin cambios.
 */
export default async function MantencionIndicatorsRedirect({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, item)
  }
  const query = params.toString()
  permanentRedirect(`/mantencion/panel${query ? `?${query}` : ""}`)
}
