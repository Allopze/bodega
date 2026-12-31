import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableCellNum,
  TableHead,
  TableHeader,
  TableRoot,
  TableRow,
} from "@/components/ui/table"
import { monthFullLabel, monthShortLabel } from "@/lib/combustibles/control/view-helpers"
import type { QueryRow } from "@/lib/fleet/tolls/board"
import type { ReceptionCell } from "@/lib/fleet/tolls/lots"
import { monthRange } from "@/lib/fleet/tolls/months"
import { operators } from "@/lib/fleet/tolls/options"
import { formatCLP } from "@/lib/utils"
import { QueryButton } from "./controls"
import { isActive, queryState } from "./query-label"

/** Cobros recibidos por concesionaria y mes. Lo que se sale de lo normal lleva insignia; lo completo, sólo su monto. */
export function ReceptionTable({
  year,
  today,
  cells,
  queries = [],
  access = [],
}: {
  year: string
  today: string
  cells: Record<string, ReceptionCell>
  /** Última consulta de cada mes y cuentas con clave guardada: sólo para quien administra. */
  queries?: QueryRow[]
  access?: string[]
}) {
  const current = today.slice(0, 7)
  // Lo reciente primero: es lo que falta completar, y con doce columnas el último mes quedaría fuera de la vista.
  const months = Array.from({ length: 12 }, (_, i) => year + "-" + String(12 - i).padStart(2, "0")).filter((m) => m <= current)
  const accounts = Object.entries(operators)
  const lastQuery = new Map(queries.map((q) => [q.month + q.account, q]))
  return (
    <TableRoot scrollHint data-sticky-col="true">
      <Table>
        <TableCaption className="sr-only">Cobros recibidos por concesionaria, {year}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead className="sticky left-0 z-10">Concesionaria</TableHead>
            {months.map((m) => (
              <TableHead key={m} className="text-right">
                {monthShortLabel(m)}
                {accounts.every(([key]) => cells[m + key]?.official) && <span className="block text-2xs">Cerrado</span>}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {accounts.map(([key, [name]]) => (
            <TableRow key={key}>
              <TableCell nowrap className="sticky left-0 z-10 bg-[var(--color-surface)] font-medium">{name}</TableCell>
              {months.map((m) => (
                <TableCellNum key={m}>
                  <Received
                    cell={cells[m + key]}
                    open={m === current}
                    month={m}
                    account={key}
                    name={name}
                    query={lastQuery.get(m + key)}
                    canQuery={access.includes(key)}
                  />
                </TableCellNum>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableRoot>
  )
}

/** La recepción se mira por año. */
/** El año que se mira y sus vecinos. Cambiar de año cierra el detalle de una consulta, que es del año anterior. */
export function YearLinks({ year, current }: { year: string; current: string }) {
  const years = [String(+year - 1), year, ...(year < current ? [String(+year + 1)] : [])]
  return (
    <ListingToolbar
      className="mb-0"
      views={
        <ListingViews
          ariaLabel="Año"
          views={years.map((value) => ({ key: value, label: value, active: value === year, params: { anio: value, consulta: null } }))}
        />
      }
    />
  )
}

function Received({
  cell,
  open,
  month,
  account,
  name,
  query,
  canQuery,
}: {
  cell: ReceptionCell | undefined
  open: boolean
  month: string
  account: string
  name: string
  query: QueryRow | undefined
  canQuery: boolean
}) {
  const waiting = isActive(query)
  const state = query && (waiting || query.status === "failed") ? <MetaBadge size="sm" meta={queryState(query)} /> : null
  if (!cell) {
    // La consulta en curso o fallida dice más que «Falta»; la fallida se repite desde el historial.
    if (state) return state
    if (canQuery) return <QueryButton account={account} month={month} />
    return open ? <span title="Mes en curso">—</span> : <Badge variant="warning">Falta</Badge>
  }
  if (!cell.passes) return <span className="font-sans text-[var(--color-text-muted)]">Sin cobros</span>
  const { from, to } = monthRange(month)
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Link
        href={"/peajes/conciliacion?" + new URLSearchParams({ desde: from, hasta: to, cuenta: account })}
        className="underline-offset-2 hover:underline"
        aria-label={"Ver cobros de " + name + " en " + monthFullLabel(month)}
      >
        {cell.total === null ? cell.passes + " cobros" : formatCLP(cell.total)}
      </Link>
      {waiting
        ? state
        : cell.state === "incompleta" && (
            <>
              <Badge variant="signal" size="sm">Parcial</Badge>
              {canQuery && <QueryButton account={account} month={month} />}
            </>
          )}
    </span>
  )
}
