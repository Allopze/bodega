"use client"

import * as React from "react"
import { Pause, Play } from "@phosphor-icons/react"
import { share, total, type CostData } from "@/lib/fleet/tolls/cost-view"
import { useReducedMotion } from "@/lib/hooks/use-reduced-motion"
import { cn, formatCLP } from "@/lib/utils"
import { layoutRoads, PAVED, pointOn, roadPath, type RoadLayout } from "./road-layout"

/** Pasadas que representa cada vehículo del dibujo. */
const PASSES_PER_CAR = 10

type Car = { road: number; t: number; lane: number; speed: number }

function trafficFor(layout: RoadLayout): Car[] {
  return layout.roads.flatMap((road, index) => {
    const count = Math.max(1, Math.round(road.passes / PASSES_PER_CAR))
    return Array.from({ length: count }, (_, i) => ({
      road: index,
      t: (i + Math.random() * 0.8) / count,
      lane: Math.random() * 2 - 1,
      speed: 38 + Math.random() * 30,
    }))
  })
}

function drawTraffic(ctx: CanvasRenderingContext2D, layout: RoadLayout, cars: Car[], site: number | null, elapsed: number) {
  const ratio = window.devicePixelRatio || 1
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, layout.width, layout.height)
  const style = getComputedStyle(ctx.canvas)
  const body = style.color
  const lights = style.borderTopColor
  const length = layout.x1 - layout.x0
  for (const car of cars) {
    const road = layout.roads[car.road]
    if (!road) continue
    car.t = (car.t + (car.speed * elapsed) / length) % 1
    const { x, y, dx, dy } = pointOn(layout, road, car.t)
    const norm = Math.hypot(dx, dy) || 1
    const offset = car.lane * Math.max(road.width / 2 - 6, 0)
    const paved = road.width >= PAVED
    ctx.globalAlpha = site === null || road.to === site ? 1 : 0.1
    ctx.save()
    ctx.translate(x - (dy / norm) * offset, y + (dx / norm) * offset)
    ctx.rotate(Math.atan2(dy, dx))
    if (layout.width < 700) ctx.scale(0.62, 0.62)
    ctx.fillStyle = body
    ctx.fillRect(paved ? -5 : -3, paved ? -2 : -1.5, paved ? 7 : 4.5, paved ? 4 : 3)
    ctx.fillStyle = lights
    ctx.fillRect(paved ? 2.6 : 2, paved ? -2 : -1.5, paved ? 2.6 : 1.8, paved ? 4 : 3)
    ctx.restore()
  }
  ctx.globalAlpha = 1
}

/**
 * De qué autopista a qué faena va el dinero. El dibujo es decoración para el lector de pantalla: los
 * mismos montos están en los rótulos, y cruzados en la tabla «Gasto de cada faena por autopista».
 *
 * El tránsito es la excepción de movimiento continuo que declara DESIGN.md: se detiene con el botón,
 * fuera de la vista y con «reducir movimiento».
 */
export function RoadMap({ data, site, onSelect }: { data: CostData; site: number | null; onSelect: (site: number | null) => void }) {
  const box = React.useRef<HTMLDivElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = React.useState(0)
  const [paused, setPaused] = React.useState(false)
  const still = useReducedMotion()
  const layout = React.useMemo(() => layoutRoads(data, width || 1100), [data, width])
  const whole = total(layout.sites)

  React.useLayoutEffect(() => {
    const node = box.current
    if (!node) return
    setWidth(node.clientWidth)
    const observer = new ResizeObserver(() => setWidth(node.clientWidth))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const cars = React.useRef<Car[]>([])
  React.useEffect(() => {
    cars.current = trafficFor(layout)
  }, [layout])

  React.useEffect(() => {
    const node = canvas.current
    const ctx = node?.getContext("2d")
    if (!node || !ctx || !width) return
    const ratio = window.devicePixelRatio || 1
    node.width = width * ratio
    node.height = layout.height * ratio
    drawTraffic(ctx, layout, cars.current, site, 0)
    if (still || paused) return
    let frame = 0
    let before = performance.now()
    const tick = (now: number) => {
      drawTraffic(ctx, layout, cars.current, site, Math.min((now - before) / 1000, 0.05))
      before = now
      frame = requestAnimationFrame(tick)
    }
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame)
      if (!entry?.isIntersecting) return
      before = performance.now()
      frame = requestAnimationFrame(tick)
    })
    observer.observe(node)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [layout, width, site, still, paused])

  const small = layout.compact ? "text-xs" : "text-sm"
  const strong = layout.compact ? "text-sm" : "text-base"
  const faded = (to: number) => (site === null || site === to ? undefined : 0.13)
  return (
    <div>
      <div ref={box} className={cn("relative transition-opacity", !width && "opacity-0")} style={{ height: layout.height }}>
        <svg aria-hidden="true" className="absolute inset-0 size-full">
          {layout.roads.map((road) => {
            const d = roadPath(layout, road)
            const paved = road.width >= PAVED
            return (
              <g key={road.from + "-" + road.to} fill="none" className="transition-opacity duration-[var(--duration-fast)]" style={{ opacity: faded(road.to) }}>
                {paved ? (
                  <>
                    <path d={d} stroke="var(--color-primary-tint)" strokeWidth={road.width} />
                    <path d={d} stroke="var(--color-rule)" strokeWidth={Math.max(road.width - 3, 1)} />
                    {road.width > 15 && <path d={d} stroke="var(--color-primary-tint)" strokeWidth={1.4} strokeDasharray="9 11" />}
                  </>
                ) : (
                  <path d={d} stroke="var(--color-primary-line)" strokeOpacity={0.75} strokeWidth={Math.max(road.width, 1.4)} />
                )}
              </g>
            )
          })}
          {layout.operators.map((stop) => (
            <rect key={"o" + stop.key} x={layout.x0 - 5} y={stop.edge} width={5} height={Math.max(stop.size, 2)} fill="var(--color-surface)" />
          ))}
          {layout.sites.map((stop) => (
            <rect key={"s" + stop.key} x={layout.x1} y={stop.edge} width={5} height={Math.max(stop.size, 2)} fill="var(--color-surface)" />
          ))}
        </svg>
        {/* El color de los vehículos sale de los tokens: el lienzo no lee variables CSS, sí el estilo calculado. */}
        <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full border-0 border-[var(--color-surface)] text-[var(--color-accent)]" />
        <ul aria-label="Gasto por autopista">
          {layout.operators.map((stop) => (
            <li
              key={stop.key}
              className="absolute left-0 flex flex-col items-end justify-center text-right leading-tight"
              style={{ top: stop.top, height: stop.slot, width: layout.left }}
            >
              <span className={cn("font-semibold", strong)}>{data.operators[stop.key]}</span>
              <span className={cn("tabular-nums text-[var(--color-primary-tint)]", small)}>{formatCLP(stop.amount)}</span>
            </li>
          ))}
        </ul>
        <div role="group" aria-label="Seguir el gasto de una faena">
          {layout.sites.map((stop) => (
            <button
              key={stop.key}
              type="button"
              aria-pressed={site === stop.key}
              onClick={() => onSelect(site === stop.key ? null : stop.key)}
              className={cn(
                "absolute right-0 flex cursor-pointer flex-col items-start justify-center rounded-[var(--radius)] px-2.5 text-left leading-tight transition-colors",
                "hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]",
                "aria-pressed:bg-[var(--color-surface)] aria-pressed:text-[var(--color-primary-ink)]",
              )}
              style={{ top: stop.top, height: stop.slot, width: layout.right }}
            >
              <span className={cn("font-semibold", strong)}>{data.sites[stop.key]!.name}</span>
              <span className={cn("tabular-nums", small, site === stop.key ? "" : "text-[var(--color-primary-tint)]")}>
                {formatCLP(stop.amount)}, {share(stop.amount, whole)}
              </span>
            </button>
          ))}
        </div>
      </div>
      {!still && (
        <button
          type="button"
          onClick={() => setPaused((value) => !value)}
          className="mt-4 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius)] text-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] sm:min-h-8"
        >
          {paused ? <Play aria-hidden weight="fill" /> : <Pause aria-hidden weight="fill" />}
          {paused ? "Reanudar el tránsito" : "Detener el tránsito"}
        </button>
      )}
    </div>
  )
}
