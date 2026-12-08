"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * La región desplazable de `TableRoot`. Vive aparte porque mide si la tabla
 * desborda (`useRef` + `ResizeObserver`) y eso sólo corre en el cliente:
 * `table.tsx` no lleva "use client" a propósito, porque lo usan páginas de
 * servidor, y con estos hooks dentro toda página de servidor con una tabla
 * caía al error boundary («useRef only works in Client Components»).
 */
export interface TableRegionProps extends React.HTMLAttributes<HTMLDivElement> {
  stickyHeader?: boolean
  framed?: boolean
}

/** Eje por el que la región desplaza algo, o `null` si entra completa. */
type Overflow = "horizontal" | "vertical" | null

/**
 * El nombre por defecto dice hacia dónde se desplaza. Con desborde en los dos
 * ejes manda el horizontal, que es el nombre de siempre (lo usan pruebas e2e).
 */
const OVERFLOW_LABEL: Record<Exclude<Overflow, null>, string> = {
  horizontal: "Tabla con desplazamiento horizontal",
  vertical: "Tabla con desplazamiento vertical",
}

function measureOverflow(node: HTMLElement): Overflow {
  if (node.scrollWidth > node.clientWidth + 1) return "horizontal"
  if (node.scrollHeight > node.clientHeight + 1) return "vertical"
  return null
}

export const TableRegion = React.forwardRef<HTMLDivElement, TableRegionProps>(
  ({ className, stickyHeader = false, framed = true, ...props }, ref) => {
    const innerRef = React.useRef<HTMLDivElement | null>(null)
    const [overflow, setOverflow] = React.useState<Overflow>(null)
    const overflowing = overflow !== null

    React.useImperativeHandle(ref, () => innerRef.current as HTMLDivElement)

    React.useEffect(() => {
      const node = innerRef.current
      if (!node) return
      // También el eje vertical (M2, revisión 2026-12-08): con `stickyHeader`
      // (`max-h-[70vh] overflow-y-auto`), o con un alto que ponga el consumidor,
      // una tabla que sólo desplaza hacia abajo dejaba de ser parada de Tab y sin
      // controles dentro el teclado no podía recorrerla (UI-03 / WCAG 2.1.1).
      const measure = () => setOverflow(measureOverflow(node))
      measure()
      node.addEventListener("scroll", measure, { passive: true })
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
      observer?.observe(node)
      // La tabla no siempre es el primer hijo (`DataTable` antepone un `<style>`
      // al ocultar columnas) y es ella la que crece con las filas cuando la
      // región ya topó su alto máximo.
      for (const child of Array.from(node.children)) observer?.observe(child)
      window.addEventListener("resize", measure)
      return () => {
        node.removeEventListener("scroll", measure)
        observer?.disconnect()
        window.removeEventListener("resize", measure)
      }
    }, [])

    return (
      <div
        ref={innerRef}
        // UI-03 (auditoría 2026-09-05): Axe detectaba esta región desplazable
        // sin contenido enfocable: `overflow-x-auto` crea un scroll que el
        // teclado no puede atravesar cuando la tabla no tiene enlaces ni botones.
        // `tabIndex={0}` permite enfocar y desplazarse con flechas; `aria-label`
        // se puede sobrescribir desde el consumer.
        //
        // UIUX-144: con `tabIndex` y el nombre fijos, toda tabla era parada de
        // Tab y landmark «Tabla con desplazamiento horizontal» aunque no
        // desbordara —una tabla de 1128 px en un pozo de 1128 px no desplaza
        // nada—, y con 3–4 tablas por pantalla el mismo landmark se anunciaba
        // 3–4 veces. La parada y el nombre por defecto existen ahora sólo cuando
        // hay algo que desplazar, que es también cuando WCAG 2.1.1 los exige. Un
        // `aria-label` del consumidor sigue nombrando la región siempre.
        tabIndex={overflowing ? 0 : undefined}
        role="region"
        aria-label={overflow ? OVERFLOW_LABEL[overflow] : undefined}
        data-scrollable={overflowing ? "" : undefined}
        data-table-scroll=""
        className={cn(
          // `relative` es lo que hace que el recorte funcione de verdad: sin un
          // ancestro posicionado, los descendientes `absolute` —como el
          // `.sr-only` de una cabecera de acciones— toman el <html> como bloque
          // contenedor, ESCAPAN a este overflow y arrastran el ancho del
          // documento. Eso producía 676px de scroll horizontal en un viewport de
          // 390px (auditoría 2026-07-24, A-7).
          "relative w-full overflow-x-auto overscroll-x-contain",
          stickyHeader && "max-h-[70vh] overflow-y-auto overscroll-y-contain",
          framed && "rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)]",
          className,
        )}
        {...props}
      />
    )
  },
)
TableRegion.displayName = "TableRegion"
