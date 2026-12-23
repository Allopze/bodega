import type { ReactNode } from "react"
import Link from "next/link"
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
import { monthRange } from "@/lib/fleet/tolls/months"
import type { ReceptionCell } from "@/lib/fleet/tolls/lots"
import { operators } from "@/lib/fleet/tolls/options"
import type { QueryRow } from "@/lib/fleet/tolls/queries"
import { formatCLP, formatDateTime } from "@/lib/utils"
import { QueryButton, QueryState } from "./queries"

/** Cobros recibidos por concesionaria y mes. Lo que se sale de lo normal lleva insignia; lo completo, sólo su monto. */
export function ReceptionTable({
  year,
  today,
  account,
  cells,
  receivedAt,
  queries = [],
  access = [],
  children,
}: {
  year: string
  today: string
  account: string
  cells: Record<string, ReceptionCell>
  receivedAt: string | null
  /** Última consulta de cada mes y cuentas con clave guardada: sólo para quien administra. */
  queries?: QueryRow[]
  access?: string[]
  children?: ReactNode
}) {
  const current = today.slice(0, 7)
  // Lo reciente primero: es lo que falta completar, y con doce columnas el último mes quedaría fuera de la vista.
  const months = Array.from({ length: 12 }, (_, i) => year + "-" + String(12 - i).padStart(2, "0")).filter((m) => m <= current)
  const accounts = Object.entries(operators).filter(([key]) => !account || key === account)
  const missing = months
    .filter((m) => m < current)
    .flatMap((m) => accounts.filter(([key]) => !cells[m + key] || cells[m + key]!.state === "incompleta")).length
  const lastQuery = new Map(queries.map((q) => [q.month + q.account, q]))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {receivedAt ? "Últimos cobros recibidos el " + formatDateTime(receivedAt) + ". " : "Todavía no se reciben cobros. "}
          {missing > 0 &&
            (missing === 1 ? "Falta completar 1 mes de una cuenta." : "Faltan por completar " + missing + " meses, sumando todas las cuentas.")}
        </p>
        {children}
      </div>
      <TableRoot scrollHint data-sticky-col="true">
        <Table>
          <TableCaption>Cobros recibidos por concesionaria, {year}</TableCaption>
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
    </div>
  )
}

/** La recepción se mira por año, no por el período del informe. */
export function YearLinks({ year, current, account }: { year: string; current: string; account: string }) {
  const link = (to: number, label: string) => (
    <Link
      className="inline-flex min-h-11 items-center underline-offset-2 hover:underline sm:min-h-9"
      href={"/flota/peajes?" + new URLSearchParams({ vista: "recepcion", anio: String(to), ...(account && { cuenta: account }) })}
    >
      {label}
    </Link>
  )
  return (
    <nav aria-label="Año" className="flex items-center gap-4 text-sm">
      {link(+year - 1, "Ver " + (+year - 1))}
      <span aria-current="page" className="font-semibold">{year}</span>
      {year < current && link(+year + 1, "Ver " + (+year + 1))}
    </nav>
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
  const state = <QueryState query={query} />
  const waiting = query?.status === "pending" || query?.status === "running"
  if (!cell) {
    // La consulta en curso o fallida dice más que «Falta»; la fallida se reintenta desde la lista de abajo.
    if (waiting || query?.status === "failed") return state
    if (canQuery) return <QueryButton account={account} month={month} />
    return open ? <span title="Mes en curso">—</span> : <Badge variant="warning">Falta</Badge>
  }
  if (!cell.passes) return <span className="text-muted-foreground">Sin cobros</span>
  const { from, to } = monthRange(month)
  const filters = new URLSearchParams({ vista: "conciliacion", desde: from, hasta: to, cuenta: account })
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Link
        href={"/flota/peajes?" + filters}
        className="underline-offset-2 hover:underline"
        aria-label={"Ver cobros de " + name + " en " + monthFullLabel(month)}
      >
        {cell.total === null ? cell.passes + " cobros" : formatCLP(cell.total)}
      </Link>
      {waiting ? (
        state
      ) : cell.state === "incompleta" && (
        <>
          <Badge variant="signal" size="sm">Parcial</Badge>
          {canQuery && <QueryButton account={account} month={month} />}
        </>
      )}
    </span>
  )
}
