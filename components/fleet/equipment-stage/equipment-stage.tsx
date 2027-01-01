"use client"

/* eslint-disable @next/next/no-img-element -- capas sueltas de un mismo dibujo, ya en WebP y a su tamaño: el optimizador las recortaría una por una */

import * as React from "react"
import { DRAWING_ASPECT, drawingImage, expandZones, systemAt, type EquipmentDrawing } from "@/lib/fleet/equipment-drawing"
import { EQUIPMENT_SYSTEMS, equipmentSystemLabel, type EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import { cn } from "@/lib/utils"
import { SystemMarkIcon, type SystemMarks } from "./marks"
import { layoutLabels } from "./layout-labels"

/** De atrás hacia adelante: el freno va dentro de la rueda, así que se dibuja al final. */
const PAINT_ORDER: readonly EquipmentSystem[] = ["transmision", "hidraulico", "electrico", "motor", "neumaticos", "frenos"]
/**
 * Cuánta carrocería se ve por delante de cada pieza: bastante sobre la cabina blanca, poca sobre las ruedas y el chasis, que son
 * oscuros. Es lo que hace que la pieza se lea ADENTRO del equipo y no pegada encima.
 */
const BODY_OVER: Record<EquipmentSystem, number> = { motor: 0.45, transmision: 0.3, frenos: 0.2, neumaticos: 0.3, hidraulico: 0.22, electrico: 0.25 }
const LAYER = "pointer-events-none absolute inset-0 size-full select-none"
const FADE = "transition-opacity duration-(--duration-slow) ease-out motion-reduce:transition-none"
/** Contorno blanco de la pieza cuando se mira sola (o sobre una pintura de su color): la separa del equipo. */
const HALO = "drop-shadow(1.25px 0 0 #fff) drop-shadow(-1.25px 0 0 #fff) drop-shadow(0 1.25px 0 #fff) drop-shadow(0 -1.25px 0 #fff)"

export interface EquipmentStageProps {
  drawing: EquipmentDrawing
  /** Código del equipo: se escribe donde está pintado, en la puerta del camión o en el letrero de la máquina. */
  code: string
  /** Equipo con orugas: el rótulo dice «Orugas» en vez de «Neumáticos». */
  tracked?: boolean
  /** Lo que se ve, para quien no ve el dibujo: equipo y fallas. */
  alt: string
  /** Partes con una falla y si detiene el equipo (o las elegidas, en un formulario). */
  marks: SystemMarks
  /** La parte que se está mirando: el resto del equipo se apaga. */
  active?: EquipmentSystem | null
  /** La parte que se resalta desde fuera (al pasar por su orden en la lista). */
  highlighted?: EquipmentSystem | null
  /** Tocar una parte, o `null` al tocar fuera o la que ya estaba elegida. Sin ella, el dibujo sólo se mira. */
  onSelect?: (system: EquipmentSystem | null) => void
  /** Rótulos con guía sobre las partes marcadas. Sin ellos (formulario), sólo el dibujo. */
  labels?: boolean
  /** Lo que acompaña al nombre en el rótulo (el estado de la orden). */
  labelDetail?: (system: EquipmentSystem) => React.ReactNode
  /** Texto al pasar por una parte sin marca: el mismo para todas o según la parte. */
  hint?: string | ((system: EquipmentSystem) => string)
  className?: string
}

/**
 * El equipo como protagonista de la ficha (pedido del usuario, 2026-12-31): el dibujo del modelo real con las partes que fallan
 * pintadas donde están. En reposo se ve completo; una parte marcada se abre como una ventana a través de la carrocería, y al elegirla el
 * resto se apaga.
 *
 * Es una imagen (`role="img"`) que además se puede tocar. Lo mismo se hace siempre con `SystemToggles`, que es lo que usan el teclado y
 * el lector de pantalla: por eso aquí adentro no hay botones (salvo los rótulos, que van fuera de la imagen).
 */
export function EquipmentStage({
  drawing, code, tracked = false, alt, marks, active = null, highlighted = null, onSelect, labels = true, labelDetail, hint, className,
}: EquipmentStageProps) {
  const root = React.useRef<HTMLDivElement>(null)
  const frame = React.useRef<HTMLDivElement>(null)
  const base = React.useRef<HTMLImageElement>(null)
  const cells = React.useMemo(() => expandZones(drawing.zones), [drawing.zones])
  const [hovered, setHovered] = React.useState<EquipmentSystem | null>(null)
  // El equipo aparece entero y recién después se abren las ventanas: así se entiende que lo pintado está adentro.
  const [opened, setOpened] = React.useState(false)
  // Una pieza queda montada desde que se vio la primera vez: sin eso, al soltarla desaparecería de golpe.
  const [seen, setSeen] = React.useState<ReadonlySet<EquipmentSystem>>(() => new Set())
  const look = hovered ?? highlighted

  React.useEffect(() => {
    // Una imagen que ya estaba en caché termina de cargar antes de hidratar y su `onLoad` no llega.
    if (!base.current?.complete) return
    const timer = setTimeout(() => setOpened(true), 200)
    return () => clearTimeout(timer)
  }, [])

  React.useEffect(() => {
    const now = [active, look].filter((system): system is EquipmentSystem => system !== null)
    if (now.length) setSeen((current) => (now.every((system) => current.has(system)) ? current : new Set([...current, ...now])))
  }, [active, look])

  const zoneOf = (event: { clientX: number; clientY: number }) => {
    const box = frame.current!.getBoundingClientRect()
    return systemAt(drawing.zones, cells, (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height)
  }
  const isShown = (system: EquipmentSystem) => opened && (active ? system === active : marks.has(system) || system === look)
  const drawn = PAINT_ORDER.filter((system) => marks.has(system) || system === active || system === look || seen.has(system))
  const labelled = labels ? EQUIPMENT_SYSTEMS.filter((system) => marks.has(system) || system === active) : []
  const labelKey = labelled.join()

  React.useLayoutEffect(() => {
    const element = root.current
    if (!element || !labels) return
    const place = () => layoutLabels(element, drawing.anchors)
    place()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place)
    observer?.observe(element)
    // La letra de la plataforma llega después del primer pintado y cambia el ancho de los rótulos.
    void document.fonts?.ready.then(place)
    return () => observer?.disconnect()
  }, [drawing.anchors, labels, labelKey, active])

  // Sobre una pintura del color de la marca, la ventana se ve en gris y la pieza lleva contorno.
  const competes = drawing.paint !== undefined
  const grey = competes ? "grayscale(1)" : undefined
  const front = drawing.frontWheel
  const windowMask = (system: EquipmentSystem): React.CSSProperties => {
    const window = `url(${drawingImage(drawing.key, system, "window")})`
    if (system !== "motor" || !front) return { maskImage: window, maskSize: "100% 100%" }
    return {
      maskImage: `${window}, radial-gradient(${front.rx}% ${front.ry}% at ${front.x}% ${front.y}%, #000 97%, transparent 100%)`,
      maskComposite: "subtract",
      maskSize: "100% 100%",
    }
  }

  const row = (side: "top" | "bottom") => labels && (
    <div data-label-row={side} className={cn("group/row relative z-10 h-12 sm:h-14", side === "top" && "-mb-2 sm:-mb-1")}>
      {labelled.filter((system) => drawing.anchors[system].side === side).map((system) => (
        <button
          key={system}
          type="button"
          data-label={system}
          aria-pressed={system === active}
          onClick={() => onSelect?.(system === active ? null : system)}
          className={cn(
            "absolute left-0 inline-flex min-h-8 max-w-[92%] items-center gap-2 whitespace-nowrap rounded-[var(--radius-md)] border bg-[var(--color-surface)] px-2.5 py-1 text-sm font-semibold text-[var(--color-text)] opacity-0 shadow-xs",
            "transition-[opacity,border-color] duration-(--duration-default) data-placed:opacity-100 pointer-coarse:min-h-9 motion-reduce:transition-none",
            // Sin espacio para todos: primero se va el estado y se achica la letra; recién después se reparten.
            "group-data-tight/row:gap-0.5 group-data-tight/row:px-1.5 group-data-tight/row:text-xs",
            side === "top" ? "top-3" : "bottom-3",
            system === active || system === look ? "border-[var(--color-text)]" : "border-[var(--color-border-control)] hover:border-[var(--color-text)]",
          )}
        >
          <SystemMarkIcon mark={marks.get(system)} className="group-data-tight/row:size-3.5" />
          {equipmentSystemLabel(system, { tracked })}
          {labelDetail && <span className="contents max-sm:hidden group-data-tight/row:hidden">{labelDetail(system)}</span>}
        </button>
      ))}
    </div>
  )

  return (
    <div ref={root} className={cn("relative overflow-hidden bg-[linear-gradient(180deg,var(--color-surface-2),var(--color-surface-3)_76%,var(--color-surface-2))]", className)}>
      {row("top")}
      <div
        ref={frame}
        role="img"
        aria-label={alt}
        data-stage-frame=""
        className={cn("@container relative touch-manipulation", hovered ? "cursor-pointer" : "cursor-default")}
        style={{ aspectRatio: DRAWING_ASPECT }}
        onPointerMove={onSelect && ((event) => { if (event.pointerType !== "touch") setHovered(zoneOf(event)) })}
        onPointerLeave={() => setHovered(null)}
        onClick={onSelect && ((event) => { const system = zoneOf(event); onSelect(system === active ? null : system) })}
      >
        <img
          ref={base}
          src={drawingImage(drawing.key)}
          alt=""
          width={1600}
          height={686}
          fetchPriority="high"
          draggable={false}
          onLoad={() => setOpened(true)}
          className={cn(LAYER, "transition-[opacity,filter] duration-(--duration-slow) ease-out motion-reduce:transition-none")}
          style={{ opacity: active ? 0.3 : 1, filter: active ? "saturate(.35)" : competes && marks.size > 0 ? `saturate(${drawing.paint})` : undefined }}
        />
        {drawn.map((system) => {
          const mark = marks.get(system)
          const piece = drawingImage(drawing.key, system, mark ?? "plain")
          const shown = isShown(system)
          const dimmed = highlighted !== null && marks.has(highlighted) && system !== highlighted
          return (
            <React.Fragment key={system}>
              {/* La ventana: el equipo apagado, la pieza y, encima, la carrocería multiplicada. La puerta y la rueda pasan por delante. */}
              <span className={cn(LAYER, FADE, "isolate bg-[var(--color-surface-3)]")} style={{ ...windowMask(system), opacity: shown && !active ? (dimmed ? 0.35 : 1) : 0 }}>
                <img src={drawingImage(drawing.key)} alt="" className={LAYER} style={{ opacity: 0.35, filter: grey }} />
                <img src={piece} alt="" className={LAYER} style={{ filter: competes ? HALO : undefined }} />
                <img src={drawingImage(drawing.key)} alt="" className={LAYER} style={{ opacity: BODY_OVER[system], mixBlendMode: "multiply", filter: grey }} />
              </span>
              {/* Mirada sola, la pieza se ve entera. */}
              <img src={piece} alt="" draggable={false} className={cn(LAYER, FADE)} style={{ opacity: shown && active ? 1 : 0, filter: HALO }} />
            </React.Fragment>
          )
        })}
        {drawing.code && (
          <span
            className={cn("pointer-events-none absolute whitespace-nowrap font-sans font-bold leading-none text-[#1b1d1f] select-none", FADE)}
            style={{
              left: `${drawing.code.x}%`, top: `${drawing.code.y}%`, fontSize: `${drawing.code.size}cqw`, opacity: active ? 0.3 : 0.92,
              transform: "translate(-50%, -50%) scaleX(.95)",
            }}
          >
            {code}
          </span>
        )}
        {hovered && !marks.has(hovered) && hovered !== active && (
          <span
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--color-text)] px-2 py-1 text-xs text-white"
            style={{ left: `${drawing.anchors[hovered].x}%`, top: `calc(${drawing.anchors[hovered].y - 9}% - 4px)` }}
          >
            <span className="font-medium">{equipmentSystemLabel(hovered, { tracked })}</span>{hint ? ` · ${typeof hint === "function" ? hint(hovered) : hint}` : ""}
          </span>
        )}
      </div>
      {row("bottom")}
      {labels && (
        <svg aria-hidden className="pointer-events-none absolute inset-0 size-full">
          {labelled.map((system) => (
            <g key={system} data-guide={system} className={cn(FADE)} style={{ opacity: isShown(system) ? 1 : 0 }}>
              <line stroke="#fff" strokeWidth={4} strokeLinecap="round" opacity={0.75} />
              <line stroke="var(--color-text)" strokeWidth={1.5} />
              <circle r={4.5} fill="#fff" stroke="var(--color-text)" strokeWidth={1.75} />
              {marks.has(system) && <circle r={1.8} fill={marks.get(system) === "stopped" ? "var(--color-danger)" : "var(--color-signal)"} />}
            </g>
          ))}
        </svg>
      )}
    </div>
  )
}
