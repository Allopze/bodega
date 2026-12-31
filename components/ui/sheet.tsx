"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"
import { escapeClosesComboboxFirst, focusInitialTarget } from "./dialog-combobox"
import { useReturnFocus } from "./dialog-focus"
import { MORE_BELOW_SHADE, useMoreBelow } from "./use-more-below"

// ── Re-export Dialog root primitives unchanged ────────────────────────────────
const Sheet      = DialogPrimitive.Root
const SheetClose = DialogPrimitive.Close
/**
 * Trigger del sheet.
 *
 * ⚠️ Con `asChild`, su hijo lo clona el `Slot` de Radix, y ese clon de un
 * elemento **creado por un Server Component** y entregado como prop no llega al
 * HTML del servidor (Next 16 dev): el botón no existe en el SSR y React
 * regenera el árbol en el cliente con un error de hidratación
 * —`radix-ui/primitives#3780`, medido el 2026-09-15 en las siete pantallas de
 * TI que pasaban un sheet por `PageHeader.actions`—. Si un Server Component
 * necesita un sheet en su encabezado, que el botón lo construya un componente
 * de cliente: patrón `*Cta` de los sheets de TI y `BodegaMovementSheet`.
 */
const SheetTrigger = DialogPrimitive.Trigger

// ── Overlay ───────────────────────────────────────────────────────────────────
const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-[var(--color-overlay)]",
      "backdrop-blur-sm",
      "data-[state=open]:animate-in data-[state=closed]:animate-out",
      "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      "duration-[var(--duration-default)]",
      className,
    )}
    {...props}
  />
))
SheetOverlay.displayName = "SheetOverlay"

// ── Modal content (centered dialog) ───────────────────────────────────────────
export interface SheetContentProps extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /**
   * Alto fijo mientras el modal está abierto: la caja deja de medir su
   * contenido y el cuerpo scrollea (`SheetBody` ya es `flex-1 overflow-y-auto`).
   *
   * Sin esto el sheet es `max-h`: cualquier vista alterna (pestañas, segmentos,
   * pasos) lo hace crecer y encogerse, y como está centrado se mueve en las dos
   * direcciones. Es lo que reportó «Editar vehículo» al cambiar de pestaña
   * (2026-10-29). En móvil no se notaba porque ahí el sheet ya es `inset-0`.
   *
   * El alto por defecto es la misma cota que el `max-h`; si la vista más alta
   * es más corta, se pasa un `sm:h-[…]` por `className` (twMerge deja ganar la
   * última clase) en vez de volver a un alto variable.
   */
  stableHeight?: boolean
}

const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(({ className, children, stableHeight = false, onOpenAutoFocus, onCloseAutoFocus, onFocusCapture, onEscapeKeyDown, ...props }, ref) => {
  const returnFocus = useReturnFocus(onOpenAutoFocus, onCloseAutoFocus)
  return (
  <DialogPrimitive.Portal>
    <SheetOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        // Position: full-screen on mobile, centered modal on desktop
        // Position: full-screen on mobile, centered modal on desktop. Centrado
        // con `m-auto h-fit` y no con `translate`: ver la nota de DialogContent.
        "fixed inset-0 z-50 sm:m-auto",
        "w-full sm:w-[calc(100%-2rem)] sm:max-w-lg",
        // Una sola de las dos: con `h` fijo el `max-h` sobra, y si conviven un
        // alto más justo pasado por `className` quedaría recortado por la cota.
        stableHeight ? "sm:h-[min(85vh,56rem)]" : "sm:h-fit sm:max-h-[min(85vh,56rem)]",
        "bg-[var(--color-surface)]",
        "border-0 sm:border sm:border-[var(--color-border)]",
        "rounded-none sm:rounded-[var(--radius-2xl)]",
        "shadow-[var(--shadow-lg)]",
        "flex flex-col overflow-hidden",
        // Foco al abrir sin campo al que llevarlo (`focusInitialTarget`): el contenedor no es un control,
        // así que sin anillo (el global `:focus-visible` no tiene capa y hace falta `!`).
        "focus-visible:outline-hidden!",
        // Entry/exit: slide from bottom on mobile, scale + fade on desktop
        "data-[state=open]:animate-in data-[state=closed]:animate-out",
        "data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0",
        "sm:data-[state=open]:zoom-in-95 sm:data-[state=closed]:zoom-out-95",
        // En escritorio sólo escala: el `slide-*-left-1/2`/`top-[48%]` de antes
        // compensaba el `translate` del centrado, que ya no existe.
        "data-[state=open]:slide-in-from-bottom sm:data-[state=open]:slide-in-from-bottom-0",
        "data-[state=closed]:slide-out-to-bottom sm:data-[state=closed]:slide-out-to-bottom-0",
        // El sheet desliza una distancia mayor que un menú: 180ms terminaba
        // antes que el ojo rastreara el contenido, sobre todo en móvil donde
        // ocupa la pantalla completa. 220ms con ease-drawer deja la curva
        // terminar con el sheet ya asentado, no todavía en vuelo.
        "duration-[var(--duration-slow)] ease-[var(--ease-drawer)]",
        className,
      )}
      {...props}
      onOpenAutoFocus={(event) => {
        returnFocus.onOpenAutoFocus(event)
        if (!event.defaultPrevented) focusInitialTarget(event)
      }}
      onCloseAutoFocus={returnFocus.onCloseAutoFocus}
      onFocusCapture={(event) => {
        returnFocus.onFocusCapture(event)
        onFocusCapture?.(event)
      }}
      onEscapeKeyDown={(event) => {
        if (!escapeClosesComboboxFirst(event)) onEscapeKeyDown?.(event)
      }}
    >
      {children}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
  )
})
SheetContent.displayName = "SheetContent"

// ── Header ────────────────────────────────────────────────────────────────────
const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex items-start justify-between gap-4",
      "px-6 py-5",
      "border-b border-[var(--color-border)]",
      "shrink-0",
      className,
    )}
    {...props}
  />
)
SheetHeader.displayName = "SheetHeader"

// ── Body (scrollable) ─────────────────────────────────────────────────────────
/**
 * Cuerpo con scroll. Mientras quede contenido por bajar pone un degradado sutil sobre su borde
 * inferior (revisión de administración 2026-12-19: sin barra visible, el pie parecía el fin del
 * formulario y los últimos campos quedaban sin ver). La sombra es un hermano de alto cero, fuera
 * del scroll, y existe sólo mientras hace falta: un cuerpo que cabe entero no cambia su DOM, y el
 * `className` del llamador (`space-y-*`, `flex gap-*`) sigue aplicándose a sus hijos de siempre.
 * `relative`: el `<select>` oculto de Radix es `absolute`; sin un ancestro posicionado dentro del
 * cuerpo se ancla en el diálogo, lo agranda y en el teléfono el diálogo entero se desplaza.
 */
const SheetBody = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => {
  const { attach, moreBelow } = useMoreBelow<HTMLDivElement>()
  return (
    <>
      <div
        ref={attach}
        data-more-below={moreBelow || undefined}
        className={cn("relative flex-1 overflow-y-auto px-6 py-5", className)}
        {...props}
      />
      {moreBelow && (
        <div aria-hidden className="relative h-0 shrink-0">
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 bottom-0 z-10 h-4",
              MORE_BELOW_SHADE,
              "animate-in fade-in-0 duration-[var(--duration-fast)] motion-reduce:animate-none",
            )}
          />
        </div>
      )}
    </>
  )
}
SheetBody.displayName = "SheetBody"

// ── Footer ────────────────────────────────────────────────────────────────────
const SheetFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex items-center justify-end gap-2",
      "px-6 py-4",
      "border-t border-[var(--color-border)]",
      "shrink-0",
      className,
    )}
    {...props}
  />
)
SheetFooter.displayName = "SheetFooter"

// ── Title & Description ───────────────────────────────────────────────────────
const SheetTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-h2 text-[var(--color-text)]", className)}
    {...props}
  />
))
SheetTitle.displayName = "SheetTitle"

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-[var(--color-text-muted)] mt-0.5", className)}
    {...props}
  />
))
SheetDescription.displayName = "SheetDescription"

// ── Close button ──────────────────────────────────────────────────────────────
function SheetCloseButton({ onClick }: { onClick?: React.MouseEventHandler<HTMLButtonElement> }) {
  return (
    <DialogPrimitive.Close
      onClick={onClick}
      className={cn(
        "shrink-0 flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0",
        "text-[var(--color-text-subtle)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-2)]",
        "transition-[color,background-color,transform] duration-[var(--duration-fast)]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
        "",
      )}
    >
      <X size={16} weight="bold" />
      <span className="sr-only">Cerrar</span>
    </DialogPrimitive.Close>
  )
}

export {
  Sheet,
  SheetClose,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetFooter,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
}
