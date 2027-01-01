import * as React from "react"

/** Lo que un comparador de columna sabe ordenar. `Date` e ISO-8601 (`YYYY-MM-DD…`) se comparan cronológicamente. */
export type SortValue = string | number | boolean | Date | null | undefined

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- por defecto la columna no conoce el tipo de fila del llamador; `DataTableProps<T>` la especializa
export interface ColumnDef<T = any> {
  key: string
  label: string
  sortable?: boolean
  /**
  * Valor por el que se ordena una columna calculada —cuyo `key` es de
   * presentación y no existe en la fila—. Es la forma tipada de `sortValue`:
   * úsala en las columnas nuevas.
   */
  accessor?:
  (row: T) => SortValue
  /**
  * Valor por el que se ordena la columna. Sin él se ordena por `row[key]`, y
   * esa clave tiene que existir en la fila: en TI 15 de 19 columnas ordenables
   * usaban una clave de presentación (`worker`, `type`) que la fila no traía
   * (`workerName`, `typeName`). El comparador recibía `undefined`, devolvía un
   * orden arbitrario y `aria-sort` anunciaba "ascendente" igual.
   */
  sortValue?:
  (row: T) => SortValue
  /** If true, renders with TableCellNum styles (mono, right-aligned) */
  numeric?: boolean
  /** Width hint (Tailwind class, e.g. "w-32") */
  width?: string
  /** Default visibility state when column toggle is enabled */
  defaultVisible?: boolean
  /**
  * `false` deja la columna siempre visible y fuera del menú «Columnas».
   * Para columnas estructurales (acciones, selección) que no deben poder
   * desaparecer ni mostrar su id interno como rótulo.
   */
  toggleable?: boolean
}

export interface DataTableProps<T> {
  /** Nombre accesible de la tabla, expuesto como `<caption>` visualmente oculto. */
  caption: string
  columns: ColumnDef<T>[]
  rows: T[]
  /** Keys to include in full-text search */
  searchKeys:   (keyof T)[]
  /** Explicit search query — when provided, the DataTable uses this value instead of the header context search */
  search?: string
  /** Callback when internal search changes (only used when search prop is provided) */
  onSearchChange?: (value: string) => void
  /** Render a <tr> for a given row. Receives the row + the columns list. */
  renderRow:
  (row: T, index: number) => React.ReactNode
  /** Optional compact rendering for narrow screens. */
  renderMobileCard?: (row: T, index: number) => React.ReactNode
  /**
  * E-4: congela la primera columna al hacer scroll horizontal, para que el
   * identificador de la fila no se pierda. Sólo tiene sentido en tablas anchas
   * (8+ columnas); en las estrechas no hay scroll que compensar.
   */
  stickyFirstColumn?: boolean
  /**
  * `false` quita el marco de la tabla cuando ya está dentro de una superficie
   * (`Card`, `Section`): ver `TableRoot.framed`. Por defecto `true`.
   */
  framed?: boolean
  /** Pista de desplazamiento horizontal en el borde: ver `TableRoot.scrollHint`. Por defecto `false`. */
  scrollHint?: boolean
  emptyTitle?:  string
  emptyDescription?: string
  emptyAction?: React.ReactNode
  /**
   * Cuando la búsqueda (no la falta de datos) deja la tabla vacía, dice «Sin resultados» y ofrece
   * limpiarla en vez del vacío propio. Quien ya redacta ese caso en `emptyTitle` no lo necesita.
   */
  explainEmptySearch?: boolean
  /**
  * Filas por página del paginador **interno** (cliente). Cuando la página ya
   * pagina en el servidor, debe igualar ese tamaño de página: si es menor, la
   * tabla parte la página del servidor en dos y esconde el resto tras un
   * segundo paginador — dos paginadores con totales distintos. Pasa la misma
   * constante de `@/lib/constants` que usa el `page.tsx`.
   */
  pageSize?: number
  /**
   * Los criterios que decidieron `rows`, en una cadena. Cuando cambia, el paginador interno vuelve a la primera página. Es
   * para filtros que se aplican fuera de la tabla: remontarla con `key` también desmontaba su `toolbar` y soltaba el foco.
   */
  pageResetKey?: string
  searchPlaceholder?: string
  className?:   string
  /** Optional table-layout override for dense, responsive catalog views. */
  tableClassName?: string
  /** Content rendered in the header toolbar (right side) */
  actions?:
  React.ReactNode
  /**
   * La barra del listado (`ListingToolbar`, o el componente de filtros que la renderiza). La tabla la pinta encima y le
   * pasa su densidad y su menú «Columnas», en vez de abrir una franja propia para ellos. Úsala cuando la barra gobierna
   * sólo esta tabla; si alimenta varias, va fuera y cada tabla conserva sus controles.
   */
  toolbar?: React.ReactNode
  /** When true renders skeleton rows instead of EmptyState — prevents "no results" flash during load */
  loading?: boolean
  /** When true, disables the in-memory text filter and its toolbar input. */
  disableInternalSearch?: boolean
  /**
  * Cuando la página ordena en el servidor y las columnas no son `sortable`,
   * ignora un `_sort`/`_dir` viejo de la URL: sin esto la tabla ordenaría solo
   * la página cargada y contradiría el orden del servidor.
   */
  disableSort?: boolean
  /**
   * Orden resuelto en el servidor, para listas que también paginan ahí: la tabla pinta `rows` tal cual, marca la columna
   * y avisa del clic. Sin esto sólo ordenaría las filas de la página en pantalla.
   */
  serverSort?: { key: string | null; dir: SortDir; onChange: (key: string | null, dir: SortDir) => void }
  /** When true, adds a "Columnas" dropdown menu allowing users to toggle column visibility */
  enableColumnToggle?: boolean
  /**
  * When true, hides the "Cómodo / Compacto" density toggle in the toolbar.
   * The global `data-density` attribute still applies if the user already
   * chose compact elsewhere — only the control disappears. Use on lists where
   * density is irrelevant (e.g. request lists that aren't operated row-by-row).
   */
  hideDensityToggle?: boolean
  /**
  * E-2: key to persist column visibility and sort state in URL search params.
   * When provided, visible columns and sort direction survive navigation and
   * are shareable via URL. Params: `${viewKey}_cols`, `${viewKey}_sort`, `${viewKey}_dir`.
   */
  viewKey?: string
  /** When true, enables checkbox row selection */
  enableRowSelection?: boolean
  /** Function to extract unique key for a row (defaults to row.id) */
  getRowKey?: (row: T) => string
  /** Selected row keys when controlled */
  selectedRowKeys?: string[]
  /** Called when row selection changes */
  onSelectionChange?: (selectedKeys: string[]) => void
  /** Render custom action component for selected rows (e.g. Export selected) */
  onSelectionExport?: (selectedRows: T[]) => React.ReactNode
  /**
  * Called whenever the filtered + paginated row set changes (search, sort,
   * page). Pass a stable (useCallback) reference — an inline arrow function
   * changes identity every render and re-fires the effect needlessly.
   */
  onVisibleRowsChange?: (rows: T[]) => void
}

export type SortDir = "asc" | "desc" | null

/**
 * `true` si la columna puede ordenar de verdad: tiene `accessor`/`sortValue` o
 * su `key` existe en alguna fila. Antes se miraba sólo la primera: si esa fila
 * no traía el campo (opcional, omitido por venir vacío) la columna entera
 * perdía el orden aunque el resto lo tuviera.
 */
export function isSortableColumn<T>(column: ColumnDef<T>, rows: readonly T[]): boolean {
  if (!column.sortable) return false
  if (column.accessor || column.sortValue) return true
  return rows.some((row) => row != null && typeof row === "object" && column.key in (row as Record<string, unknown>))
}
