import { groupBy, total, type CostData } from "@/lib/fleet/tolls/cost-view"

/** Extremo de un camino: su lugar en la columna de rótulos y el tramo que ocupa su dinero. */
export type Stop = { key: number; amount: number; top: number; slot: number; edge: number; size: number }
export type Road = { from: number; to: number; amount: number; passes: number; width: number; startY: number; endY: number }
export type RoadLayout = {
  width: number
  height: number
  compact: boolean
  left: number
  right: number
  /** Dónde empieza y termina el asfalto. */
  x0: number
  x1: number
  operators: Stop[]
  sites: Stop[]
  roads: Road[]
}

/** Desde este ancho un camino se dibuja con asfalto y línea segmentada; más angosto es una senda. */
export const PAVED = 7

/**
 * Autopistas a la izquierda, faenas a la derecha, y entre ellas un camino por cada par con pasadas,
 * tan ancho como el dinero que lleva. Cada rótulo conserva un alto mínimo aunque su monto sea chico.
 */
export function layoutRoads(data: CostData, width: number): RoadLayout {
  const compact = width < 560
  const medium = width < 960
  const left = compact ? 100 : medium ? 150 : 190
  const right = compact ? 124 : medium ? 190 : 240
  const gap = compact ? 46 : 42
  const bySite = new Map(groupBy(data.rows, (row) => row[0]).map((g) => [g.key, g.amount]))
  const byOperator = groupBy(data.rows, (row) => data.plazas[row[2]]!.operator).filter((g) => g.amount > 0)
  const scale = (compact ? 250 : 330) / Math.max(1, total([...bySite.values()].map((amount) => ({ amount }))))

  const column = (items: { key: number; amount: number }[], height?: number): { stops: Stop[]; height: number } => {
    const slots = items.map((item) => Math.max(item.amount * scale, gap))
    const used = slots.reduce((sum, slot) => sum + slot, 0)
    const space = height && items.length > 1 ? Math.max(4, (height - used) / (items.length - 1)) : 6
    let top = height && items.length === 1 ? (height - used) / 2 : 0
    const stops = items.map((item, i) => {
      const size = item.amount * scale
      const stop = { ...item, top, slot: slots[i]!, edge: top + (slots[i]! - size) / 2, size }
      top += slots[i]! + space
      return stop
    })
    return { stops, height: top - space }
  }
  const siteItems = data.sites.map((_, key) => ({ key, amount: bySite.get(key) ?? 0 })).filter((item) => item.amount > 0)
  // La columna más alta manda; la otra se reparte en ese alto.
  const natural = Math.max(column(siteItems).height, column(byOperator).height)
  const sites = column(siteItems, natural).stops
  const operators = column(byOperator, natural).stops

  const starts = new Map(operators.map((stop) => [stop.key, stop.edge]))
  const ends = new Map(sites.map((stop) => [stop.key, stop.edge]))
  const pairs = new Map(
    groupBy(data.rows, (row) => data.plazas[row[2]]!.operator * data.sites.length + row[0]).map((g) => [g.key, g]),
  )
  const roads: Road[] = []
  for (const from of operators)
    for (const to of sites) {
      const pair = pairs.get(from.key * data.sites.length + to.key)
      if (!pair || pair.amount <= 0) continue
      const w = pair.amount * scale
      const startY = starts.get(from.key)! + w / 2
      const endY = ends.get(to.key)! + w / 2
      starts.set(from.key, starts.get(from.key)! + w)
      ends.set(to.key, ends.get(to.key)! + w)
      roads.push({ from: from.key, to: to.key, amount: pair.amount, passes: pair.passes, width: w, startY, endY })
    }
  return { width, height: natural, compact, left, right, x0: left + 12, x1: width - right - 8, operators, sites, roads }
}

export const roadPath = (layout: RoadLayout, road: Road) => {
  const middle = (layout.x0 + layout.x1) / 2
  return `M${layout.x0} ${road.startY}C${middle} ${road.startY} ${middle} ${road.endY} ${layout.x1} ${road.endY}`
}

/** Punto e inclinación de un camino a `t` (0–1) de su largo. */
export function pointOn(layout: RoadLayout, road: Road, t: number) {
  const { x0, x1 } = layout
  const middle = (x0 + x1) / 2
  const u = 1 - t
  const dx = 3 * u * u * (middle - x0) + 3 * t * t * (x1 - middle)
  const dy = (road.endY - road.startY) * 6 * t * u
  return {
    x: u * u * u * x0 + 3 * u * u * t * middle + 3 * u * t * t * middle + t * t * t * x1,
    y: road.startY + (road.endY - road.startY) * t * t * (3 - 2 * t),
    dx,
    dy,
  }
}
