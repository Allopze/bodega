"use client"

import * as React from "react"
import { useLocalStorageState } from "@/lib/hooks/use-local-storage-state"
import { cn } from "@/lib/utils"

/**
 * Alto del mapa en % del alto de la ventana (`svh`), no en píxeles: el tamaño que alguien elige en
 * un monitor grande sigue siendo razonable al abrir la página en un portátil.
 */
export const GPS_MAP_HEIGHT = { min: 35, initial: 64, max: 90, step: 5 } as const
const STORAGE_KEY = "fleet-gps-map-height"

const clampHeight = (value: number) =>
  Math.min(GPS_MAP_HEIGHT.max, Math.max(GPS_MAP_HEIGHT.min, Math.round(value * 10) / 10))

const parseHeight = (stored: string) => {
  const value = Number.parseFloat(stored)
  return Number.isFinite(value) ? clampHeight(value) : null
}

/** Alto del mapa elegido en este navegador. `preview` lo mueve sin guardar; `commit` lo guarda. */
export function useGpsMapHeight() {
  const [saved, setSaved] = useLocalStorageState<number>(STORAGE_KEY, GPS_MAP_HEIGHT.initial, parseHeight)
  // Mientras se arrastra: se guarda una vez al soltar, no en cada movimiento.
  const [draft, setDraft] = React.useState<number | null>(null)
  const preview = React.useCallback((value: number) => setDraft(clampHeight(value)), [])
  const commit = React.useCallback((value: number) => {
    setDraft(null)
    setSaved(clampHeight(value))
  }, [setSaved])
  return { height: draft ?? saved, preview, commit }
}

/**
 * Barra bajo el mapa para cambiar su alto: se arrastra, o se mueve con las flechas (Inicio y Fin van
 * a los extremos). Doble clic vuelve al alto original. Desde `md`: en el teléfono el mapa conserva
 * su alto y una franja que captura el dedo estorbaría al bajar por la página.
 */
export function GpsMapResizeHandle({ mapRef, height, onPreview, onCommit }: {
  mapRef: React.RefObject<HTMLElement | null>
  height: number
  onPreview: (value: number) => void
  onCommit: (value: number) => void
}) {
  // Distancia entre el puntero y el borde inferior del mapa al tomar la barra: sin ella, el mapa
  // saltaría esos píxeles con el primer movimiento.
  const grabRef = React.useRef<number | null>(null)
  const movedRef = React.useRef(false)

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !mapRef.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    grabRef.current = event.clientY - mapRef.current.getBoundingClientRect().bottom
    movedRef.current = false
  }
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (grabRef.current === null || !mapRef.current) return
    // Se mide desde el borde superior del mapa y no desde donde partió el puntero: así sigue
    // calzando si la página se desplaza con la rueda a mitad del arrastre.
    const pixels = event.clientY - grabRef.current - mapRef.current.getBoundingClientRect().top
    movedRef.current = true
    onPreview((pixels / document.documentElement.clientHeight) * 100)
  }
  // Llega al soltar y también si el navegador cancela el gesto.
  const onLostPointerCapture = () => {
    if (grabRef.current !== null && movedRef.current) onCommit(height)
    grabRef.current = null
  }
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowDown: height + GPS_MAP_HEIGHT.step,
      ArrowUp: height - GPS_MAP_HEIGHT.step,
      Home: GPS_MAP_HEIGHT.min,
      End: GPS_MAP_HEIGHT.max,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    onCommit(next)
  }

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Alto del mapa"
      aria-valuemin={GPS_MAP_HEIGHT.min}
      aria-valuemax={GPS_MAP_HEIGHT.max}
      aria-valuenow={Math.round(height)}
      aria-valuetext={`${Math.round(height)} % del alto de la ventana`}
      title="Arrastra para cambiar el alto del mapa. Doble clic para volver al original."
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onLostPointerCapture}
      onDoubleClick={() => onCommit(GPS_MAP_HEIGHT.initial)}
      onKeyDown={onKeyDown}
      className={cn(
        "group hidden h-4 cursor-ns-resize touch-none select-none items-center justify-center border-t border-[var(--color-border)] md:flex pointer-coarse:h-8",
        "focus-ring-inset hover:bg-[var(--color-surface-2)]",
      )}
    >
      <span aria-hidden className="h-1 w-12 rounded-full bg-[var(--color-border-control)] group-hover:bg-[var(--color-text-muted)] group-active:bg-[var(--color-primary)]" />
    </div>
  )
}
