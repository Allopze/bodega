"use client"

import * as React from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { CaretUp, CaretDown, CaretUpDown, GearSix } from "@phosphor-icons/react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  TableRoot, Table, TableCaption, TableHeader, TableBody, TableRow, TableHead,
} from "@/components/ui/table"
import { Pagination } from "@/components/ui/pagination"
import { EmptyState } from "@/components/ui/empty-state"
import { SkeletonRow } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { useSafeShellHeader } from "@/components/layout/header-context"
import { clearHighlightParam, markHighlighted, readHighlightId } from "@/lib/navigation/highlight-param"
import { isSortableColumn } from "./data-table.types"
import type { ColumnDef, DataTableProps, SortDir, SortValue } from "./data-table.types"

export type { ColumnDef, DataTableProps, SortValue } from "./data-table.types"

/* ── Orden por columna ────────────────────────────────────────────────────────
 * El valor de una columna puede ser texto, número, booleano, `Date` o una fecha
 * ISO. Compararlos como texto deja «10» antes de «9» y las fechas al revés; y un
 * comparador que devuelve `undefined` para dos filas deja el orden en manos del
 * motor, que entonces no es reproducible.
 */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ].*)?$/

/**
 * Comparación natural: los dígitos dentro del texto valen como número, así que
 * «TR-9» va antes que «TR-10» (con `numeric: false` iba después). Sin
 * distinguir mayúsculas ni tildes, como el resto del orden en español.
 */
const NATURAL_ORDER = new Intl.Collator("es", { numeric: true, sensitivity: "base" })

/** Dos valores con dato: números, fechas y booleanos por valor; el resto como texto natural. */
function compareSortValues(a: Exclude<SortValue, null | undefined>, b: Exclude<SortValue, null | undefined>): number {
  const at = toComparable(a)
  const bt = toComparable(b)
  if (typeof at === "number" && typeof bt === "number") return at - bt
  return NATURAL_ORDER.compare(String(at), String(bt))
}

/**
 * Orden de dos filas en la dirección pedida. Las celdas sin dato van siempre al
 * final, en ascendente y en descendente: antes encabezaban el ascendente y quien
 * ordenaba por fecha veía primero una pantalla de «—».
 */
function compareForSort(a: SortValue, b: SortValue, dir: "asc" | "desc"): number {
  if (a == null || b == null) {
    if (a == null && b == null) return 0
    return a == null ? 1 : -1
  }
  const cmp = compareSortValues(a, b)
  return dir === "asc" ? cmp : -cmp
}

/** Número, marca de tiempo para fechas y booleanos; el resto se compara como texto. */
function toComparable(value: Exclude<SortValue, null | undefined>): number | string {
  if (value instanceof Date) return value.getTime()
  if (typeof value === "boolean") return value ? 1 : 0
  if (typeof value === "number") return Number.isNaN(value) ? 0 : value
  if (ISO_DATE.test(value)) {
    const time = Date.parse(value)
    if (!Number.isNaN(time)) return time
  }
  return value
}

/** Cómo leer el valor de orden de una columna: `accessor`, `sortValue` o el campo `key` de la fila. */
function sortValueOf<T>(column: ColumnDef<T>): (row: T) => SortValue {
  if (column.accessor) return column.accessor
  if (column.sortValue) return column.sortValue
  return (row) => (row as Record<string, unknown>)[column.key] as SortValue
}


/* ── E-1 · Densidad ───────────────────────────────────────────────────────────
 * Preferencia del usuario, compartida por todas las tablas: quien opera en
 * compacto lo quiere en todas. Se persiste en localStorage y se lee con
 * useSyncExternalStore para que dos tablas en la misma pantalla no se
 * desincronicen. `visual-design/density.md`: cómodo es el default; compacto
 * existe para operadores expertos en monitores grandes.
 */
const DENSITY_KEY = "table-density"
const DENSITY_EVENT = "table-density-change"
type Density = "comfortable" | "compact"

function defaultColumnKeys<T extends { key: string; defaultVisible?: boolean }>(columns: T[]) {
  return columns.reduce<string[]>((keys, column) => {
    if (column.defaultVisible !== false) keys.push(column.key)
    return keys
  }, [])
}

function getDensitySnapshot(): Density {
  if (typeof window === "undefined") return "comfortable"
  return localStorage.getItem(DENSITY_KEY) === "compact" ? "compact" : "comfortable"
}
function subscribeDensity(onChange: () => void) {
  window.addEventListener("storage", onChange)
  window.addEventListener(DENSITY_EVENT, onChange)
  return () => {
    window.removeEventListener("storage", onChange)
    window.removeEventListener(DENSITY_EVENT, onChange)
  }
}
function setDensity(value: Density) {
  localStorage.setItem(DENSITY_KEY, value)
  window.dispatchEvent(new Event(DENSITY_EVENT))
}

/** Umbral desde el que la densidad cambia algo perceptible. Por debajo, el
 *  control sería adorno: la tabla entra completa en pantalla igual. */
const DENSITY_MIN_ROWS = 8

// ── Component ─────────────────────────────────────────────────────────────────

const DataTableInner = <T extends object>({
  caption,
  columns,
  rows,
  searchKeys,
  search,
  onSearchChange,
  renderRow,
  renderMobileCard,
  emptyTitle = "Sin resultados",
  emptyDescription,
  emptyAction,
  explainEmptySearch = false,
  pageSize = 20,
  searchPlaceholder = "Buscar...",
  className,
  tableClassName,
  actions,
  loading = false,
  disableInternalSearch = false,
  disableSort = false,
  enableColumnToggle = false,
  hideDensityToggle = false,
  stickyFirstColumn = false,
  framed = true,
  scrollHint = false,
  viewKey,
  getRowKey,
  onVisibleRowsChange,
}: DataTableProps<T>) => {
  const { searchQuery, setSearchQuery } = useSafeShellHeader()
  const density = React.useSyncExternalStore(subscribeDensity, getDensitySnapshot, () => "comfortable" as Density)
  const searchParams = useSearchParams()
  const router = useRouter()
  // ── E-2 · Vistas guardadas ────────────────────────────────────────────────
  // Cuando viewKey está definido, la visibilidad de columnas y el sort se
  // persisten en URL search params, sobreviviendo la navegación y siendo
  // compartibles via URL. Params: ${viewKey}_cols, ${viewKey}_sort, ${viewKey}_dir.
  const setViewParam = React.useCallback((key: string, value: string | null) => {
    const currentVal = searchParams.get(key)
    if ((currentVal ?? null) === (value ?? null)) return
    const params = new URLSearchParams(searchParams.toString())
    if (value === null) params.delete(key)
    else params.set(key, value)
    const queryString = params.toString()
    router.replace(queryString ? `?${queryString}` : window.location.pathname, { scroll: false })
  }, [searchParams, router])
  // Column visibility state — from URL or defaults
  const [visibleKeys, setVisibleKeys] = React.useState<Set<string>>(() => {
    if (viewKey) {
      const colsParam = searchParams.get(`${viewKey}_cols`)
      if (colsParam) {
        const keys = colsParam.split(",").filter(Boolean)
        if (keys.length > 0) return new Set(keys)
      }
    }
    return new Set(
      columns
        .filter((col) => col.defaultVisible !== false)
        .map((col) => col.key),
    )
  })
  const visibleColumns = React.useMemo(() => {
    if (!enableColumnToggle) return columns
    // Las columnas estructurales (`toggleable: false`) no dependen de la
    // preferencia guardada: siempre se pintan.
    return columns.filter((col) => col.toggleable === false || visibleKeys.has(col.key))
  }, [columns, enableColumnToggle, visibleKeys])
  // Las celdas del cuerpo las emite `renderRow`, que es del llamador: la tabla
  // sólo puede ocultarlas por posición, apoyándose en que siguen el orden de
  // `columns`. `nth-child` es 1-based.
  const tableId = React.useId().replace(/[^\w-]/g, "")
  const tableRef = React.useRef<HTMLTableElement>(null)
  const hiddenCellRules = React.useMemo(() => {
    if (!enableColumnToggle) return null
    const rules = columns
      .map((col, index) => (col.toggleable === false || visibleKeys.has(col.key) ? null : `[data-dt="${tableId}"] tbody td:nth-child(${index + 1})`))
      .filter(Boolean)
    return rules.length > 0 ? `${rules.join(",")}{display:none}` : null
  }, [columns, enableColumnToggle, visibleKeys, tableId])
  // Invariante del contrato, sólo en desarrollo: si una fila no emite una celda
  // por columna declarada, ocultar por posición esconde la celda equivocada — y
  // el encabezado ya estaba desalineado aunque nadie tocara el selector.
  React.useEffect(() => {
    if (process.env.NODE_ENV === "production" || !enableColumnToggle) return
    const firstRow = tableRef.current?.querySelector("tbody tr")
    if (!firstRow || firstRow.querySelector("td[colspan]")) return
    if (firstRow.children.length !== columns.length) {
      console.warn(
        `[DataTable] "${caption}" declara ${columns.length} columnas pero su fila emite ${firstRow.children.length} celdas: ` +
        "el orden de las celdas debe seguir a `columns` o los valores quedan bajo el encabezado equivocado.",
      )
    }
  }, [caption, columns.length, enableColumnToggle, rows])
  // Misma idea para el orden: una columna ordenable sin `accessor`/`sortValue`
  // cuya clave no existe en ninguna fila ordena por `undefined` y anuncia un
  // orden falso. El aviso queda para desarrollo; el comportamiento correcto es
  // siempre el mismo: esa columna no se ofrece como ordenable.
  React.useEffect(() => {
    if (process.env.NODE_ENV === "production" || rows.length === 0) return
    for (const col of columns) {
      if (col.sortable && !isSortableColumn(col, rows)) {
        console.warn(
          `[DataTable] "${caption}": la columna ordenable "${col.key}" no existe en la fila. ` +
          "Declara `accessor` (o `sortValue`) o usa como `key` el campo real: mientras no lo hagas, la columna no se ordena.",
        )
      }
    }
  }, [caption, columns, rows])
  /**
   * Columnas que ordenan de verdad. Si la `key` de una columna `sortable` no
   * existe en las filas y no declara `accessor`/`sortValue`, no se pinta el
   * botón de orden ni `aria-sort`: antes se pintaban los dos y el lector
   * anunciaba «orden ascendente» sobre un orden arbitrario (UIUX-18).
   */
  const sortableKeys = React.useMemo(
    () => new Set(columns.filter((col) => isSortableColumn(col, rows)).map((col) => col.key)),
    [columns, rows],
  )



  function toggleColumn(key: string) {
    setVisibleKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  // Persist column visibility to URL when viewKey is set
  React.useEffect(() => {
    if (!viewKey) return
    const allDefault = defaultColumnKeys(columns)
    const current = Array.from(visibleKeys)
    const isDefault = current.length === allDefault.length && allDefault.every((k) => visibleKeys.has(k))
    setViewParam(`${viewKey}_cols`, isDefault ? null : current.join(","))
  }, [visibleKeys, viewKey, columns, setViewParam])
  // If explicit search prop is given, use it. Otherwise, fall back to header context search.
  // When server-side filtering is in effect, the in-memory filter is a no-op.
  const currentSearch = disableInternalSearch
    ? ""
    : search !== undefined ? search : searchQuery
  const hasExplicitSearch = !disableInternalSearch && search !== undefined
  const [sortKey, setSortKey] = React.useState<string | null>(() => !disableSort && viewKey ? searchParams.get(`${viewKey}_sort`) : null)
  const [sortDir, setSortDir] = React.useState<SortDir>(() => {
    if (disableSort || !viewKey) return null
    const d = searchParams.get(`${viewKey}_dir`)
    return d === "asc" || d === "desc" ? d : null
  })
  const [page,
  setPage]    = React.useState(1)

  /** La columna por la que se está ordenando de verdad, o `null`. `aria-sort` va sólo en ella. */
  const activeSortKey = sortKey && sortableKeys.has(sortKey) && sortDir ? sortKey : null
  // Persist sort state to URL when viewKey is set
  React.useEffect(() => {
    if (!viewKey) return
    setViewParam(`${viewKey}_sort`, sortKey)
    setViewParam(`${viewKey}_dir`, sortDir)
  }, [sortKey, sortDir, viewKey, setViewParam])
  // ── Filter ──────────────────────────────────────────────────────────────────
  const filtered = React.useMemo(() => {
    if (!currentSearch.trim()) return rows
    const q = currentSearch.toLowerCase()
    return rows.filter((row) =>
      searchKeys.some((k) => {
        const val = row[k]
        return val != null && String(val).toLowerCase().includes(q)
      })
    )
  }, [rows, currentSearch, searchKeys])
  // ── Sort ────────────────────────────────────────────────────────────────────
  // Estable por construcción: los empates conservan el orden de entrada
  // (`filtered` es estable y `Array.prototype.sort` lo es desde ES2019), y dos
  // valores nulos ya no se comparan entre sí como `-1`/`1`, que era lo que
  // barajaba las filas al ordenar por una columna vacía.
  const sorted = React.useMemo(() => {
    if (disableSort || !activeSortKey || !sortDir) return filtered
    const column = columns.find((col) => col.key === activeSortKey)
    if (!column) return filtered
    const valueOf = sortValueOf(column)
    return [...filtered].sort((a, b) => compareForSort(valueOf(a), valueOf(b), sortDir))
  }, [filtered, activeSortKey, sortDir, columns, disableSort])
  // ── Paginate ─────────────────────────────────────────────────────────────────
  const totalFiltered = sorted.length
  // Sólo se ofrece donde cambia algo: en una tabla de 3 filas es adorno.
  const showDensityToggle = totalFiltered >= DENSITY_MIN_ROWS
  const onlyTableControls = !hasExplicitSearch && !actions
  // `page` puede quedar más allá del rango real si el buscador del TopBar o el
  // dataset (`rows`) cambian sin pasar por `toggleSort`/`onSearchChange`. Se
  // acota contra `totalFiltered` en vez de resetear en un efecto: así no hay
  // riesgo de volver a la página 1 sólo porque el padre re-renderiza `rows`
  // con una referencia nueva (auditoría UIUX-009).
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginated = React.useMemo(
    () => sorted.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sorted, safePage, pageSize],
  )
  React.useEffect(() => {
    onVisibleRowsChange?.(paginated)
  }, [paginated, onVisibleRowsChange])
  // ── Resaltado de la fila recién creada o editada (`?resaltar=<id>`) ──────────
  // La acción que guardó llevó aquí con `withHighlight(url, id)`. `renderRow` es del llamador y
  // devuelve la `<tr>` entera, así que la tabla no puede ponerle el atributo en el JSX: la marca por
  // DOM, por posición (`tbody.children[i]`, igual que oculta columnas), y sólo si el contenedor tiene
  // un hijo por fila (una fila que emite dos `<tr>` desalinearía el índice y marcaría otra).
  // Lo mismo con la tarjeta móvil. Si la fila no está en la página actual no hace nada.
  const highlightId = readHighlightId(searchParams)
  const bodyRef = React.useRef<HTMLTableSectionElement>(null)
  const cardsRef = React.useRef<HTMLDivElement>(null)
  const highlightedRef = React.useRef<string | null>(null)
  const highlightCancelsRef = React.useRef<Array<() => void>>([])
  React.useEffect(() => {
    if (!highlightId) {
      highlightedRef.current = null
      return
    }
    if (loading || highlightedRef.current === highlightId) return
    const index = paginated.findIndex((row) => {
      const key = getRowKey ? getRowKey(row) : (row as { id?: string | number }).id
      return key != null && String(key) === highlightId
    })
    if (index === -1) return
    let marked = false
    for (const container of [bodyRef.current, cardsRef.current]) {
      if (!container || container.children.length !== paginated.length) continue
      const element = container.children[index]
      if (!element) continue
      highlightCancelsRef.current.push(markHighlighted(element))
      marked = true
    }
    if (!marked) return
    highlightedRef.current = highlightId
    // `replaceState`, nunca `router.refresh`: ver `clearHighlightParam`. Un tick después: al cargar la
    // página con `?resaltar=` este efecto corre antes que el del router, que es el que parcha
    // `history.replaceState` para que `useSearchParams` se entere; con el parche puesto, la URL y el
    // router quedan de acuerdo.
    const clearTimer = window.setTimeout(clearHighlightParam, 0)
    highlightCancelsRef.current.push(() => window.clearTimeout(clearTimer))
  }, [highlightId, loading, paginated, getRowKey])
  // El efecto de arriba no limpia al re-ejecutarse: limpiar la URL cambia `highlightId` y su
  // limpieza quitaría la marca en el acto. Sólo se cancela al desmontar la tabla.
  React.useEffect(() => {
    const cancels = highlightCancelsRef
    return () => {
      for (const cancel of cancels.current) cancel()
      cancels.current = []
    }
  }, [])
  // ── Vacío ────────────────────────────────────────────────────────────────────
  // Una búsqueda sin coincidencias no es una tabla sin datos: decirle «crea el primero» a quien
  // tiene filas que no calzan lo lleva a duplicar.
  const emptyState = explainEmptySearch && rows.length > 0 && currentSearch.trim()
    ? {
        title: "Sin resultados",
        description: `Nada coincide con «${currentSearch.trim()}».`,
        // Con buscador propio sin `onSearchChange` no hay cómo limpiarlo desde acá.
        action: !hasExplicitSearch || onSearchChange ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              if (hasExplicitSearch) onSearchChange?.("")
              else setSearchQuery("")
              setPage(1)
            }}
          >
            Limpiar búsqueda
          </Button>
        ) : undefined,
      }
    : { title: emptyTitle, description: emptyDescription, action: emptyAction }
  // ── Sort toggle ──────────────────────────────────────────────────────────────
  const toggleSort = React.useCallback((key: string) => {
    if (sortKey !== key) {
      setSortKey(key)
      setSortDir("asc")
    } else if (sortDir === "asc") {
      setSortDir("desc")
    } else {
      setSortKey(null)
      setSortDir(null)
    }
    setPage(1)
  }, [sortKey, sortDir])
  return (
    <div className={cn("flex flex-col", className)}>
      {/* Toolbar — shown when there's an explicit search input, actions, or column toggle */}
      {(hasExplicitSearch || actions || enableColumnToggle || (showDensityToggle && !hideDensityToggle)) && (
        <div className={cn(
          "flex flex-col gap-3 sm:flex-row sm:items-center",
          // Sólo controles de la tabla (Columnas y/o Densidad, sin buscador ni
          // acciones): fila compacta alineada a la derecha. Sin eso el control
          // flotaba a la izquierda y dejaba una banda muerta sobre la tabla
          // (A-19; con el interruptor de densidad volvía a pasar: `justify-between`
          // con un solo hijo lo pega al borde izquierdo).
          onlyTableControls
            ? "sm:justify-end mb-2"
            : cn(
                hasExplicitSearch || showDensityToggle ? "sm:justify-between" : "sm:justify-end gap-2",
                "mb-3",
              ),
          // En móvil la densidad no se muestra: sin Columnas la fila quedaría vacía.
          onlyTableControls && !enableColumnToggle && "max-sm:hidden",
        )}>
          <div className="flex items-center gap-2">
            {hasExplicitSearch && (
              <Input
                type="search"
                placeholder={searchPlaceholder}
                value={search ?? ""}
                onChange={(e) => {
                  onSearchChange?.(e.target.value)
                  setPage(1)
                }}
                className="h-11 sm:h-8 sm:max-w-xs"
                aria-label="Buscar en la tabla"
              />
            )}
            {showDensityToggle && !hideDensityToggle && (
              <div
                role="group"
                aria-label="Densidad de la tabla"
                className="hidden sm:inline-flex rounded-(--radius) border border-[var(--color-border-control)] bg-[var(--color-surface)] p-0.5"
              >
                {([["comfortable", "Cómodo"], ["compact", "Compacto"]] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setDensity(value)}
                    aria-pressed={density === value}
                    className={cn(
                      "rounded-[calc(var(--radius)-2px)] px-2 py-1 text-xs font-medium transition-colors duration-(--duration-fast) pointer-coarse:min-h-11",
                      density === value
                        ? "bg-[var(--color-surface-2)] text-[var(--color-text)]"
                        : "text-[var(--color-text-subtle)] hover:text-[var(--color-text)]",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {enableColumnToggle && (
              // Un `DropdownMenu` no sirve aquí: Radix navega las flechas sólo
              // entre `role="menuitem"` y encierra Tab dentro del contenido, así
              // que las casillas nativas quedaban fuera de los dos mecanismos y
              // el teclado no podía marcar ninguna (UIUX-44). En un `Popover` Tab
              // recorre los controles y Space/Enter marcan cada casilla.
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" className="h-11 text-xs sm:h-8">
                    <GearSix size={14} className="mr-1" aria-hidden />
                    Columnas
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-64 p-3">
                  <p className="mb-2 text-xs font-medium text-[var(--color-text-subtle)]">Columnas visibles</p>
                  <div className="space-y-1.5">
                    {/* Sólo columnas con rótulo: la de acciones (`label: ""`) no
                        es un dato y el menú la mostraba como «_actions». */}
                    {columns
                      .filter((column) => column.toggleable !== false && column.label)
                      .map((column) => (
                        <Checkbox
                          key={column.key}
                          id={`col-${column.key}`}
                          label={column.label}
                          checked={visibleKeys.has(column.key)}
                          onChange={() => toggleColumn(column.key)}
                        />
                      ))}
                  </div>
                  {viewKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleKeys(new Set(defaultColumnKeys(columns)))
                        setSortKey(null)
                        setSortDir(null)
                      }}
                      className="mt-2 w-full rounded-[var(--radius)] px-2 py-1.5 text-xs text-[var(--color-text-subtle)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)] transition-colors"
                    >
                      Restablecer vista
                    </button>
                  )}
                </PopoverContent>
              </Popover>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}

      {/* Table */}
      <TableRoot framed={framed} scrollHint={scrollHint} data-density={density} data-sticky-col={stickyFirstColumn || undefined} className={renderMobileCard ? "hidden md:block" : undefined}>
        {/* Ocultar una columna quitaba su `<th>` pero no sus `<td>`: `renderRow`
            es del llamador y la tabla no puede filtrar sus celdas. La fila se
            corría y los valores quedaban bajo el encabezado equivocado. Como el
            contrato es que las celdas siguen el orden de `columns`, se ocultan
            por posición; el invariante de arriba avisa en desarrollo si un
            llamador rompe ese orden. */}
        {hiddenCellRules && <style>{hiddenCellRules}</style>}
        <Table className={tableClassName} data-dt={tableId} ref={tableRef}>
          {caption && <TableCaption className="sr-only">{caption}</TableCaption>}
          <TableHeader>
            <TableRow>
              {visibleColumns.map((col) => {
                // `aria-sort` sólo en la columna efectivamente ordenada (UIUX-18):
                // una columna cuya clave no está en las filas no ordena y, sin
                // esto, anunciaba «ascendente» sobre un orden arbitrario.
                const sortable = sortableKeys.has(col.key)
                const isActive = activeSortKey === col.key
                return (
                  <TableHead
                    key={col.key}
                    className={cn(col.width, col.numeric && "text-right")}
                    aria-sort={isActive ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
                    aria-label={!col.label ? "Acciones" : undefined}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={cn(
                          "inline-flex min-h-6 min-w-6 items-center gap-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11",
                          // Hereda la tipografía de `TableHead` (`th-type`): una columna
                          // ordenable y una plana se ven idénticas.
                          "hover:text-[var(--color-text)]",
                          "transition-[color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
                        )}
                        aria-label={`Ordenar por ${col.label}${isActive ? ` (${sortDir === "asc" ? "ascendente" : "descendente"})` : ""}`}
                      >
                        {col.label}
                        <SortIcon colKey={col.key} sortKey={activeSortKey} sortDir={sortDir} />
                      </button>
                    ) : (
                      col.label
                    )}
                  </TableHead>
                )
              })}
            </TableRow>
          </TableHeader>
          <TableBody ref={bodyRef}>
            {loading ? (
              Array.from({ length: Math.min(pageSize, 5) }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={visibleColumns.length} className="p-0">
                    <SkeletonRow cols={visibleColumns.length} />
                  </td>
                </tr>
              ))
            ) : paginated.length === 0 ? (
              <tr>
                <td colSpan={visibleColumns.length}>
                  <EmptyState
                    title={emptyState.title}
                    description={emptyState.description}
                    action={emptyState.action}
                    compact
                  />
                </td>
              </tr>
            ) : (
              paginated.map((row, i) => (
                <React.Fragment key={((row as { id?: string | number }).id) ?? i}>
                  {renderRow(row, i)}
                </React.Fragment>
              ))
            )}
          </TableBody>
        </Table>
      </TableRoot>

      {renderMobileCard && (
        // `grid-cols-1` = `minmax(0, 1fr)`. Sin él la pista implícita es
        // `auto`, cuyo mínimo es el min-content de la tarjeta: un correo con
        // `truncate` o un badge `whitespace-nowrap` la ensanchaban más allá del
        // pozo (+20 px en Usuarios y +27 en Recepción a 320 px), y el pozo
        // —`overflow-x-hidden`— recortaba el estado y la acción de cada tarjeta.
        <div ref={cardsRef} className="grid grid-cols-1 gap-2 md:hidden">
          {loading ? (
            Array.from({ length: Math.min(pageSize, 5) }).map((_, i) => (
              <SkeletonRow key={i} cols={2} />
            ))
          ) : paginated.length === 0 ? (
            <EmptyState
              title={emptyState.title}
              description={emptyState.description}
              action={emptyState.action}
              compact
            />
          ) : (
            paginated.map((row, i) => (
              <React.Fragment key={((row as { id?: string | number }).id) ?? i}>
                {renderMobileCard(row, i)}
              </React.Fragment>
            ))
          )}
        </div>
      )}

      {/* Pagination */}
      <Pagination
        page={safePage}
        total={totalFiltered}
        perPage={pageSize}
        onPage={setPage}
      />
    </div>
  )
}

export const DataTable = React.memo(DataTableInner) as typeof DataTableInner

// ── Sort icon helper ──────────────────────────────────────────────────────────
function SortIcon({ colKey, sortKey, sortDir }: {
  colKey:  string
  sortKey: string | null
  sortDir: SortDir
}) {
  if (sortKey !== colKey || !sortDir) {
    return <CaretUpDown size={11} className="opacity-40" />
  }
  return sortDir === "asc"
    ? <CaretUp size={11} className="text-[var(--color-primary)]" />
    : <CaretDown size={11} className="text-[var(--color-primary)]" />
}
