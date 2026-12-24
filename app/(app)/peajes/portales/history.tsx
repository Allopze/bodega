"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { EmptyState } from "@/components/ui/empty-state"
import { RowActions } from "@/components/ui/row-actions"
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import type { QueryDetail, QueryRow } from "@/lib/fleet/tolls/board"
import { plateParts, plazaName } from "@/lib/fleet/tolls/cost-view"
import { useOperation } from "@/lib/hooks/use-operation"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { formatCLP, formatDate, formatDateTime, formatQty } from "@/lib/utils"
import { requestTollQueries, stopTollQuery, testTollLogin } from "../actions"
import { isActive, operatorName, queryState, queryTarget } from "./query-label"

/** Repite lo mismo que se pidió: el mes o la prueba de ingreso. */
const retry = (q: QueryRow) =>
  q.month ? requestTollQueries({ accounts: [q.account], from: q.month, to: q.month, again: true }) : testTollLogin(q.account)
const canRetry = (q: QueryRow) => !isActive(q) && (q.status !== "done" || q.notices.length > 0)

function result(q: QueryRow): string {
  if (q.status === "running") return q.lastStep ?? "Abriendo el portal"
  if (q.status === "pending") return "Espera su turno"
  if (q.status === "cancelled") return ""
  if (q.error) return q.error
  const parts = [
    q.month === null ? "" : q.passes ? `${formatQty(q.passes)} ${q.passes === 1 ? "cobro" : "cobros"}` : "Sin cobros en el mes",
    q.notices.length ? (q.notices.length === 1 ? q.notices[0]! : `${q.notices.length} avisos`) : "",
    q.repeated.length ? `${q.repeated.length === 1 ? "1 cobro repetido" : `${q.repeated.length} cobros repetidos`} por reclamar` : "",
  ]
  return parts.filter(Boolean).join(". ")
}

/** Todo lo que se ha pedido a los portales, con lo que está en curso primero. */
export function HistoryTable({ rows }: { rows: QueryRow[] }) {
  const op = useOperation({ feedback: "toast" })
  const { setFilter } = useUrlFilters()
  const pathname = usePathname()
  const params = useSearchParams()
  const detailHref = (id: string) => {
    const next = new URLSearchParams(params)
    next.set("consulta", id)
    return `${pathname}?${next}`
  }
  if (!rows.length)
    return <EmptyState compact align="start" title="Todavía no se ha consultado ningún portal" description="Agrega el acceso de una concesionaria y prueba el ingreso antes de pedir un mes." />
  return (
    <TableRoot scrollHint>
      <Table>
        <TableCaption className="sr-only">Consultas a los portales, de la más reciente a la más antigua</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Concesionaria</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead>Resultado</TableHead>
            <TableHead>Cuándo</TableHead>
            <TableHead>La pidió</TableHead>
            <TableHead><span className="sr-only">Acciones</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((q) => (
            <TableRow key={q.id}>
              <TableCell nowrap>
                <Link href={detailHref(q.id)} scroll={false} className="font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
                  {operatorName(q.account)}
                </Link>
                <span className="block text-xs text-[var(--color-text-muted)]">{queryTarget(q)}</span>
              </TableCell>
              <TableCell nowrap><MetaBadge size="sm" meta={queryState(q)} /></TableCell>
              <TableCell className="min-w-64"><span className="line-clamp-2">{result(q)}</span></TableCell>
              <TableCell nowrap>
                {formatDateTime(q.at)}
                {q.minutes !== null && <span className="block text-xs text-[var(--color-text-muted)]">{q.minutes === 1 ? "1 minuto" : `${q.minutes} minutos`}</span>}
              </TableCell>
              <TableCell nowrap>{q.author ?? "La plataforma"}</TableCell>
              <TableCell nowrap className="text-right">
                <RowActions
                  label={`la consulta de ${operatorName(q.account)}, ${queryTarget(q)}`}
                  actions={[
                    { label: "Ver el detalle", onSelect: () => setFilter("consulta", q.id) },
                    { label: "Repetir", hidden: !canRetry(q), disabled: op.pending, onSelect: () => op.run(() => retry(q)) },
                    { label: q.status === "running" ? "Detener" : "Quitar de la cola", hidden: !isActive(q) || q.stopping, disabled: op.pending, onSelect: () => op.run(() => stopTollQuery(q.id)) },
                  ]}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableRoot>
  )
}

/** Qué hizo el servicio en una consulta: pasos, avisos, cobros por reclamar y la pantalla donde se quedó. */
export function QuerySheet({ detail }: { detail: QueryDetail | null }) {
  const { setFilter } = useUrlFilters()
  const op = useOperation({ feedback: "toast" })
  // Se cierra en el acto; la dirección se limpia después, cuando responde el servidor.
  const [closed, setClosed] = React.useState(false)
  if (!detail && closed) setClosed(false)
  const close = () => {
    setClosed(true)
    setFilter("consulta", "")
  }
  if (!detail) return null
  const { row: q, steps, hasShot } = detail
  return (
    <Sheet open={!closed} onOpenChange={(next) => { if (!next) close() }}>
      <SheetContent className="sm:max-w-2xl">
        <SheetHeader>
          <div className="min-w-0">
            <SheetTitle>{operatorName(q.account)}, {queryTarget(q).toLowerCase()}</SheetTitle>
            <SheetDescription>
              {q.author ? `La pidió ${q.author}` : "La pidió la plataforma"} · {formatDateTime(q.at)}
              {q.minutes !== null && ` · ${q.minutes === 1 ? "1 minuto" : `${q.minutes} minutos`}`}
            </SheetDescription>
          </div>
          <SheetCloseButton />
        </SheetHeader>
        <SheetBody className="space-y-5 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <MetaBadge size="sm" meta={queryState(q)} />
            {q.status === "done" && q.month !== null && <span>{q.passes ? `${formatQty(q.passes)} ${q.passes === 1 ? "cobro recibido" : "cobros recibidos"}` : "Sin cobros en el mes"}</span>}
          </p>
          {q.error && <Callout tone="danger" role="none">{q.error}</Callout>}
          {q.notices.length > 0 && (
            <section>
              <h3 className="font-semibold">Avisos</h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {q.notices.map((notice, i) => <li key={i}>{notice}</li>)}
              </ul>
            </section>
          )}
          {q.repeated.length > 0 && <Repeated items={q.repeated} />}
          {/* Si después abrió por otra salida, la falla anterior ya no importa. */}
          {hasShot && q.error && (
            <section>
              <h3 className="font-semibold">Pantalla donde se detuvo</h3>
              <a href={`/api/peajes/consultas/${q.id}/captura`} target="_blank" rel="noreferrer" className="mt-1.5 block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
                {/* Privada y con sesión: el optimizador de imágenes no puede pedirla. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/peajes/consultas/${q.id}/captura`} alt={`Portal de ${operatorName(q.account)} al momento de la falla`} className="w-full rounded-[var(--radius-md)] border border-[var(--color-border)]" />
              </a>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">Se borra a los 30 días.</p>
            </section>
          )}
          {steps.length > 0 && (
            <section>
              <h3 className="font-semibold">Lo que hizo</h3>
              <ol className="mt-1.5 space-y-1">
                {steps.map((step, i) => (
                  <li key={i} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-2">
                    <time dateTime={step.at} className="text-[var(--color-text-muted)] tabular-nums">{formatDateTime(step.at).slice(-5)}</time>
                    <span className="break-words">{step.text}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </SheetBody>
        {(canRetry(q) || (isActive(q) && !q.stopping)) && (
          <SheetFooter>
            {isActive(q) ? (
              <Button type="button" variant="secondary" loading={op.pending} onClick={() => op.run(() => stopTollQuery(q.id))}>
                {q.status === "running" ? "Detener" : "Quitar de la cola"}
              </Button>
            ) : (
              <Button type="button" loading={op.pending} onClick={() => op.run(() => retry(q), close)}>Repetir la consulta</Button>
            )}
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Repeated({ items }: { items: QueryRow["repeated"] }) {
  const invoices = [...new Set(items.map((r) => r.invoice))]
  return (
    <section>
      <h3 className="font-semibold">
        {items.length === 1 ? "1 cobro repetido" : `${items.length} cobros repetidos`} por reclamar: {formatCLP(items.reduce((sum, r) => sum + r.amount, 0))}
      </h3>
      <p className="text-[var(--color-text-muted)]">
        La misma pasada viene más de una vez en {invoices.length === 1 ? "la factura" : "las facturas"} {invoices.join(", ")}. No se suma dos veces.
      </p>
      <ul className="mt-1.5 space-y-1">
        {items.map((r, i) => (
          <li key={i}>
            <span className="font-mono">{plateParts(r.plate)?.join("-") ?? r.plate}</span> · {formatDate(r.at.slice(0, 10))} {r.at.slice(11, 16)} · {plazaName(r.point)} · {formatCLP(r.amount)}
          </li>
        ))}
      </ul>
    </section>
  )
}
