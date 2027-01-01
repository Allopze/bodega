"use client"

import "maplibre-gl/dist/maplibre-gl.css"
import { useEffect, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import type { GeoJSONSource, Map as MapLibreMap, Popup } from "maplibre-gl"
import { foldAttributionIfNarrow } from "@/lib/maps/attribution"
import { MAP_LOCALE_ES } from "@/lib/maps/map-locale"
import { maplibreWorkerUrl, resolveMapStyleUrl } from "@/lib/maps/map-style"
import type { FleetGpsPosition } from "@/lib/services/fleet-gps"
import { GpsMapResizeHandle, useGpsMapHeight } from "./fleet-gps-map-size"
import { FleetGpsVehiclePopup } from "./fleet-gps-vehicle-popup"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

/**
 * Sin `load` en este plazo el mapa se da por caído. El estilo y los primeros
 * tiles llegan en uno o dos segundos; un bloqueo (CSP, worker, proveedor) no
 * siempre emite `error`, y sin aviso quedaba un rectángulo en blanco.
 */
const MAP_LOAD_TIMEOUT_MS = 20_000
const MAP_UNAVAILABLE = "No se pudo cargar el mapa. La tabla de abajo sigue disponible."
const MAP_NOT_CONFIGURED = "El mapa no está disponible por ahora. La tabla de abajo sigue disponible."

/**
 * Colores de los puntos. MapLibre no lee variables CSS, así que se los pasa el
 * valor resuelto de los tokens del tema —`--color-primary` (encendido) y los
 * neutros del sistema— leídos una vez al montar (UIUX-142: antes eran hex
 * literales que repetían la paleta a mano). «Apagado» y «sin dato» ya no se
 * distinguen sólo por dos grises casi iguales: «sin dato» es un anillo hueco (no
 * sabemos el estado, no es un punto lleno) y «apagado» un punto lleno oscuro
 * (auditoría 2026-11-13, F10).
 */
const POINT_ON = "var(--color-primary)"
const POINT_OFF = "var(--color-chart-6)"
const POINT_UNKNOWN_STROKE = "var(--color-border-control)"
const POINT_FILL_UNKNOWN = "var(--color-surface)"
const POINT_KNOWN_STROKE = "var(--color-surface)"
const CLUSTER_TEXT = "var(--color-primary-foreground)"

/**
 * Color CSS cualquiera → `rgb()`. MapLibre sólo entiende hex, `rgb()` y `hsl()`,
 * y el valor del token no llega en un único espacio: en `next dev` es el
 * `oklch()` de `globals.css`, pero el build de producción (Lightning CSS) lo
 * reescribe a `lab()`. Antes se convertía sólo `oklch()` a mano y en producción
 * la capa recibía `lab(...)`, MapLibre la rechazaba y no se veía ningún punto.
 * Se le pide al navegador que pinte un píxel con el color y se lee el resultado.
 */
function toRgb(value: string): string | null {
  if (!CSS.supports("color", value)) return null
  const canvas = document.createElement("canvas")
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) return null
  context.fillStyle = "#000"
  context.fillStyle = value
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return `rgb(${r}, ${g}, ${b})`
}

/** Valor real de un token del tema, listo para MapLibre. `null` si no está definido. */
function resolveToken(token: string): string | null {
  if (typeof document === "undefined") return null
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token.replace(/^var\(|\)$/g, "")).trim()
  if (!raw) return null
  return toRgb(raw)
}

/**
 * Único literal del mapa, y sólo para el caso en que el tema no esté aplicado
 * todavía: sin un color válido MapLibre no agrega la capa y no queda nada en
 * pantalla.
 */
const THEME_FALLBACK = "rgb(100, 116, 139)"

/**
 * El número de cada grupo necesita una fuente que el estilo sirva: sin
 * `text-font`, MapLibre pide «Open Sans Regular», OpenFreeMap responde 404 y la
 * consola se llena de avisos. Liberty trae Noto Sans.
 */
const CLUSTER_COUNT_FONT = ["Noto Sans Bold"]

/** El globo se abre bajo el punto: con el punto más arriba del centro cabe entero en el mapa. */
function roomForPopup(map: MapLibreMap): [number, number] {
  return [0, -Math.min(130, map.getContainer().clientHeight / 2 - 56)]
}

const SOURCE_ID = "fleet-gps"
const CLUSTER_LAYER = "fleet-gps-clusters"
const POINT_LAYER = "fleet-gps-points"

function featureCollection(positions: FleetGpsPosition[]) {
  return {
    type: "FeatureCollection" as const,
    features: positions.map((position) => ({
      type: "Feature" as const,
      properties: { id: position.id, ignition: position.ignition, ignitionKnown: position.ignitionKnown },
      geometry: { type: "Point" as const, coordinates: [position.longitude, position.latitude] },
    })),
  }
}

/** La leyenda dice con palabras y con la forma del punto lo que el color solo no alcanza a decir. */
function MapLegend() {
  const dot = "inline-block h-3 w-3 shrink-0 rounded-full"
  return (
    <ul aria-label="Leyenda del mapa" className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[var(--color-border)] px-3 py-2 text-xs text-[var(--color-text-muted)]">
      <li className="flex items-center gap-1.5"><span aria-hidden className={dot} style={{ backgroundColor: POINT_ON }} />Motor encendido</li>
      <li className="flex items-center gap-1.5"><span aria-hidden className={dot} style={{ backgroundColor: POINT_OFF }} />Motor apagado</li>
      <li className="flex items-center gap-1.5"><span aria-hidden className={dot} style={{ border: `2px solid ${POINT_UNKNOWN_STROKE}`, backgroundColor: POINT_FILL_UNKNOWN }} />Sin dato de encendido</li>
      <li className="flex items-center gap-1.5"><span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-2xs font-semibold text-white" style={{ backgroundColor: POINT_ON }}>3</span>Varios vehículos en el mismo punto: acércate para separarlos</li>
    </ul>
  )
}

export function FleetGpsMap({ positions, selectedId: controlledId, onSelectedChange, crossing }: {
  crossing?: { center: [number, number]; path: [number, number][] }
  positions: FleetGpsPosition[]
  /** Selección controlada desde afuera (la lista lateral); sin esta prop, el mapa la lleva solo. */
  selectedId?: string | null
  onSelectedChange?: (id: string | null) => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  // Las posiciones vigentes para los handlers del mapa, que se registran una sola vez.
  const positionsRef = useRef(positions)
  const [loaded, setLoaded] = useState(false)
  const [popupNode, setPopupNode] = useState<HTMLDivElement | null>(null)
  const [internalId, setInternalId] = useState<string | null>(null)
  const selectedId = controlledId !== undefined ? controlledId : internalId
  // El equipo con que abrió el mapa desde la URL: al cargar se parte en él en vez de encuadrar la flota.
  const initialSelectedRef = useRef(selectedId)
  // Los handlers del mapa se registran una sola vez: llaman a la función vigente por esta ref.
  // `fromMapRef` recuerda lo elegido en el mapa, que ya está a la vista y no hay que encuadrar.
  const selectRef = useRef<(id: string | null) => void>(() => {})
  const fromMapRef = useRef<string | null>(null)
  const easedRef = useRef<string | null>(null)
  useEffect(() => {
    selectRef.current = (id) => {
      fromMapRef.current = id
      setInternalId(id)
      onSelectedChange?.(id)
    }
  }, [onSelectedChange])
  const [error, setError] = useState<string | null>(null)
  const { height, preview, commit } = useGpsMapHeight()
  const style = resolveMapStyleUrl()
  const hasPositions = positions.length > 0 || !!crossing
  const selected = selectedId ? positions.find((position) => position.id === selectedId) ?? null : null

  // El mapa se crea una vez. La página se recarga (hasta cada 10 s) con posiciones
  // nuevas (refresco en vivo): rearmarlo perdería el zoom, el encuadre y el
  // popup abierto, así que los datos nuevos entran por `setData` (abajo).
  // Falso positivo de React Doctor: los `nextMap.on(...)` se liberan con
  // `map.remove()` en el cleanup, que según MapLibre desregistra todos los
  // handlers y el WebGL del mapa. `disposed` cubre el import async.
  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup
  useEffect(() => {
    if (!element.current || !style || !hasPositions) return
    let disposed = false
    let isLoaded = false
    const timeout = setTimeout(() => {
      if (!disposed && !isLoaded) setError(MAP_UNAVAILABLE)
    }, MAP_LOAD_TIMEOUT_MS)
    void (async () => {
      try {
        const maplibregl = await import("maplibre-gl")
        if (disposed || !element.current) return
        maplibregl.setWorkerUrl(maplibreWorkerUrl(maplibregl.getVersion()))
        const nextMap = new maplibregl.Map({
          container: element.current,
          style,
          center: [-70.65, -33.45],
          zoom: 4.5,
          locale: MAP_LOCALE_ES,
          // El mapa ocupa buena parte de la pantalla: sin esto, la rueda (o un
          // dedo en el teléfono) mueve el mapa en vez de bajar a la tabla.
          cooperativeGestures: true,
        })
        mapRef.current = nextMap
        nextMap.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right")

        // `closeOnClick: false`: el clic en el mapa lo decide el handler de
        // abajo. Con el cierre automático, un clic sobre el mismo punto cerraba
        // el popup y la selección no cambiaba, así que no se volvía a abrir.
        const popup = new maplibregl.Popup({ closeOnClick: false, offset: 14, maxWidth: "320px", className: "fleet-gps-popup" })
        const node = document.createElement("div")
        popup.setDOMContent(node)
        popup.on("close", () => { if (!disposed) selectRef.current(null) })
        popupRef.current = popup
        setPopupNode(node)

        // Antes de `load`, un error (estilo bloqueado, proveedor caído) deja el
        // mapa sin nada que dibujar. Después, un tile suelto que falla no lo
        // invalida y no se avisa.
        nextMap.on("error", () => {
          if (!disposed && !isLoaded) setError(MAP_UNAVAILABLE)
        })
        nextMap.on("load", () => {
          isLoaded = true
          clearTimeout(timeout)
          if (disposed) return
          setError(null)
          foldAttributionIfNarrow(nextMap)
          if (crossing) {
            const { center, path } = crossing
            if (path.length > 1) {
              nextMap.addSource("passage", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: path } } })
              nextMap.addLayer({ id: "passage", type: "line", source: "passage", paint: { "line-width": 4, "line-color": resolveToken(POINT_ON) ?? THEME_FALLBACK } })
            }
            nextMap.addSource("gate", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: center } } })
            nextMap.addLayer({ id: "gate", type: "circle", source: "gate", paint: { "circle-radius": 8, "circle-stroke-width": 3, "circle-stroke-color": "#fff", "circle-color": THEME_FALLBACK } })
            nextMap.jumpTo({ center, zoom: 15 })
            setLoaded(true)
            return
          }
          const initial = positionsRef.current
          // Los tokens se resuelven una sola vez por instancia de mapa: MapLibre
          // pinta con valores, no con variables CSS.
          const on = resolveToken(POINT_ON)
          const off = resolveToken(POINT_OFF)
          const unknownStroke = resolveToken(POINT_UNKNOWN_STROKE)
          const unknownFill = resolveToken(POINT_FILL_UNKNOWN)
          const knownStroke = resolveToken(POINT_KNOWN_STROKE)
          const clusterFill = on
          const clusterText = resolveToken(CLUSTER_TEXT)
          nextMap.addSource(SOURCE_ID, { type: "geojson", data: featureCollection(initial), cluster: true, clusterMaxZoom: 12, clusterRadius: 45 })
          nextMap.addLayer({ id: CLUSTER_LAYER, type: "circle", source: SOURCE_ID, filter: ["has", "point_count"], paint: { "circle-color": clusterFill ?? THEME_FALLBACK, "circle-radius": 18 } })
          nextMap.addLayer({ id: "fleet-gps-cluster-count", type: "symbol", source: SOURCE_ID, filter: ["has", "point_count"], layout: { "text-field": "{point_count_abbreviated}", "text-font": CLUSTER_COUNT_FONT, "text-size": 12 }, paint: { "text-color": clusterText ?? THEME_FALLBACK } })
          nextMap.addLayer({ id: POINT_LAYER, type: "circle", source: SOURCE_ID, filter: ["!", ["has", "point_count"]], paint: {
            "circle-color": ["case", ["!", ["get", "ignitionKnown"]], unknownFill ?? THEME_FALLBACK, ["get", "ignition"], on ?? THEME_FALLBACK, off ?? THEME_FALLBACK],
            "circle-radius": ["case", ["!", ["get", "ignitionKnown"]], 6, 7],
            "circle-stroke-width": ["case", ["!", ["get", "ignitionKnown"]], 3, 2],
            "circle-stroke-color": ["case", ["!", ["get", "ignitionKnown"]], unknownStroke ?? THEME_FALLBACK, knownStroke ?? THEME_FALLBACK],
          } })

          nextMap.on("click", (event) => {
            const [feature] = nextMap.queryRenderedFeatures(event.point, { layers: [POINT_LAYER, CLUSTER_LAYER] })
            if (!feature) { selectRef.current(null); return }
            if (feature.layer.id === POINT_LAYER) {
              const id = feature.properties?.id
              selectRef.current(typeof id === "string" ? id : null)
              return
            }
            // Un grupo se abre acercando hasta donde sus vehículos se separan.
            const clusterId = Number(feature.properties?.cluster_id)
            const center = feature.geometry.type === "Point" ? feature.geometry.coordinates as [number, number] : null
            const source = nextMap.getSource<GeoJSONSource>(SOURCE_ID)
            if (!source || !center || !Number.isFinite(clusterId)) return
            void source.getClusterExpansionZoom(clusterId)
              .then((zoom) => { if (!disposed) nextMap.easeTo({ center, zoom }) })
              .catch(() => undefined)
          })
          for (const layer of [POINT_LAYER, CLUSTER_LAYER]) {
            nextMap.on("mouseenter", layer, () => { nextMap.getCanvas().style.cursor = "pointer" })
            nextMap.on("mouseleave", layer, () => { nextMap.getCanvas().style.cursor = "" })
          }

          // Si la visita pidió un equipo en la URL, el mapa parte en él y ya señalado;
          // encuadrar toda la flota para volar después sobraba.
          const initialSelected = initialSelectedRef.current
          const focused = initialSelected ? initial.find((position) => position.id === initialSelected) : undefined
          if (initialSelected && focused) {
            easedRef.current = initialSelected
            nextMap.easeTo({ center: [focused.longitude, focused.latitude], zoom: 13, offset: roomForPopup(nextMap), duration: 0 })
          } else {
            const bounds = new maplibregl.LngLatBounds()
            for (const position of initial) bounds.extend([position.longitude, position.latitude])
            const onlyPosition = initial[0]
            if (onlyPosition && initial.length === 1) nextMap.jumpTo({ center: [onlyPosition.longitude, onlyPosition.latitude], zoom: 13 })
            else nextMap.fitBounds(bounds, { padding: 42, maxZoom: 13, animate: false })
          }
          setLoaded(true)
        })
      } catch {
        if (!disposed) setError(MAP_UNAVAILABLE)
      }
    })()
    return () => {
      disposed = true
      clearTimeout(timeout)
      popupRef.current?.remove()
      popupRef.current = null
      mapRef.current?.remove()
      mapRef.current = null
      setPopupNode(null)
      setLoaded(false)
    }
  }, [style, hasPositions, crossing])

  // Datos nuevos del refresco: se reemplazan los puntos sin tocar la vista.
  useEffect(() => {
    positionsRef.current = positions
    if (!loaded) return
    mapRef.current?.getSource<GeoJSONSource>(SOURCE_ID)?.setData(featureCollection(positions))
  }, [positions, loaded])

  // El popup sigue al vehículo seleccionado: se mueve con él y se cierra si
  // deja de venir en los datos.
  const selectedLng = selected?.longitude
  const selectedLat = selected?.latitude
  useEffect(() => {
    const map = mapRef.current
    const popup = popupRef.current
    if (!map || !popup || !loaded) return
    if (selectedLng === undefined || selectedLat === undefined) {
      if (popup.isOpen()) popup.remove()
      return
    }
    popup.setLngLat([selectedLng, selectedLat])
    if (!popup.isOpen()) popup.addTo(map)
  }, [selectedId, selectedLng, selectedLat, loaded])

  // Un vehículo elegido desde la lista lateral puede estar fuera del encuadre o dentro de un grupo:
  // el mapa se acerca hasta que se vea suelto. Una vez por selección: el refresco en vivo mueve el
  // punto y no debe volver a encuadrar.
  useEffect(() => {
    const map = mapRef.current
    if (!selectedId) {
      easedRef.current = null
      fromMapRef.current = null
      return
    }
    if (!map || !loaded || selectedLng === undefined || selectedLat === undefined) return
    if (fromMapRef.current === selectedId || easedRef.current === selectedId) return
    easedRef.current = selectedId
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    map.easeTo({ center: [selectedLng, selectedLat], zoom: Math.max(map.getZoom(), 13), offset: roomForPopup(map), duration: reduceMotion ? 0 : 600 })
  }, [selectedId, selectedLng, selectedLat, loaded])

  if (!style) return <p role="status" className="rounded-xl border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] p-3 text-sm text-[var(--color-warning-ink)]">{MAP_NOT_CONFIGURED}</p>
  if (!hasPositions) return null
  return (
    <Card as="section" aria-label="Mapa de posiciones GPS" className="overflow-hidden">
      <div className="relative">
        {/* Alto ligado a la ventana y ajustable con la barra de abajo. Partió en 360 px fijos (una
            franja) y luego en 48svh con tope de 560 px, que el usuario encontró muy chico
            (2026-12-22): ahora abre en 64svh, sin tope en píxeles. Desde `xl` la lista de vehículos
            va a su lado con el mismo alto (`FleetGpsSideList`), así que crecer no la empuja bajo el
            pliegue. En el teléfono, y en el recorte de un peaje (`crossing`), sigue compacto.
            MapLibre se redibuja solo al cambiar el contenedor (`trackResize`). */}
        <div
          ref={element}
          style={{ "--gps-map-height": `${height}svh` } as CSSProperties}
          className={cn("h-[clamp(320px,48svh,560px)] w-full", !crossing && "md:h-[max(320px,var(--gps-map-height))]")}
        />
        {error ? (
          <p role="status" className="absolute inset-0 flex items-center justify-center bg-[var(--color-surface-2)] p-6 text-center text-sm text-[var(--color-text-muted)]">
            {error}
          </p>
        ) : null}
      </div>
      {crossing ? null : <GpsMapResizeHandle mapRef={element} height={height} onPreview={preview} onCommit={commit} />}
      {crossing ? <p className="p-3 text-xs">Punto de cobro · {crossing.path.length > 1 ? "La línea une las posiciones GPS cercanas." : "Sin trazado disponible."}</p> : <MapLegend />}
      {popupNode && selected ? createPortal(<FleetGpsVehiclePopup position={selected} />, popupNode) : null}
    </Card>
  )
}
