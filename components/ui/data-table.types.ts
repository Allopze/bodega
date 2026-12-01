import * as React from "react"

export interface ColumnDef {
  key:            string
  label:          string
  sortable?:      boolean
  /**
   * Valor por el que se ordena la columna. Sin él se ordena por `row[key]`, y
   * esa clave tiene que existir en la fila: en TI 15 de 19 columnas ordenables
   * usaban una clave de presentación (`worker`, `type`) que la fila no traía
   * (`workerName`, `typeName`). El comparador recibía `undefined`, devolvía un
   * orden arbitrario y `aria-sort` anunciaba "ascendente" igual.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- la columna no conoce el tipo de fila del llamador
  sortValue?:     (row: any) => string | number | null | undefined
  /** If true, renders with TableCellNum styles (mono, right-aligned) */
  numeric?:       boolean
  /** Width hint (Tailwind class, e.g. "w-32") */
  width?:         string
  /** Default visibility state when column toggle is enabled */
  defaultVisible?: boolean
  /**
   * `false` deja la columna siempre visible y fuera del menú «Columnas».
   * Para columnas estructurales (acciones, selección) que no deben poder
   * desaparecer ni mostrar su id interno como rótulo.
   */
  toggleable?: boolean
}

export interface DataTableProps<T extends Record<string, unknown>> {
  /** Nombre accesible de la tabla, expuesto como `<caption>` visualmente oculto. */
  caption:      string
  columns:      ColumnDef[]
  rows:         T[]
  /** Keys to include in full-text search */
  searchKeys:   (keyof T)[]
  /** Explicit search query — when provided, the DataTable uses this value instead of the header context search */
  search?:      string
  /** Callback when internal search changes (only used when search prop is provided) */
  onSearchChange?: (value: string) => void
  /** Render a <tr> for a given row. Receives the row + the columns list. */
  renderRow:    (row: T, index: number) => React.ReactNode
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
   * Filas por página del paginador **interno** (cliente). Cuando la página ya
   * pagina en el servidor, debe igualar ese tamaño de página: si es menor, la
   * tabla parte la página del servidor en dos y esconde el resto tras un
   * segundo paginador — dos paginadores con totales distintos. Pasa la misma
   * constante de `@/lib/constants` que usa el `page.tsx`.
   */
  pageSize?:    number
  searchPlaceholder?: string
  className?:   string
  /** Optional table-layout override for dense, responsive catalog views. */
  tableClassName?: string
  /** Content rendered in the header toolbar (right side) */
  actions?:     React.ReactNode
  /** When true renders skeleton rows instead of EmptyState — prevents "no results" flash during load */
  loading?:     boolean
  /** When true, disables the in-memory text filter and its toolbar input. */
  disableInternalSearch?: boolean
  /**
   * Cuando la página ordena en el servidor y las columnas no son `sortable`,
   * ignora un `_sort`/`_dir` viejo de la URL: sin esto la tabla ordenaría solo
   * la página cargada y contradiría el orden del servidor.
   */
  disableSort?: boolean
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
