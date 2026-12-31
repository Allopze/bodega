"use client"

import * as React from "react"
import { Funnel, X } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { MetaBadge } from "@/components/states/state-badge"
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter, SheetCloseButton, SheetBody,
} from "@/components/ui/sheet"
import { TableControlsContext } from "@/components/ui/table-controls"
import { useListMotion } from "@/lib/hooks/use-list-motion"
import { cn } from "@/lib/utils"

export interface ActiveFilterChip {
  key: string
  label: string
  value: string
  displayValue: string
  /**
   * El valor ya se lee en un control visible de la barra («Faena: Biodiversa»): el chip no se repite en
   * «Filtros activos», pero sigue contando como filtro activo (activa «Limpiar filtros»). Los filtros que sólo
   * viven en la hoja o que no tienen control (un clic en un gráfico) van sin esta marca.
   * `"sm"`: el control sólo se ve desde `sm` (en el teléfono vive en la hoja): el chip se ve en el
   * teléfono y se oculta desde `sm` por CSS, sin esperar a JavaScript (un `useMediaQuery` lo dejaba ver un
   * instante en escritorio).
   */
  inBar?: boolean | "sm"
}

export interface ListingToolbarProps {
  /** Las vistas del listado: `StageTabs` (un parámetro) o `ListingViews`. Van a la izquierda, con la línea de base. */
  views?: React.ReactNode
  /** Búsqueda propia (`FilterSearchInput`), sólo donde el TopBar no busca: consulta en el servidor o varias tablas. */
  search?: React.ReactNode
  /** Criterios esenciales, a la vista. */
  children?: React.ReactNode
  /**
   * Criterios secundarios: la hoja que abre «Filtros», o «Más filtros» si ya hay criterios a la vista.
   * Como función recibe `close`: la usa un contenido que arma un borrador y lo aplica con su propio botón, que debe
   * cerrar la hoja al aplicar. Ese contenido pasa también `overflowFooter={false}`.
   */
  overflowFilters?: React.ReactNode | ((helpers: { close: () => void }) => React.ReactNode)
  /**
   * Pie de la hoja con «Limpiar» y «Listo». «Listo» sólo cierra porque cada filtro se aplica al cambiarlo; un contenido
   * con borrador lo apaga (`false`), si no «Listo» cerraría descartando lo elegido.
   */
  overflowFooter?: boolean
  /** Título y bajada de la hoja. Conviene decir qué filtra. */
  overflowTitle?: string
  overflowDescription?: string
  activeChips?: ActiveFilterChip[]
  onRemoveChip?: (key: string) => void
  /** Quita las claves que son de esta barra. La vista elegida no es un filtro: se conserva, salvo contrato propio. */
  onClearAll?: () => void
  hasActiveFilters?: boolean
  /** Cuántos criterios de la hoja están puestos: la insignia de su botón. */
  activeCount?: number
  /** Rótulo del botón que quita todos los filtros. Por defecto, «Limpiar filtros». */
  clearLabel?: string
  /** Vistas guardadas, exportar y lo que sea de esta lista. Las acciones de la página van en `PageHeader`. */
  actions?: React.ReactNode
  className?: string
}

/** Un nodo que React pintaría: `cond && <X />` en falso no cuenta como zona. */
const isFilled = (node: React.ReactNode) => React.Children.toArray(node).length > 0

/**
 * La línea sobre la que se apoyan las vistas. Nace en la fila de las vistas y sigue hacia la derecha por debajo de los
 * controles; la barra la recorta. `flex-auto` y no `flex-1`: con base 0 las vistas se aplastaban para dejar todo en una fila
 * en vez de mandar los controles a la siguiente. Si los controles no caben y bajan de fila, la línea se queda con las vistas.
 */
const VIEWS_BASELINE =
  "relative min-w-0 flex-auto before:absolute before:bottom-0 before:-left-1 before:h-px before:w-screen before:bg-[var(--color-border)] [&>*]:relative [&>*]:border-transparent"

/**
 * `SelectTrigger` trae `w-full`. Como este grupo se dimensiona por su contenido, ese 100 % se resolvía contra el ancho del
 * select más ancho y cada filtro reclamaba la fila completa. `w-auto` los devuelve a su ancho natural y `max-w-full`
 * evita que una opción larga desborde. En el teléfono van de a dos por fila, y uno solo la ocupa entera.
 */
const FILTER_GROUP = cn(
  "flex min-w-0 max-w-full flex-wrap items-end gap-2 empty:hidden",
  "[&>button]:w-auto [&>button]:max-w-full",
  "max-sm:w-full max-sm:[&>button[role=combobox]]:min-w-0 max-sm:[&>button[role=combobox]]:flex-1 max-sm:[&>button[role=combobox]]:basis-[calc(50%-0.25rem)]",
)

/**
 * La barra de un listado: qué se está viendo, con qué criterios y cómo quitarlos, en una sola fila.
 *
 * Sólo ordena las piezas. Cada módulo pone sus criterios, conteos, permisos y parámetros; aquí no hay reglas por ruta.
 * La densidad y «Columnas» llegan de la `DataTable` que recibe esta barra en `toolbar`. Contrato y ejemplos:
 * `docs/ui/listing-toolbar.md`.
 */
export function ListingToolbar({
  views,
  search,
  children,
  overflowFilters,
  overflowFooter = true,
  overflowTitle = "Filtros avanzados",
  overflowDescription = "Aplica parámetros adicionales para reducir los resultados.",
  activeChips = [],
  onRemoveChip,
  onClearAll,
  hasActiveFilters = false,
  activeCount = 0,
  clearLabel = "Limpiar filtros",
  actions,
  className,
}: ListingToolbarProps) {
  const [sheetOpen, setSheetOpen] = React.useState(false)
  const tableControls = React.useContext(TableControlsContext)
  // Los chips entran y salen con AutoAnimate (pocos: uno por filtro activo). El rótulo «Filtros activos:» es hijo del
  // mismo contenedor y no cambia nunca, así que no se anima.
  const chipsRef = useListMotion<HTMLDivElement>()
  const rootRef = React.useRef<HTMLDivElement>(null)

  const hasViews = isFilled(views)
  const overflowLabel = isFilled(children) ? "Más filtros" : "Filtros"
  const isFiltered = hasActiveFilters || activeChips.length > 0 || activeCount > 0
  // Sólo los que no se ven en un control de la barra: repetirlos en chips duplicaba cada valor (Panel, 2026-11-30).
  const hiddenChips = activeChips.filter((chip) => chip.inBar !== true)
  // Si todos los que quedan se ocultan desde `sm`, la fila entera (con su rótulo) también.
  const rowOnlyOnPhone = hiddenChips.length > 0 && hiddenChips.every((chip) => chip.inBar === "sm")

  // Quitar una condición desmonta el botón que se acaba de pulsar y el foco caía al documento. Pasa al chip que ocupa su
  // lugar o, sin chips, al primer botón de la barra (nunca al buscador: abriría el teclado del teléfono). Sólo si nadie lo movió mientras llegaba la página,
  // y recién cuando la condición se fue: antes puede llegar otra que se había pedido primero.
  const removed = React.useRef<{ key: string | null; index: number } | null>(null)
  React.useEffect(() => {
    const request = removed.current
    if (!request || (request.key === null ? isFiltered : activeChips.some((chip) => chip.key === request.key))) return
    removed.current = null
    if (document.activeElement && document.activeElement !== document.body) return
    const visible = (selector: string) => Array.from(rootRef.current?.querySelectorAll<HTMLElement>(selector) ?? [])
      .filter((element) => element.checkVisibility?.() ?? true)
    // El chip quitado sigue un instante en el DOM mientras se desvanece: sólo cuentan los vigentes.
    const chips = visible("[data-remove-chip]").filter((button) => activeChips.some((chip) => chip.key === button.dataset.removeChip))
    const target = chips[Math.min(request.index, chips.length - 1)] ?? visible("[data-filters-trigger]")[0] ?? visible("[data-listing-filters] button, a, button")[0]
    target?.focus()
  })

  // Una barra que sólo existe por su chip se va con él y no queda control al que pasar el foco: va al contenido.
  React.useEffect(() => () => {
    if (removed.current && document.activeElement === document.body) document.getElementById("main-content")?.focus({ preventScroll: true })
  }, [])

  function clear() {
    removed.current = { key: null, index: 0 }
    onClearAll?.()
  }

  // Con chips a la vista, el botón va con lo que quita: en la fila de los filtros la empujaba a otra línea.
  const clearInChips = hiddenChips.length > 0 && !rowOnlyOnPhone
  const clearButton = isFiltered && onClearAll && (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={clear}
      className="text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
    >
      <X size={12} className="mr-1" />
      {clearLabel}
    </Button>
  )

  return (
    <div ref={rootRef} data-listing-toolbar="" className={cn("mb-3 flex flex-col gap-2", className)}>
      {/* `overflow-x-clip` recorta la línea de base; el margen negativo deja sitio al anillo de foco de los extremos. */}
      <div className="-mx-1 flex flex-wrap items-end gap-x-3 gap-y-2 overflow-x-clip px-1 empty:hidden">
        {hasViews && <div className={VIEWS_BASELINE}>{views}</div>}

        <div data-listing-filters="" className={cn(FILTER_GROUP, hasViews && "sm:pb-1.5")}>
          {search}
          {children}

          {overflowFilters && (
            // Tamaño estándar (34 px): con `sm` (30 px) era el único control más bajo que los segmentados y
            // filtros de la barra (Panel de mantención, 2026-11-30).
            <Button
              type="button"
              variant="secondary"
              data-filters-trigger=""
              onClick={() => setSheetOpen(true)}
              className="relative"
              // Visible: «Filtros» + insignia. Sin esto el nombre accesible se leía «Filtros1» (TIUX-57).
              aria-label={activeCount > 0 ? `${overflowLabel} (${activeCount} ${activeCount === 1 ? "activo" : "activos"})` : undefined}
            >
              <Funnel size={14} className="mr-1.5" />
              {overflowLabel}
              {activeCount > 0 && (
                <MetaBadge meta={{ label: String(activeCount), variant: "signal" }} size="sm" className="ml-1.5 px-1.5 py-0" />
              )}
            </Button>
          )}

          {!clearInChips && clearButton}
        </div>

        {(isFilled(actions) || tableControls) && (
          <div className={cn("ml-auto flex flex-wrap items-center gap-2 empty:hidden", hasViews && "sm:pb-1.5")}>
            {actions}
            {tableControls}
          </div>
        )}
      </div>

      {overflowFilters && (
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
            {overflowFooter && (
              <SheetFooter>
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
              </SheetFooter>
            )}
          </SheetContent>
        </Sheet>
      )}

      {hiddenChips.length > 0 && (
        <div ref={chipsRef} className={cn("flex flex-wrap items-center gap-1.5", rowOnlyOnPhone && "sm:hidden")}>
          <span className="text-xs font-medium text-[var(--color-text-subtle)]">Filtros activos:</span>
          {hiddenChips.map((chip, index) => (
            <span
              key={`${chip.key}-${chip.value}`}
              className={cn("inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2.5 py-0.5 text-xs text-[var(--color-text)]", chip.inBar === "sm" && "sm:hidden")}
            >
              <span className="text-[var(--color-text-subtle)]">{chip.label}:</span>
              <span className="max-w-[12rem] truncate font-medium" title={chip.displayValue}>{chip.displayValue}</span>
              {onRemoveChip && (
                <button
                  type="button"
                  data-remove-chip={chip.key}
                  onClick={() => {
                    removed.current = { key: chip.key, index }
                    onRemoveChip(chip.key)
                  }}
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
          {clearInChips && clearButton}
        </div>
      )}
    </div>
  )
}
