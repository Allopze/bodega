import type { Map as MapLibreMap } from "maplibre-gl"

/**
 * Bajo este ancho el mapa parte con la atribución plegada en su botón «i». La guía de OpenStreetMap lo permite en mapas de menos de
 * 500 px mientras quede a un toque; desplegada, en el teléfono tapa los botones del globo.
 */
const FOLDED_BELOW_PX = 500

export function foldAttributionIfNarrow(map: Pick<MapLibreMap, "getContainer">): void {
  const container = map.getContainer()
  if (container.clientWidth >= FOLDED_BELOW_PX) return
  const attribution = container.querySelector(".maplibregl-ctrl-attrib")
  attribution?.removeAttribute("open")
  attribution?.classList.remove("maplibregl-compact-show")
}
