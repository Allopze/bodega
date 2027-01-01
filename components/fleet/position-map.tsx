"use client"

import "maplibre-gl/dist/maplibre-gl.css"
import { useEffect, useRef } from "react"
import type { Map as MapLibreMap } from "maplibre-gl"
import { MAP_LOCALE_ES } from "@/lib/maps/map-locale"
import { maplibreWorkerUrl, resolveMapStyleUrl } from "@/lib/maps/map-style"
import { cn } from "@/lib/utils"

/** Sin `load` en este plazo el mapa se da por caído: la ficha sigue con su texto. */
const MAP_LOAD_TIMEOUT_MS = 20_000

/**
 * Mapa fijo de la última posición del equipo en su ficha: se ubica de un
 * vistazo, sin arrastrar ni acercar. La tarjeta entera lleva a Monitoreo GPS,
 * así que el mapa no tiene controles de navegación propios.
 */
export function PositionMap({ latitude, longitude, ignition, label, onFail }: {
  latitude: number
  longitude: number
  ignition: boolean | null
  label: string
  onFail: () => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const labelRef = useRef(label)
  const onFailRef = useRef(onFail)
  useEffect(() => {
    labelRef.current = label
    onFailRef.current = onFail
  })

  // El efecto del mapa sólo depende de las coordenadas y del motor; `label` y
  // `onFail` entran por refs para no rearmar el mapa cuando cambian de identidad.
  useEffect(() => {
    const container = element.current
    if (!container) return
    const style = resolveMapStyleUrl()
    if (!style) {
      onFailRef.current()
      return
    }
    let disposed = false
    let isLoaded = false
    let map: MapLibreMap | null = null
    const timeout = setTimeout(() => {
      if (!disposed && !isLoaded) onFailRef.current()
    }, MAP_LOAD_TIMEOUT_MS)
    void (async () => {
      try {
        const maplibregl = await import("maplibre-gl")
        if (disposed) return
        maplibregl.setWorkerUrl(maplibreWorkerUrl(maplibregl.getVersion()))
        const nextMap = new maplibregl.Map({
          container,
          style,
          center: [longitude, latitude],
          zoom: 11.5,
          interactive: false,
          attributionControl: false,
          locale: MAP_LOCALE_ES,
        })
        map = nextMap
        nextMap.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right")
        // Un `Marker` es HTML: los tokens del tema funcionan directo y no hace
        // falta resolverlos a `rgb()`. Mismos colores que la leyenda de Monitoreo.
        const dot = document.createElement("div")
        dot.setAttribute("aria-hidden", "true")
        dot.className = cn(
          "h-4 w-4 rounded-full border-[3px] shadow-[0_1px_4px_rgb(0_0_0/0.35)]",
          ignition === null
            ? "border-[var(--color-border-control)] bg-[var(--color-surface)]"
            : ignition
              ? "border-white bg-[var(--color-primary)]"
              : "border-white bg-[var(--color-chart-6)]",
        )
        new maplibregl.Marker({ element: dot }).setLngLat([longitude, latitude]).addTo(nextMap)
        // Antes de `load`, un error deja el mapa sin nada que dibujar; después,
        // un tile suelto que falla no lo invalida y se ignora.
        nextMap.on("error", () => {
          if (!disposed && !isLoaded) onFailRef.current()
        })
        nextMap.on("load", () => {
          isLoaded = true
          clearTimeout(timeout)
          if (disposed) return
          const canvas = nextMap.getCanvas()
          canvas.setAttribute("role", "img")
          canvas.setAttribute("aria-label", labelRef.current)
          // En un mapa de menos de 500 px la guía de OpenStreetMap permite la
          // atribución plegada en su botón «i» mientras quede a un toque.
          const attribution = nextMap.getContainer().querySelector(".maplibregl-ctrl-attrib")
          attribution?.removeAttribute("open")
          attribution?.classList.remove("maplibregl-compact-show")
        })
      } catch {
        if (!disposed) onFailRef.current()
      }
    })()
    return () => {
      disposed = true
      clearTimeout(timeout)
      map?.remove()
    }
  }, [latitude, longitude, ignition])

  return <div ref={element} className="h-full w-full" />
}
