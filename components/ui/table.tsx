import * as React from "react"
import { cn } from "@/lib/utils"

/* ── Table root — horizontal scroll on narrow viewports ───────────────────── */
interface TableRootProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * Acota la altura y habilita scroll vertical propio, lo que hace que la
   * cabecera sticky de `TableHeader` funcione de verdad.
   *
   * Sin esto el sticky es un no-op: `overflow-x-auto` ya establece un contenedor
   * de scroll, así que el `<thead>` se posiciona respecto a ÉL y no respecto a la
   * página — y con altura automática ese contenedor no tiene rango de scroll.
   * Usar en listados largos (>20 filas visibles); innecesario si hay paginación.
   */
  stickyHeader?: boolean
  /**
   * `false` quita el marco propio (borde, radio y fondo) cuando la tabla vive
   * dentro de otra superficie (`Card`, `Section`, `<details>`): dos marcos
   * concéntricos con el mismo radio son una tarjeta dentro de una tarjeta
   * (auditoría UI/UX Control operacional 2026-11-13, §8). Por defecto `true`.
   */
  framed?: boolean
  /**
   * Pista de que la tabla sigue de lado: un desvanecido en el borde hacia el que
   * queda contenido oculto (a la derecha al inicio, a la izquierda tras desplazar).
   * Sólo CSS (`scroll-timeline`): sin JS, sin salto de layout y sin movimiento
   * propio (la opacidad sigue al desplazamiento, así que `prefers-reduced-motion`
   * no tiene nada que apagar). Con la primera columna fija (`data-sticky-col`),
   * la pista izquierda es una sombra junto a esa columna. Un navegador sin
   * `animation-timeline` no la dibuja. Apagada por defecto. `className` y `ref`
   * siguen yendo a la región desplazable; la pista vive en un contenedor que la
   * envuelve.
   */
  scrollHint?: boolean
}

/**
 * Reglas de `scrollHint`. Van en un `<style>` con `href` + `precedence`: React lo
 * sube al `<head>` una sola vez aunque haya varias tablas, sin tocar la hoja
 * global. Todas cuelgan de `[data-scroll-hint-root]`.
 */
const SCROLL_HINT_CSS = `
@supports (animation-timeline: scroll()) {
  [data-scroll-hint-root] { timeline-scope: --table-scroll-x; }
  [data-scroll-hint-root] > [role="region"] { scroll-timeline: --table-scroll-x x; }
  [data-scroll-hint-root] > [data-scroll-hint-edge] { position: absolute; top: 0; bottom: 0; width: 1.5rem; pointer-events: none; opacity: 0; }
  [data-scroll-hint-root] > [data-scroll-hint-edge="start"] {
    left: 0;
    background: linear-gradient(to right, color-mix(in oklab, var(--color-overlay) 45%, transparent), transparent);
    animation: table-scroll-hint-start linear both; animation-timeline: --table-scroll-x;
  }
  [data-scroll-hint-root] > [data-scroll-hint-edge="end"] {
    right: 0;
    background: linear-gradient(to left, color-mix(in oklab, var(--color-overlay) 45%, transparent), transparent);
    animation: table-scroll-hint-end linear both; animation-timeline: --table-scroll-x;
  }
  [data-scroll-hint-root][data-framed] > [data-scroll-hint-edge] { top: 1px; bottom: 1px; }
  [data-scroll-hint-root][data-framed] > [data-scroll-hint-edge="start"] { left: 1px; border-radius: var(--radius-2xl) 0 0 var(--radius-2xl); }
  [data-scroll-hint-root][data-framed] > [data-scroll-hint-edge="end"] { right: 1px; border-radius: 0 var(--radius-2xl) var(--radius-2xl) 0; }
  /* Con la primera columna fija, el desvanecido izquierdo taparía el identificador: la pista es una sombra en el borde
     derecho de esa columna, con la línea de tiempo anónima de la región que la desplaza. */
  [data-scroll-hint-root]:has(> [data-sticky-col="true"]) > [data-scroll-hint-edge="start"] { display: none; }
  [data-scroll-hint-root] > [data-sticky-col="true"] :is(thead, tbody) > tr > :first-child {
    animation: table-scroll-hint-sticky linear both; animation-timeline: scroll(nearest x);
  }
}
@keyframes table-scroll-hint-start { 0% { opacity: 0; } 8%, 100% { opacity: 1; } }
@keyframes table-scroll-hint-end { 0%, 92% { opacity: 1; } 100% { opacity: 0; } }
@keyframes table-scroll-hint-sticky { 0% { box-shadow: none; } 8%, 100% { box-shadow: 6px 0 8px -6px var(--color-overlay); } }
`

const TableRoot = React.forwardRef<HTMLDivElement, TableRootProps>(
  ({ scrollHint = false, ...props }, ref) => {
    const region = <TableRegion ref={ref} {...props} />
    if (!scrollHint) return region
    return (
      <div data-scroll-hint-root="" data-framed={props.framed === false ? undefined : ""} className="relative">
        <style href="table-scroll-hint" precedence="default">{SCROLL_HINT_CSS}</style>
        {region}
        <span aria-hidden data-scroll-hint-edge="start" />
        <span aria-hidden data-scroll-hint-edge="end" />
      </div>
    )
  },
)
TableRoot.displayName = "TableRoot"

const TableRegion = React.forwardRef<HTMLDivElement, Omit<TableRootProps, "scrollHint">>(
  ({ className, stickyHeader = false, framed = true, ...props }, ref) => {
    const innerRef = React.useRef<HTMLDivElement | null>(null)
    const [overflowing, setOverflowing] = React.useState(false)

    React.useImperativeHandle(ref, () => innerRef.current as HTMLDivElement)

    React.useEffect(() => {
      const node = innerRef.current
      if (!node) return
      const measure = () => setOverflowing(node.scrollWidth > node.clientWidth + 1)
      measure()
      node.addEventListener("scroll", measure, { passive: true })
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
      observer?.observe(node)
      if (node.firstElementChild) observer?.observe(node.firstElementChild)
      window.addEventListener("resize", measure)
      return () => {
        node.removeEventListener("scroll", measure)
        observer?.disconnect()
        window.removeEventListener("resize", measure)
      }
    }, [])

    return (
      <div
        ref={innerRef}
        // UI-03 (auditoría 2026-09-05): Axe detectaba esta región desplazable
        // sin contenido enfocable: `overflow-x-auto` crea un scroll que el
        // teclado no puede atravesar cuando la tabla no tiene enlaces ni botones.
        // `tabIndex={0}` permite enfocar y desplazarse con flechas; `aria-label`
        // se puede sobrescribir desde el consumer.
        //
        // UIUX-144: con `tabIndex` y el nombre fijos, toda tabla era parada de
        // Tab y landmark «Tabla con desplazamiento horizontal» aunque no
        // desbordara —una tabla de 1128 px en un pozo de 1128 px no desplaza
        // nada—, y con 3–4 tablas por pantalla el mismo landmark se anunciaba
        // 3–4 veces. La parada y el nombre por defecto existen ahora sólo cuando
        // hay algo que desplazar, que es también cuando WCAG 2.1.1 los exige. Un
        // `aria-label` del consumidor sigue nombrando la región siempre.
        tabIndex={overflowing ? 0 : undefined}
        role="region"
        aria-label={overflowing ? "Tabla con desplazamiento horizontal" : undefined}
        data-scrollable={overflowing ? "" : undefined}
        data-table-scroll=""
        className={cn(
          // `relative` es lo que hace que el recorte funcione de verdad: sin un
          // ancestro posicionado, los descendientes `absolute` —como el
          // `.sr-only` de una cabecera de acciones— toman el <html> como bloque
          // contenedor, ESCAPAN a este overflow y arrastran el ancho del
          // documento. Eso producía 676px de scroll horizontal en un viewport de
          // 390px (auditoría 2026-07-24, A-7).
          "relative w-full overflow-x-auto overscroll-x-contain",
          stickyHeader && "max-h-[70vh] overflow-y-auto overscroll-y-contain",
          framed && "rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)]",
          className,
        )}
        {...props}
      />
    )
  },
)
TableRegion.displayName = "TableRegion"

const Table =React.forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement>>(
  ({ className, ...props }, ref) => (
    <table
      ref={ref}
      className={cn("w-full caption-bottom text-sm border-collapse", className)}
      {...props}
    />
  )
)
Table.displayName = "Table"

const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <thead
      ref={ref}
      className={cn(
        "border-b border-[var(--color-border-strong)]",
        // Sólo tiene efecto cuando el TableRoot acota su altura (stickyHeader).
        // Inerte en cualquier otro caso, así que es seguro tenerlo siempre.
        "sticky top-0 z-10",
        className,
      )}
      {...props}
    />
  )
)
TableHeader.displayName = "TableHeader"

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tbody
      ref={ref}
      className={cn("divide-y divide-[var(--color-border)]", className)}
      {...props}
    />
  )
)
TableBody.displayName = "TableBody"

const TableFooter = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tfoot
      ref={ref}
      className={cn("border-t border-[var(--color-border-strong)] font-medium", className)}
      {...props}
    />
  )
)
TableFooter.displayName = "TableFooter"

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn(
        "transition-colors duration-[var(--duration-fast)]",
        "hover:bg-[var(--color-surface-2)]",
        "data-[selected=true]:bg-[var(--color-primary-tint)]",
        className,
      )}
      {...props}
    />
  )
)
TableRow.displayName = "TableRow"

const TableHead = React.forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement>>(
  ({ className, children, scope = "col", ...props }, ref) => (
    <th
      ref={ref}
      scope={scope}
      className={cn(
        // `th-type` es la fuente única de la tipografía de cabecera (caja de
        // oración, 12px, peso 500): el mismo tratamiento que el botón de orden
        // de DataTable, así una columna ordenable y una plana se ven iguales.
        "px-4 py-3 text-left th-type",
        "whitespace-nowrap",
        "bg-(--color-surface-2) border-b border-(--color-border)",
        className,
      )}
      {...props}
    >
      {children}
    </th>
  )
)
TableHead.displayName = "TableHead"

interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  /**
   * Para códigos, cantidad + unidad y fechas: no se parten en dos líneas
   * («OC-» / «2026-» / «0057») y los dígitos alinean (`tabular-nums`). La tabla
   * ya vive en un contenedor con scroll horizontal.
   */
  nowrap?: boolean
}

const TableCell = React.forwardRef<HTMLTableCellElement, TableCellProps>(
  ({ className, nowrap = false, ...props }, ref) => (
    <td
      ref={ref}
      className={cn(
        "px-4 py-3 text-sm text-[var(--color-text)] align-middle",
        nowrap && "whitespace-nowrap tabular-nums",
        className,
      )}
      {...props}
    />
  )
)
TableCell.displayName = "TableCell"

/** Numeric table cell — monospace, right-aligned for quantities/money. Una
 *  cifra nunca se parte en dos líneas («1.000» arriba y «L» abajo): la tabla
 *  ya vive en un contenedor con scroll horizontal. */
const TableCellNum = React.forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <td
      ref={ref}
      className={cn(
        "px-4 py-3 text-sm text-[var(--color-text)] text-right align-middle",
        "font-mono tabular-nums whitespace-nowrap",
        className,
      )}
      {...props}
    />
  )
)
TableCellNum.displayName = "TableCellNum"

const TableCaption = React.forwardRef<HTMLTableCaptionElement, React.HTMLAttributes<HTMLTableCaptionElement>>(
  ({ className, ...props }, ref) => (
    <caption
      ref={ref}
      className={cn("mt-3 text-xs text-[var(--color-text-subtle)]", className)}
      {...props}
    />
  )
)
TableCaption.displayName = "TableCaption"

export {
  TableRoot, Table, TableHeader, TableBody, TableFooter,
  TableRow, TableHead, TableCell, TableCellNum, TableCaption,
}
