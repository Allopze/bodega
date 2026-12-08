import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Card — superficie contenedora base del design system.
 *
 * Variantes:
 * - `default` (sin prop): borde + radius-2xl, sin sombra. Para tablas, listas,
 *   paneles donde el borde basta como separador (regla screen-density A1).
 * - `feature` (C2 PLAN_MIGRACION_VISUAL): borde + radius-xl + p-6 + sombra suave.
 *   Para tarjetas editoriales del dashboard (KPIs agrupados, gráficos, bloques
 *   de lectura) que necesitan "flotar" sobre el lienzo como en la referencia.
 * - `floating` (UIUX-170): borde + radius-2xl + `shadow-xs`, sin relleno. Es la
 *   «tarjeta flotante» de app/AGENTS.md (regla 7 de layout) que cada pantalla
 *   escribía a mano (`rounded-2xl border bg-surface shadow-xs`); el relleno lo
 *   pone quien la usa (`p-4 md:p-5`, o `CardHeader`/`CardContent`).
 *
 * La variante se elige con la prop `variant`. Para retrocompatibilidad, omitir
 * la prop equivale a `default` y permite seguir pasando `className` ad-hoc.
 *
 * `as` cambia la etiqueta (`section`, `article`, `aside`) cuando la tarjeta ES
 * una región de la página: envolverla en un `div` perdía el landmark. Para lo
 * que no es un contenedor simple —`<details>`, `<form>`, un `<Link>` que es
 * toda la tarjeta— está `cardSurface(variant)`, las mismas clases sin el
 * componente.
 */
export type CardVariant = "default" | "feature" | "floating"

interface CardProps extends React.HTMLAttributes<HTMLElement> {
  variant?: CardVariant
  as?: "div" | "section" | "article" | "aside"
}

const CARD_VARIANT = {
  default: "rounded-[var(--radius-2xl)]",
  feature:
    "rounded-[var(--radius-xl)] p-6 shadow-[var(--shadow-card)]",
  floating: "rounded-[var(--radius-2xl)] shadow-xs",
} as const satisfies Record<CardVariant, string>

/** Las clases de superficie de `Card` para un elemento que no puede ser `Card` (`<details>`, `<form>`, `<Link>`). */
export function cardSurface(variant: CardVariant = "default"): string {
  return cn("bg-[var(--color-surface)] border border-[var(--color-border)]", CARD_VARIANT[variant])
}

const Card = React.forwardRef<HTMLElement, CardProps>(
  ({ className, variant = "default", as: Tag = "div", ...props }, ref) => (
    <Tag
      // Las cuatro etiquetas son HTMLElement; el tipo de `ref` de cada una es más estrecho.
      ref={ref as React.Ref<HTMLDivElement>}
      className={cn(cardSurface(variant), className)}
      {...props}
    />
  ),
)
Card.displayName = "Card"

const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("flex flex-col gap-1 p-5 pb-3", className)}
      {...props}
    />
  ),
)
CardHeader.displayName = "CardHeader"

/**
 * Título de tarjeta. Por defecto es un `<p>` —hay tarjetas decorativas cuyo
 * título no pertenece al esquema de encabezados—, pero cuando la tarjeta ES una
 * sección de la página debe pasar `as="h2"`/`"h3"`: si no, el lector de pantalla
 * no puede navegarla y la pantalla queda sin más encabezado que su `h1`.
 */
const CardTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement> & { as?: "p" | "h2" | "h3" | "h4" }
>(
  ({ className, as: Tag = "p", ...props }, ref) => (
    <Tag
      ref={ref}
      className={cn("text-h3 text-[var(--color-text)]", className)}
      {...props}
    />
  ),
)
CardTitle.displayName = "CardTitle"

const CardDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <p
      ref={ref}
      className={cn("text-sub", className)}
      {...props}
    />
  ),
)
CardDescription.displayName = "CardDescription"

const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("px-5 pb-5", className)}
      {...props}
    />
  ),
)
CardContent.displayName = "CardContent"

const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "flex items-center px-5 pb-5 pt-0 border-t border-[var(--color-border)] mt-3",
        className,
      )}
      {...props}
    />
  ),
)
CardFooter.displayName = "CardFooter"

export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter }
