"use client"

import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"
import { useActiveIndicator } from "@/lib/hooks/use-active-indicator"
import { useScrollEdges } from "@/lib/hooks/use-scroll-edges"
import { cn } from "@/lib/utils"

const Tabs = TabsPrimitive.Root

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, children, onClick, onKeyDown, style, ...props }, forwardedRef) => {
  const listRef = React.useRef<React.ElementRef<typeof TabsPrimitive.List>>(null)
  // En angosto (390 px) la tira se desplaza: el borde difuminado dice que hay más pestañas, ya que la
  // barra de desplazamiento va oculta. Sin desborde (escritorio) no hay máscara. Mismo patrón de `StageTabs`.
  const { attach: attachScrollEdges, edges, style: scrollEdgesStyle } = useScrollEdges<HTMLDivElement>()
  const setListNode = React.useCallback((node: React.ElementRef<typeof TabsPrimitive.List> | null) => {
    listRef.current = node
    attachScrollEdges(node)
  }, [attachScrollEdges])

  React.useImperativeHandle(forwardedRef, () => listRef.current as React.ElementRef<typeof TabsPrimitive.List>, [])

  // El fondo de la pestaña activa lo dibuja un indicador que desliza hacia la nueva (DESIGN.md § Motion).
  // Convive con el observador de abajo: éste sólo trae la pestaña a la vista, el hook sólo mide.
  useActiveIndicator(listRef, '[role="tab"][aria-selected="true"]')

  const revealActiveTab = React.useCallback(() => {
    const list = listRef.current
    const active = list?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    if (!list || !active) return
    // jsdom no implementa scrollIntoView, así que sin la guardia cualquier
    // prueba de componente que monte pestañas revienta al primer render con
    // "scrollIntoView is not a function" — y la pestaña sólo se revela para
    // hacerla alcanzable, nunca es un requisito de corrección.
    if (typeof active.scrollIntoView === "function") {
      active.scrollIntoView({ block: "nearest", inline: "nearest" })
    }
    // Si la tira no cabe (pasos del editor MIPER, pestañas a 390 px), la activa
    // queda al centro y no pegada a un borde: se ven sus vecinas y el primer
    // paso no queda recortado (QA MIPER Fase A, UX 1). Se mueve sólo la tira:
    // `inline: "center"` desplazaría también los ancestros, pozo incluido.
    if (list.scrollWidth > list.clientWidth) {
      const listBox = list.getBoundingClientRect()
      const activeBox = active.getBoundingClientRect()
      list.scrollLeft += activeBox.left + activeBox.width / 2 - (listBox.left + listBox.width / 2)
    }
  }, [])

  const scheduleActiveTabReveal = React.useCallback(() => {
    queueMicrotask(revealActiveTab)
  }, [revealActiveTab])

  React.useEffect(() => {
    const list = listRef.current
    if (!list) return

    revealActiveTab()
    const observer = new MutationObserver((mutations) => {
      if (mutations.some((mutation) => mutation.attributeName === "aria-selected" || mutation.attributeName === "data-state")) revealActiveTab()
    })
    observer.observe(list, { attributes: true, attributeFilter: ["aria-selected", "data-state"], subtree: true })

    return () => observer.disconnect()
  }, [revealActiveTab])

  return (
    <TabsPrimitive.List
      ref={setListNode}
      style={{ ...scrollEdgesStyle, ...style }}
      data-scroll-start={edges.start || undefined}
      data-scroll-end={edges.end || undefined}
      onClick={(event) => {
        onClick?.(event)
        scheduleActiveTabReveal()
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        scheduleActiveTabReveal()
      }}
      className={cn(
        "relative inline-flex max-w-full items-center gap-1 overflow-x-auto p-1 rounded-[var(--radius)]",
        "bg-[var(--color-surface-2)]",
        // Sin barra de desplazamiento: una barra gruesa bajo las pestañas se veía mal y la regla global
        // (`* { scrollbar-width: thin }`, sin capa) le gana a una utilidad sin `!`. La tira sigue
        // desplazándose con el dedo, el teclado y la rueda; el borde difuminado avisa que hay más.
        "[scrollbar-width:none]! [&::-webkit-scrollbar]:hidden",
        // Con el indicador midiendo (`data-indicator-ready`), la pestaña activa suelta su fondo y su
        // sombra: los pone el indicador. Antes (servidor, sin hidratar) los conserva y no hay salto.
        "[&[data-indicator-ready]_[role=tab][data-state=active]]:bg-transparent",
        "[&[data-indicator-ready]_[role=tab][data-state=active]]:shadow-none",
        className,
      )}
      {...props}
    >
      {/* Primer hijo y sin lugar en el layout (absoluto): las pestañas, posicionadas, pintan encima. */}
      <span
        aria-hidden="true"
        data-active-indicator=""
        className="bg-[var(--color-surface)] shadow-[var(--shadow-xs)]"
      />
      {children}
    </TabsPrimitive.List>
  )
})
TabsList.displayName = TabsPrimitive.List.displayName

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      // `shrink-0`: en una tira angosta la pestaña no se encoge ni parte su texto; la tira se desplaza.
      "relative inline-flex min-h-11 shrink-0 sm:min-h-0 items-center justify-center px-4 py-1.5",
      "text-sm font-semibold text-[var(--color-text-muted)]",
      "rounded-[var(--radius)]",
      "transition-[color,background-color] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
      "active:bg-[var(--color-surface-3)]",
      "hover:text-[var(--color-text)] hover:bg-[var(--color-surface)]",
      "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]",
      "data-[state=active]:text-[var(--color-text)] data-[state=active]:bg-[var(--color-surface)] data-[state=active]:shadow-[var(--shadow-xs)]",
      "disabled:pointer-events-none disabled:opacity-45",
      "whitespace-nowrap",
      className,
    )}
    {...props}
  />
))
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    /* `forceMount` NO es el fix para un `aria-controls` roto: axe-core exime
     * de validación el de cualquier trigger con `aria-selected="false"`
     * (`node_modules/axe-core/axe.js:27132-27178`), así que el panel inactivo
     * nunca se valida, esté montado o no. El diagnóstico que circuló acá antes
     * —"Radix desmonta el panel, `forceMount` lo arregla"— era incorrecto y
     * no arreglaba ninguna de las rutas que fallaban.
     *
     * Las causas reales de esas fallas (2026-09-19) eran de uso, no del
     * primitivo: `Tabs` usado como filtro sin ningún `TabsContent`, o un
     * `TabsContent id="..."` propio pisando el id que Radix genera (el spread
     * de props va después de `id: contentId`). Ver
     * `components/__tests__/tabs-primitive-contract.test.ts`, que falla si
     * cualquiera de los dos vuelve a aparecer. */
    className={cn(
      "mt-4 focus-visible:outline-none",
      // Emil: subtle fade on tab switch — prevents jarring content swap
      "data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-top-1",
      "data-[state=active]:duration-[var(--duration-fast)] data-[state=active]:ease-[var(--ease-out)]",
      "data-[state=inactive]:hidden",
      className,
    )}
    {...props}
  />
))
TabsContent.displayName = TabsPrimitive.Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
