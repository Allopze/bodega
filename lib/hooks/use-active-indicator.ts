"use client"

import * as React from "react"

/** Atributos de ARIA (y el `data-state` de Radix) con los que un control marca cuál es su opción activa. */
const ACTIVE_ATTRIBUTES = ["aria-selected", "aria-pressed", "aria-current", "data-state"]

/** Lo que le dice a la hoja de estilos que ya midió: el fondo de la opción activa lo dibuja el indicador. */
const READY_ATTRIBUTE = "data-indicator-ready"

/** Mientras está puesto, el indicador no transiciona: un cambio de tamaño de la misma opción no es un viaje. */
const SNAP_ATTRIBUTE = "data-indicator-snap"

/** Cómo se reconoce al indicador dentro del contenedor (un `<span aria-hidden>` hijo directo). */
const INDICATOR_SELECTOR = "[data-active-indicator]"

interface IndicatorBox {
  element: HTMLElement
  x: number
  y: number
  width: number
  height: number
  radius: string
}

/**
 * Mide la opción activa respecto del borde interior (padding box) del contenedor, que es el
 * origen de un hijo `position: absolute`. Devuelve `null` si no hay exactamente una opción activa
 * o si el contenedor no está pintado (`display: none`, antes del layout): sin caja no hay nada
 * que dibujar y la opción activa sigue con su propio fondo.
 *
 * Se mide con `getBoundingClientRect` y se corrige por la escala con que el contenedor está
 * pintado: un diálogo que entra con `zoom-in-95` mide 95 % mientras anima, y sin la corrección el
 * indicador quedaría descentrado para siempre (los `ResizeObserver` no se enteran de un cambio de
 * `transform`). El desplazamiento del propio contenedor se suma, así la medida es la misma con la
 * tira desplazada o sin desplazar.
 */
function measureActive(container: HTMLElement, activeSelector: string): IndicatorBox | null {
  const actives = container.querySelectorAll<HTMLElement>(activeSelector)
  // Más de una activa (filtros que se acumulan) no es un selector de una sola opción: no hay a quién seguir.
  if (actives.length !== 1) return null
  const active = actives[0]!

  const containerBox = container.getBoundingClientRect()
  const activeBox = active.getBoundingClientRect()
  const scale = paintedScale(container, containerBox)

  const x = (activeBox.left - containerBox.left) / scale + container.scrollLeft - container.clientLeft
  const y = (activeBox.top - containerBox.top) / scale + container.scrollTop - container.clientTop
  const width = activeBox.width / scale
  const height = activeBox.height / scale
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null

  const round = (value: number) => Math.round(value * 100) / 100
  return { element: active, x: round(x), y: round(y), width: round(width), height: round(height), radius: getComputedStyle(active).borderRadius }
}

/**
 * Escala (uniforme) con que está pintado el contenedor: ancho pintado entre ancho de layout. `offsetWidth`
 * y `offsetHeight` redondean a enteros, así que se usa el eje más largo (error de medio píxel sobre
 * cientos) y una diferencia menor a 0,5 % se toma por redondeo, no por escala.
 */
function paintedScale(container: HTMLElement, box: DOMRect): number {
  const alongWidth = container.offsetWidth >= container.offsetHeight
  const layout = alongWidth ? container.offsetWidth : container.offsetHeight
  const painted = alongWidth ? box.width : box.height
  if (!(layout > 0) || !(painted > 0)) return 1
  const scale = painted / layout
  return Math.abs(scale - 1) < 0.005 ? 1 : scale
}

/**
 * Indicador deslizante de la opción activa (pestañas y controles segmentados).
 *
 * El hook sólo mide; el dibujo es de la hoja de estilos (`Microinteracciones compartidas` de
 * `app/globals.css`) y de un `<span aria-hidden data-active-indicator>` que el componente pone
 * como primer hijo del contenedor (que debe ser `position: relative`, con las opciones también
 * posicionadas para pintar por encima del indicador). Fija en el contenedor:
 *
 * - `--ind-x`, `--ind-y`, `--ind-w`, `--ind-h`: la caja de la opción activa;
 * - `--ind-radius`: su `border-radius`, así el indicador calza con la primera y la última opción;
 * - `data-indicator-ready`: ya midió. Mientras falte (servidor, antes de hidratar, contenedor
 *   oculto) cada opción activa conserva su fondo y no hay salto; al llegar, ese fondo pasa a
 *   transparente y lo dibuja el indicador.
 *
 * La primera medición no anima: las variables se fijan, se fuerza el recálculo de estilos y sólo
 * entonces se marca `data-indicator-ready`, que es lo que habilita la `transition`. Un cambio de
 * opción activa desliza; el cambio de caja de la misma opción (ventana, etiqueta que crece) no:
 * el indicador la sigue de inmediato (`data-indicator-snap`, que el hook pone y quita en el mismo
 * tick). Con «reducir movimiento» las duraciones valen 0 ms y el indicador salta de una opción a la otra.
 *
 * Re-mide con `ResizeObserver` (contenedor y opciones: fuentes que cargan, etiquetas que cambian,
 * ventana) y con `MutationObserver` (cambio de atributos de «activo» y de opciones agregadas o
 * quitadas). No necesita escuchar el scroll: el indicador vive dentro del contenedor y se
 * desplaza con él.
 *
 * @param ref contenedor de las opciones
 * @param activeSelector selector de la opción activa (`[aria-selected="true"]`, `[aria-pressed="true"],
 *   [aria-current="page"]`…); debe coincidir con una sola
 * @param enabled `false` deja el contenedor como si el hook no existiera (variantes sin indicador)
 */
export function useActiveIndicator(ref: React.RefObject<HTMLElement | null>, activeSelector: string, enabled = true) {
  React.useLayoutEffect(() => {
    const container = ref.current
    if (!container || !enabled) return

    let ready = false
    let lastKey = ""
    let lastElement: HTMLElement | null = null

    /** El navegador toma como «antes del cambio» el último estilo calculado: leerlo aquí lo fija. */
    const commitStyles = () => {
      const indicator = container.querySelector<HTMLElement>(INDICATOR_SELECTOR)
      if (indicator) void getComputedStyle(indicator).transform
    }

    const sync = () => {
      const box = measureActive(container, activeSelector)
      if (!box) {
        if (ready) {
          container.removeAttribute(READY_ATTRIBUTE)
          ready = false
        }
        lastElement = null
        return
      }
      // Cambió la opción activa: el indicador viaja hasta ella. Si es la misma opción y sólo cambió su
      // caja (ventana que se redimensiona, una cifra que ensancha la etiqueta), el indicador la
      // sigue sin transición: animarlo lo dejaría rezagado respecto de lo que ya se movió.
      const sameOption = box.element === lastElement
      lastElement = box.element
      const key = `${box.x}|${box.y}|${box.width}|${box.height}|${box.radius}`
      if (key !== lastKey) {
        lastKey = key
        const snap = ready && sameOption
        if (snap) container.setAttribute(SNAP_ATTRIBUTE, "")
        container.style.setProperty("--ind-x", `${box.x}px`)
        container.style.setProperty("--ind-y", `${box.y}px`)
        container.style.setProperty("--ind-w", `${box.width}px`)
        container.style.setProperty("--ind-h", `${box.height}px`)
        if (box.radius) container.style.setProperty("--ind-radius", box.radius)
        else container.style.removeProperty("--ind-radius")
        if (snap) {
          commitStyles()
          container.removeAttribute(SNAP_ATTRIBUTE)
        }
      }
      if (!ready) {
        // Si `data-indicator-ready` (que enciende la `transition`) llegara en el mismo cálculo de
        // estilos que las variables, el indicador viajaría desde 0 hasta su sitio.
        commitStyles()
        container.setAttribute(READY_ATTRIBUTE, "")
        ready = true
      }
    }

    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync)
    const observeBoxes = () => {
      if (!resizeObserver) return
      resizeObserver.disconnect()
      resizeObserver.observe(container)
      for (const child of Array.from(container.children)) {
        if (!child.matches(INDICATOR_SELECTOR)) resizeObserver.observe(child)
      }
    }
    const mutationObserver = new MutationObserver((records) => {
      if (records.some((record) => record.type === "childList")) observeBoxes()
      sync()
    })

    sync()
    observeBoxes()
    mutationObserver.observe(container, { attributes: true, attributeFilter: ACTIVE_ATTRIBUTES, subtree: true, childList: true })

    return () => {
      mutationObserver.disconnect()
      resizeObserver?.disconnect()
      container.removeAttribute(READY_ATTRIBUTE)
      container.removeAttribute(SNAP_ATTRIBUTE)
      for (const name of ["--ind-x", "--ind-y", "--ind-w", "--ind-h", "--ind-radius"]) container.style.removeProperty(name)
    }
  }, [ref, activeSelector, enabled])
}
