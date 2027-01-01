import type { EquipmentDrawing } from "@/lib/fleet/equipment-drawing"
import type { EquipmentSystem } from "@/lib/mantencion/equipment-systems"

interface LabelBox {
  /** Dónde está la pieza, en px desde el borde izquierdo. */
  anchor: number
  width: number
}

/**
 * Reparte los rótulos de una franja sin que se pisen ni se salgan: cada uno parte sobre su pieza (corrido a la derecha si la pieza está a
 * la izquierda, donde la cabina deja poco aire) y después se empujan, primero hacia la derecha y luego hacia la izquierda desde el borde.
 */
export function spreadLabels(boxes: readonly LabelBox[], width: number, margin: number, gap: number): number[] {
  const left = boxes.map((box) => Math.max(margin, Math.min(width - margin - box.width, box.anchor - box.width * (box.anchor < width * 0.4 ? 0.3 : 0.5))))
  for (let i = 1; i < left.length; i++) left[i] = Math.max(left[i]!, left[i - 1]! + boxes[i - 1]!.width + gap)
  for (let i = left.length - 1; i >= 0; i--) {
    const limit = (i === left.length - 1 ? width - margin : left[i + 1]! - gap) - boxes[i]!.width
    left[i] = Math.min(left[i]!, limit)
  }
  return left
}

/**
 * Coloca los rótulos y sus guías. Escribe directo en el DOM y no en el estado: depende de anchos ya pintados, y pasar por React dibujaría
 * dos veces cada cambio de tamaño.
 */
export function layoutLabels(root: HTMLElement, anchors: EquipmentDrawing["anchors"]): void {
  const frame = root.querySelector<HTMLElement>("[data-stage-frame]")
  if (!frame) return
  const box = root.getBoundingClientRect()
  const stage = frame.getBoundingClientRect()

  for (const row of root.querySelectorAll<HTMLElement>("[data-label-row]")) {
    const labels = [...row.querySelectorAll<HTMLElement>("[data-label]")]
      .sort((a, b) => anchors[a.dataset.label as EquipmentSystem].x - anchors[b.dataset.label as EquipmentSystem].x)
    const width = row.clientWidth
    const needed = (margin: number, gap: number) => labels.reduce((total, label) => total + label.offsetWidth + gap, 2 * margin - gap)
    delete row.dataset.tight
    let margin = 10
    let gap = 6
    if (needed(margin, gap) > width) {
      row.dataset.tight = ""
      margin = 5
      gap = 4
    }
    const left = spreadLabels(labels.map((label) => ({ anchor: (anchors[label.dataset.label as EquipmentSystem].x / 100) * width, width: label.offsetWidth })), width, margin, gap)
    labels.forEach((label, index) => {
      const x = Math.round(left[index]!)
      label.style.transform = `translateX(${x}px)`
      label.dataset.placed = ""

      const anchor = anchors[label.dataset.label as EquipmentSystem]
      const guide = root.querySelector<SVGGElement>(`[data-guide="${label.dataset.label}"]`)
      if (!guide) return
      const toX = stage.left - box.left + (anchor.x / 100) * stage.width
      const toY = stage.top - box.top + (anchor.y / 100) * stage.height
      const fromX = Math.max(x + 14, Math.min(x + label.offsetWidth - 14, toX))
      const fromY = row.offsetTop + label.offsetTop + (anchor.side === "top" ? label.offsetHeight : 0)
      for (const line of guide.querySelectorAll("line")) {
        line.setAttribute("x1", String(fromX)); line.setAttribute("y1", String(fromY))
        line.setAttribute("x2", String(toX)); line.setAttribute("y2", String(toY))
      }
      for (const dot of guide.querySelectorAll("circle")) {
        dot.setAttribute("cx", String(toX)); dot.setAttribute("cy", String(toY))
      }
    })
  }
}
