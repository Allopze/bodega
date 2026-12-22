"use client"

import * as React from "react"
import { Funnel, X } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { MetaBadge } from "@/components/states/state-badge"
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter, SheetCloseButton, SheetBody,
} from "@/components/admin/sheet"
import { useListMotion } from "@/lib/hooks/use-list-motion"
import { cn } from "@/lib/utils"

export interface ActiveFilterChip {
  key: string
  label: string
  value: string
  displayValue: string
  /**
   * El valor ya se lee en un control visible de la barra («Faena: Biodiversa»): el chip no se repite en
   * «Filtros activos», pero sigue contando como filtro activo (activa «Borrar filtros»). Los filtros que sólo
   * viven en «Más filtros» o que no tienen control (un clic en un gráfico) van sin esta marca.
   * `"sm"`: el control sólo se ve desde `sm` (en el teléfono vive en «Más filtros»): el chip se ve en el
   * teléfono y se oculta desde `sm` por CSS, sin esperar a JavaScript (un `useMediaQuery` lo dejaba ver un
   * instante en escritorio).
   */
  inBar?: boolean | "sm"
}

export interface FilterToolbarProps {
  children?: React.ReactNode
  /**
   * Lo que va en la hoja «Más filtros». Como función recibe `close`: la usa un
   * contenido que arma un borrador y lo aplica con su propio botón, que debe
   * cerrar la hoja al aplicar. Ese contenido pasa también `overflowFooter={false}`.
   */
  overflowFilters?: React.ReactNode | ((helpers: { close: () => void }) => React.ReactNode)
  /**
   * Pie de la hoja con «Limpiar» y «Listo». «Listo» sólo cierra porque cada
   * filtro se aplica al cambiarlo; un contenido con borrador lo apaga (`false`),
   * si no «Listo» cerraría descartando lo elegido.
   */
  overflowFooter?: boolean
  activeChips?: ActiveFilterChip[]
  onRemoveChip?: (key: string) => void
  onClearAll?: () => void
  hasActiveFilters?: boolean
  activeCount?: number
  className?: string
  actions?: React.ReactNode
  /** Título y bajada de la hoja «Más filtros». Por defecto, genéricos; conviene decir qué filtra. */
  overflowTitle?: string
  overflowDescription?: string
  /** Rótulo del botón que quita todos los filtros. Por defecto, «Limpiar filtros». */
  clearLabel?: string
}

export function FilterToolbar({
  children,
  overflowFilters,
  overflowFooter = true,
  activeChips = [],
  onRemoveChip,
  onClearAll,
  hasActiveFilters = false,
  activeCount = 0,
  className,
  actions,
  overflowTitle = "Filtros avanzados",
  overflowDescription = "Aplica parámetros adicionales para reducir los resultados.",
  clearLabel = "Limpiar filtros",
}: FilterToolbarProps) {
  const [sheetOpen, setSheetOpen] = React.useState(false)
  // Los chips entran y salen con AutoAnimate (pocos: uno por filtro activo). El rótulo «Filtros activos:» es hijo del
  // mismo contenedor y no cambia nunca, así que no se anima.
  const chipsRef = useListMotion<HTMLDivElement>()

  const isFiltered = hasActiveFilters || activeChips.length > 0 || activeCount > 0
  // Sólo los que no se ven en un control de la barra: repetirlos en chips duplicaba cada valor (Panel, 2026-11-30).
  const hiddenChips = activeChips.filter((chip) => chip.inBar !== true)
  // Si todos los que quedan se ocultan desde `sm`, la fila entera (con su rótulo) también.
  const rowOnlyOnPhone = hiddenChips.length > 0 && hiddenChips.every((chip) => chip.inBar === "sm")

  return (
    <div className={cn("flex flex-col gap-2.5 mb-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* `SelectTrigger` trae `w-full`. Como este contenedor se dimensiona
            por su contenido, ese 100 % se resolvía contra el ancho del select
            más ancho: cada filtro reclamaba la fila completa y la barra se
            apilaba en vertical dejando media pantalla vacía. `w-auto` los
            devuelve a su ancho natural; `max-w-full` evita que una opción
            larga desborde la barra en pantallas angostas. */}
        {/* `min-w-0`: este grupo es un ítem flex de la fila de arriba y sin él
            no podía quedar más angosto que su contenido; unas pestañas con
            scroll propio (Higiene) lo ensanchaban 163 px fuera del pozo. */}
        <div className="flex min-w-0 max-w-full flex-wrap items-end gap-2 [&>button]:w-auto [&>button]:max-w-full">
          {children}

          {overflowFilters && (
            <>
              {/* Tamaño estándar (34 px): con `sm` (30 px) era el único control más bajo que los segmentados y
                  filtros de la barra (Panel de mantención, 2026-11-30). */}
              <Button
                type="button"
                variant="secondary"
                onClick={() => setSheetOpen(true)}
                className="relative"
                // Visible: "Más filtros" + insignia. Sin esto el nombre
                // accesible se leía "Más filtros1" (TIUX-57).
                aria-label={activeCount > 0 ? `Más filtros (${activeCount} ${activeCount === 1 ? "activo" : "activos"})` : undefined}
              >
                <Funnel size={14} className="mr-1.5" />
                Más filtros
                {activeCount > 0 && (
                  <MetaBadge meta={{ label: String(activeCount), variant: "signal" }} size="sm" className="ml-1.5 px-1.5 py-0" />
                )}
              </Button>

              <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                <SheetContent className="sm:max-w-md">
                  <SheetHeader>
                    <div>
                      <SheetTitle>{overflowTitle}</SheetTitle>
                      <SheetDescription>{overflowDescription}</SheetDescription>
                    </div>
                    <SheetCloseButton />
                  </SheetHeader>
                  <SheetBody className="space-y-4 py-4">
                    {typeof overflowFilters === "function"
                      ? overflowFilters({ close: () => setSheetOpen(false) })
                      : overflowFilters}
                  </SheetBody>
                  {overflowFooter && <SheetFooter>
                    {onClearAll && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          onClearAll()
                          setSheetOpen(false)
                        }}
                      >
                        Limpiar
                      </Button>
                    )}
                    {/* Cada filtro ya se aplicó al cambiarlo: el botón sólo cierra la hoja. «Listo» lo dice; «Aplicar» hacía creer que faltaba un paso (UI-REG-17). */}
                    <Button type="button" onClick={() => setSheetOpen(false)}>
                      Listo
                    </Button>
                  </SheetFooter>}
                </SheetContent>
              </Sheet>
            </>
          )}

          {isFiltered && onClearAll && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClearAll}
              className="text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
            >
              <X size={12} className="mr-1" />
              {clearLabel}
            </Button>
          )}
        </div>

        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>

      {/* Removable chips */}
      {hiddenChips.length > 0 && (
        <div ref={chipsRef} className={cn("flex flex-wrap items-center gap-1.5", rowOnlyOnPhone && "sm:hidden")}>
          <span className="text-xs text-[var(--color-text-subtle)] font-medium">Filtros activos:</span>
          {hiddenChips.map((chip) => (
            <span
              key={`${chip.key}-${chip.value}`}
              className={cn("inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2.5 py-0.5 text-xs text-[var(--color-text)]", chip.inBar === "sm" && "sm:hidden")}
            >
              <span className="text-[var(--color-text-subtle)]">{chip.label}:</span>
              <span className="max-w-[12rem] truncate font-medium" title={chip.displayValue}>{chip.displayValue}</span>
              {onRemoveChip && (
                <button
                  type="button"
                  onClick={() => onRemoveChip(chip.key)}
                  // La «×» mide 11 px. En el teléfono su caja crece a 44×44 con padding y un
                  // margen negativo igual: el objetivo táctil es el correcto y el chip no se
                  // mueve ni cambia de tamaño. Desde `md` la caja mide 24×24 (WCAG 2.5.8).
                  className="-my-[16.5px] -mr-[16.5px] -ml-[calc(16.5px-0.125rem)] p-[16.5px] text-[var(--color-text-subtle)] transition-colors hover:text-[var(--color-text)] md:-my-[6.5px] md:-mr-[6.5px] md:-ml-[calc(6.5px-0.125rem)] md:p-[6.5px]"
                  aria-label={`Eliminar filtro ${chip.label}`}
                >
                  <X size={11} weight="bold" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
