import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Gutter horizontal de la columna de contenido. Lo comparten `PageContainer` y la
 * `TopBar` (`components/layout/top-bar.tsx`): el borde izquierdo de la ruta y del
 * título tiene que caer en la misma x que el del contenido. Eran dos números
 * sueltos (`md:px-6` en la barra, `md:px-8` aquí) y la cabecera quedaba 8 px
 * CSS a la izquierda de pestañas, filtros y secciones. Cambia el valor sólo
 * aquí. Las barras que se salen del contenedor con `-mx-4 md:-mx-8` (acciones
 * en lote pegadas al fondo) dependen de estos mismos números.
 */
export const PAGE_GUTTER_X = "px-4 md:px-8"

/**
 * Tope de la columna `wide` (110rem / 1760px), la de la mayoría de las pantallas.
 * La `TopBar` lo reutiliza: en una ventana más ancha el contenido se centra con
 * `mx-auto`, y una barra a todo el ancho dejaba el título lejos de su borde.
 */
export const PAGE_WIDE_MAX = "max-w-440"

interface PageContainerProps {
  children:   React.ReactNode
  /**
   * wide — tablas, dashboards, listas (default). Tope 110rem / 1760px.
   * form — formularios compactos y lectura angosta. Tope max-w-4xl / 896px.
   * workbench — formularios y vistas de detalle con resumen lateral. Tope 88rem / 1408px.
   * full — sin límite de ancho (tablas que necesitan scroll horizontal propio).
   */
  width?:     "wide" | "form" | "workbench" | "full"
  className?: string
}

const NARROW_MAX = { form: "max-w-4xl", workbench: "max-w-352" } as const

export function PageContainer({
  children,
  width = "wide",
  className,
}: PageContainerProps) {
  const outer = cn(
    "mx-auto w-full py-2 md:py-3",
    PAGE_GUTTER_X,
    width !== "full" && PAGE_WIDE_MAX,
  )
  if (width === "form" || width === "workbench") {
    // La columna exterior es la misma de la TopBar (gutter + tope `wide`); el
    // tope angosto va adentro y sin `mx-auto`, así el contenido arranca en la
    // misma x que la ruta y el título. Centrado quedaba hasta ~390 px a la
    // derecha del título a 1920 px (revisión de admin 2026-12-19).
    return (
      <div className={outer}>
        <div className={cn(NARROW_MAX[width], className)}>{children}</div>
      </div>
    )
  }
  return <div className={cn(outer, className)}>{children}</div>
}
