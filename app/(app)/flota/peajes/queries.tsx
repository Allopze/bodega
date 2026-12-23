"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRoot,
  TableRow,
} from "@/components/ui/table"
import { monthFullLabel } from "@/lib/combustibles/control/view-helpers"
import { operators } from "@/lib/fleet/tolls/options"
import type { QueryRow } from "@/lib/fleet/tolls/queries"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatCLP, formatDateTime } from "@/lib/utils"
import { requestTollQueries } from "./actions"

const operatorName = (account: string) => operators[account]?.[0] ?? account
const active = (q: QueryRow | undefined) => q?.status === "pending" || q?.status === "running"

/** Pide un mes de una cuenta. El resultado aparece solo: la página se actualiza mientras la cola trabaja. */
export function QueryButton({ account, month, label = "Consultar" }: { account: string; month: string; label?: string }) {
  const op = useOperation({ feedback: "toast" })
  return (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="px-0 sm:h-auto"
      loading={op.pending}
      onClick={() => op.run(() => requestTollQueries({ account, month }))}
      aria-label={`${label} ${operatorName(account)}, ${monthFullLabel(month)}`}
    >
      {label}
    </Button>
  )
}

/** Estado de la última consulta dentro de la celda del mes; nada si terminó bien. */
export function QueryState({ query }: { query: QueryRow | undefined }) {
  if (query?.status === "pending") return <Badge size="sm">En cola</Badge>
  if (query?.status === "running") return <Badge size="sm" variant="info">Consultando</Badge>
  if (query?.status === "failed") return <Badge size="sm" variant="danger">Falló</Badge>
  return null
}

/** Botón para pedir todo lo que falta del año y aviso si nadie está atendiendo la cola. */
export function QueryControls({
  year,
  missing,
  queries,
  workerAlive,
}: {
  year: string
  missing: number
  queries: QueryRow[]
  workerAlive: boolean
}) {
  const router = useRouter()
  const op = useOperation({ feedback: "toast" })
  const waiting = queries.filter(active).length
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => router.refresh(), 20_000)
    return () => clearInterval(timer)
  }, [waiting, router])
  return (
    <>
      {missing > 0 && (
        <Button
          type="button"
          size="sm"
          loading={op.pending}
          onClick={() => op.run(() => requestTollQueries({ year }))}
        >
          {missing === 1 ? "Consultar 1 mes" : `Consultar ${missing} meses`}
        </Button>
      )}
      {waiting > 0 && !workerAlive && (
        <Callout className="w-full">
          El servicio que consulta los portales no responde. Lo pedido queda en cola hasta que vuelva.
        </Callout>
      )}
    </>
  )
}

/** Consultas que piden atención: en curso, fallidas, con avisos o con cobros repetidos por reclamar. */
export function QueryTable({ queries }: { queries: QueryRow[] }) {
  const order = { running: 0, pending: 1, failed: 2, done: 3 }
  const rows = queries
    .filter((q) => q.status !== "done" || q.notices.length > 0 || q.repeated.length > 0)
    .sort((a, b) => order[a.status] - order[b.status] || b.month.localeCompare(a.month))
  if (!rows.length) return null
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Consultas por revisar</h2>
      <TableRoot scrollHint>
        <Table>
          <TableCaption>Consultas a los portales en curso, con fallas o con avisos</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Concesionaria</TableHead>
              <TableHead>Mes</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Detalle</TableHead>
              <TableHead>
                <span className="sr-only">Acción</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((q) => (
              <TableRow key={q.id}>
                <TableCell nowrap className="font-medium">{operatorName(q.account)}</TableCell>
                <TableCell nowrap>{monthFullLabel(q.month)}</TableCell>
                <TableCell nowrap>
                  {q.status === "done" ? (
                    q.notices.length > 0 ? <Badge size="sm" variant="signal">Parcial</Badge> : <Badge size="sm" variant="success">Recibido</Badge>
                  ) : (
                    <QueryState query={q} />
                  )}
                </TableCell>
                <TableCell className="min-w-72">
                  <Detail query={q} />
                </TableCell>
                <TableCell>
                  {(q.status === "failed" || q.notices.length > 0) && !active(q) && (
                    <QueryButton account={q.account} month={q.month} label="Reintentar" />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>
    </section>
  )
}

function Detail({ query: q }: { query: QueryRow }) {
  if (q.status === "pending") return <>Pedida el {formatDateTime(q.at)}</>
  if (q.status === "running") return <>Empezó el {formatDateTime(q.at)}</>
  const lines = [...(q.error ? [q.error] : []), ...q.notices]
  const invoices = [...new Set(q.repeated.map((r) => r.invoice))]
  return (
    <div className="space-y-1">
      {lines.slice(0, 1).map((line) => (
        <p key={line}>{line}</p>
      ))}
      {lines.length > 1 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
            {lines.length === 2 ? "1 aviso más" : `${lines.length - 1} avisos más`}
          </summary>
          <ul className="mt-1 space-y-1">
            {lines.slice(1).map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </details>
      )}
      {q.repeated.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
            {q.repeated.length === 1 ? "1 cobro repetido" : `${q.repeated.length} cobros repetidos`} por reclamar ·{" "}
            {formatCLP(q.repeated.reduce((sum, r) => sum + r.amount, 0))} · {invoices.length === 1 ? "factura" : "facturas"}{" "}
            {invoices.join(", ")}
          </summary>
          <ul className="mt-1 space-y-1">
            {q.repeated.map((r, i) => (
              <li key={i}>
                <span className="font-mono">{r.plate}</span> · {r.at.replace("T", " ")} · {r.point} · {formatCLP(r.amount)}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-xs text-muted-foreground">{formatDateTime(q.at)}</p>
    </div>
  )
}
