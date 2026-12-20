"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"
import { escapeClosesComboboxFirst, focusInitialTarget } from "./dialog-combobox"
import { useReturnFocus } from "./dialog-focus"
import { useMoreBelow } from "./use-more-below"

const Dialog = DialogPrimitive.Root
const DialogTrigger = DialogPrimitive.Trigger
const DialogPortal = DialogPrimitive.Portal
const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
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
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

export interface DialogContentProps extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /**
   * Alto fijo mientras el diálogo está abierto: la caja deja de medir su
   * contenido y el contenido que no cabe scrollea, igual que cuando hoy
   * supera el `max-h`.
   *
   * Sin esto un diálogo con pasos o segmentos cambia de alto al alternarlos
   * (importadores de Excel, «Subir documento», «Aplicar patrón»). El alto por
   * defecto es la cota del `max-h`; para uno más justo se pasa `h-[…]` por
   * `className` (twMerge deja ganar la última clase).
   */
  stableHeight?: boolean
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, stableHeight = false, onOpenAutoFocus, onCloseAutoFocus, onFocusCapture, onEscapeKeyDown, ...props }, ref) => {
  const returnFocus = useReturnFocus(onOpenAutoFocus, onCloseAutoFocus)
  return (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        // Centrado con `inset-0 m-auto h-fit` (como el <dialog> nativo) y no
        // con `translate`: un `transform` convierte la caja en el bloque
        // contenedor de todo `fixed` interior y la lista de un combobox
        // (`useAnchoredPopup`) volvía a quedar recortada por el `overflow`.
        "fixed inset-0 z-50 m-auto",
        "w-[calc(100%-2rem)] max-w-lg overflow-y-auto",
        // Una sola de las dos: ver la nota de `stableHeight`.
        stableHeight ? "h-[min(90dvh,54rem)]" : "h-fit max-h-[min(90dvh,54rem)]",
        "bg-[var(--color-surface)] rounded-[var(--radius-2xl)]",
        "shadow-[var(--shadow-lg)]",
        "p-6",
        // El contenedor recibe el foco al abrir cuando no hay un campo al que llevarlo (`focusInitialTarget`):
        // no es un control, así que sin anillo (el global `:focus-visible` no tiene capa y hace falta `!`).
        // En contraste forzado `outline-hidden` conserva el borde.
        "focus-visible:outline-hidden!",
        "data-[state=open]:animate-in data-[state=closed]:animate-out",
        "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
        "data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
        "duration-[var(--duration-default)] ease-[var(--ease-out)]",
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
      <DialogPrimitive.Close
        className={cn(
          "absolute right-4 top-4 rounded-[var(--radius-md)]",
          // 44 px en móvil (WCAG 2.5.8); el 28 px de escritorio se conserva.
          "flex min-h-11 min-w-11 items-center justify-center sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0",
          "text-[var(--color-text-subtle)] hover:text-[var(--color-text)]",
          "hover:bg-[var(--color-surface-2)]",
          "transition-[color,background-color,transform] duration-[var(--duration-fast)]",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
          "",
        )}
      >
        <X size={15} weight="bold" />
        <span className="sr-only">Cerrar</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("mb-4 pr-7", className)} {...props} />
)
DialogHeader.displayName = "DialogHeader"

interface DialogFooterProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * Pie pegado al fondo del diálogo mientras su contenido scrollea: «Guardar»
   * queda a la vista aunque el formulario no quepa (revisión de admin
   * 2026-12-19: en «Configurar el lector de letra» los botones quedaban bajo
   * el borde, sin indicio). Los márgenes negativos anulan el `p-6` de
   * `DialogContent` para que el fondo cubra de borde a borde.
   *
   * `false` para un diálogo que ya arma su propio pie fijo (`DialogContent`
   * con `p-0` y cuerpo con scroll propio): ahí los márgenes negativos lo
   * sacarían de su caja.
   */
  sticky?: boolean
}

const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]'

const DialogFooter = ({ className, sticky = true, ...props }: DialogFooterProps) => {
  // El que desplaza es el `DialogContent` que lo contiene. Un degradado sobre el borde del pie dice
  // que aún queda formulario por bajar mientras el pie está pegado (revisión 2026-12-19).
  const { attach, moreBelow } = useMoreBelow<HTMLElement>()
  const attachScroller = React.useCallback(
    (node: HTMLDivElement | null) => attach(sticky && node ? node.closest<HTMLElement>(DIALOG_SELECTOR) : null),
    [attach, sticky],
  )
  return (
    <div
      ref={attachScroller}
      data-more-below={sticky && moreBelow ? "" : undefined}
      className={cn(
        "mt-6 flex justify-end gap-2",
        sticky && [
          "sticky -bottom-6 z-10 -mx-6 -mb-6 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-4",
          // Degradado sobre el borde superior del pie: se enciende sólo con contenido por bajar.
          "before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-4 before:opacity-0",
          "before:bg-gradient-to-t before:from-[oklch(0.18_0.004_90/0.10)] before:to-transparent",
          "before:transition-opacity before:duration-[var(--duration-fast)] motion-reduce:before:transition-none",
          "data-[more-below]:before:opacity-100",
        ],
        className,
      )}
      {...props}
    />
  )
}
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-h2 text-[var(--color-text)]", className)}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-[var(--color-text-muted)] mt-1", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog, DialogTrigger, DialogPortal, DialogClose,
  DialogOverlay, DialogContent, DialogHeader, DialogFooter,
  DialogTitle, DialogDescription,
}
