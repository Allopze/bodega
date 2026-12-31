"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { DataTable } from "@/components/ui/data-table"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { TableCell, TableRow } from "@/components/ui/table"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { formatReading, plural } from "@/lib/mantencion/format"
import { nameKey } from "@/lib/mantencion/normalize"
import type { ScheduleListRow } from "@/lib/services/mantencion/schedules"

type Row = ScheduleListRow & Record<string, unknown>

/**
 * Los intervalos llevan su unidad (`40.000 km`), así que no hace falta una columna «Unidad». Para ordenar por
 * «Intervalos» el orden es por unidad y después por el intervalo base: km y h no se mezclan (UI-PAU-7).
 */
const COLUMNS = [
  { key: "name", label: "Pauta", sortable: true },
  { key: "intervals", label: "Intervalos", sortValue: (row: Row) => `${row.unit}${String(row.intervals[0] ?? 0).padStart(9, "0")}`, sortable: true },
  { key: "itemCount", label: "Ítems", sortable: true, numeric: true },
  { key: "equipmentCount", label: "Equipos", sortable: true, numeric: true },
  { key: "hasBrandRules", label: "Reglas por marca", sortable: true, sortValue: (row: Row) => (row.hasBrandRules ? 1 : 0) },
]

/** Los intervalos con su unidad; cada uno no se parte al envolver la línea. */
function IntervalList({ row }: { row: Row }) {
  return (
    <>
      {row.intervals.map((value, index) => (
        <span key={value} className="whitespace-nowrap">{index > 0 && " · "}{formatReading(value, row.unit)}</span>
      ))}
    </>
  )
}

/** Una pauta sin ítems no sirve para registrar una preventiva: se marca en la lista (auditoría 2026-11-13, M15). */
function EmptyScheduleBadge({ row }: { row: Row }) {
  return row.itemCount === 0 ? <Badge variant="warning" className="ml-2 align-middle">Sin ítems</Badge> : null
}

/** La búsqueda de pautas: todas las palabras del término deben aparecer en el nombre, sin tildes ni mayúsculas. */
export function matchesScheduleSearch(row: ScheduleListRow, query: string): boolean {
  const needle = nameKey(query)
  if (!needle) return true
  const haystack = nameKey(row.name)
  return needle.split(" ").every((part) => haystack.includes(part))
}

/**
 * Lista de pautas. La búsqueda va junto a la lista y viaja en la URL (`?q=`), como en OT: hay pocas pautas, así que
 * filtra en cliente sobre lo ya cargado. Cada nombre abre su editor.
 */
export function SchedulesTable({ rows }: { rows: ScheduleListRow[] }) {
  const searchParams = useSearchParams()
  const { setFilter, setFilters } = useUrlFilters()
  const q = searchParams.get("q") ?? ""
  const visible = rows.filter((row) => matchesScheduleSearch(row, q))
  const chips: ActiveFilterChip[] = q ? [{ key: "q", label: "Búsqueda", value: q, displayValue: q, inBar: true }] : []
  return (
    <DataTable
      toolbar={(
        <ListingToolbar
          search={(
            <FilterSearchInput
              param="q"
              pageKeys={[]}
              placeholder="Nombre de la pauta"
              ariaLabel="Buscar pautas por nombre"
              className="h-11 w-full pl-8 text-xs sm:h-8 sm:w-72"
            />
          )}
          activeChips={chips}
          onRemoveChip={(key) => setFilter(key, null)}
          onClearAll={() => setFilters({ q: null })}
        />
      )}
      caption="Pautas de mantención"
      columns={COLUMNS}
      rows={visible as Row[]}
      searchKeys={["name"]}
      disableInternalSearch
      hideDensityToggle
      emptyTitle={q ? "Ninguna pauta coincide con la búsqueda" : "Todavía no hay pautas"}
      emptyDescription={q ? "Prueba con otro nombre o quita la búsqueda." : "Crea la primera con «Nueva pauta» y asígnala a los equipos."}
      renderRow={(raw) => {
        const row = raw as Row
        return (
          <TableRow key={row.id}>
            <TableCell>
              <Link href={`/mantencion/pautas/${row.id}`} className="font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline">{row.name}</Link>
              {row.dirty && <Badge variant="warning" className="ml-2 align-middle">Cambios sin publicar</Badge>}
              <EmptyScheduleBadge row={row} />
            </TableCell>
            <TableCell className="font-mono text-sm"><IntervalList row={row} /></TableCell>
            <TableCell className="text-right font-mono tabular-nums">{row.itemCount}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{row.equipmentCount}</TableCell>
            {/* Texto, no una insignia «No» por fila: lo habitual es no tener reglas y repetirlo era ruido. */}
            <TableCell>{row.hasBrandRules ? "Con reglas" : <><span aria-hidden className="text-[var(--color-text-subtle)]">—</span><span className="sr-only">Sin reglas por marca</span></>}</TableCell>
          </TableRow>
        )
      }}
      renderMobileCard={(raw) => {
        const row = raw as Row
        return (
          <Link key={row.id} href={`/mantencion/pautas/${row.id}`} className="block rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 hover:bg-[var(--color-surface-2)]">
            <p className="font-semibold text-[var(--color-primary-ink)]">
              {row.name}
              {row.dirty && <Badge variant="warning" className="ml-2 align-middle">Cambios sin publicar</Badge>}
              <EmptyScheduleBadge row={row} />
            </p>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              <IntervalList row={row} /> · {plural(row.itemCount, "ítem", "ítems")} · {plural(row.equipmentCount, "equipo", "equipos")}{row.hasBrandRules ? " · con reglas por marca" : ""}
            </p>
          </Link>
        )
      }}
    />
  )
}
