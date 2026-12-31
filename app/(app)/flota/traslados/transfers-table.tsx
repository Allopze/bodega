"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { CaretDown } from "@phosphor-icons/react"
import { TransferButton } from "@/components/fleet/transfer/transfer-button"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/ui/data-table"
import { TableCell, TableRow } from "@/components/ui/table"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import type { TransferListRow } from "@/lib/services/fleet-transfers"
import { formatDate } from "@/lib/utils"
import { VoidTransferDialog } from "./void-transfer-dialog"

// Un tipo (no la interfaz) para que sea asignable al `Record<string, unknown>` de DataTable; `search` junta lo
// que la barra superior filtra: folio, códigos, patentes, faenas, motivo y quién autorizó.
type Row = { [K in keyof TransferListRow]: TransferListRow[K] } & { search: string }

const COLUMNS = [
  { key: "folio", label: "Folio", sortable: true },
  { key: "effectiveDate", label: "Fecha", sortable: true },
  { key: "items", label: "Equipos", sortable: false },
  { key: "toWorksiteName", label: "A la faena", sortable: true },
  { key: "reason", label: "Motivo", sortable: false },
  { key: "authorizedBy", label: "Autorizado por", sortable: true },
  { key: "createdByName", label: "Registrado por", sortable: true },
  { key: "_actions", label: "Acciones", sortable: false, toggleable: false },
]

function searchTextOf(row: TransferListRow): string {
  return [
    row.folio, row.toWorksiteName, row.reason, row.authorizedBy, row.createdByName,
    ...row.items.flatMap((item) => [item.code, item.plate, item.fromWorksiteName]),
  ].filter(Boolean).join(" ")
}

function VoidedBadge({ row }: { row: TransferListRow }) {
  if (!row.voidedAt) return null
  return <Badge variant="danger" title={row.voidReason ?? undefined}>Anulado</Badge>
}

const MAX_INLINE_ITEMS = 2

function Items({ row }: { row: TransferListRow }) {
  const { items } = row
  if (items.length <= MAX_INLINE_ITEMS) {
    return (
      <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={item.vehicleId} className="flex flex-wrap items-baseline gap-x-2">
            <VehicleIdentity code={item.code} plate={item.plate} href={vehicleFichaHref(item.vehicleId)} />
            <span className="text-xs text-[var(--color-text-muted)]">desde {item.fromWorksiteName}</span>
          </li>
        ))}
      </ul>
    )
  }
  const groups = new Map<string, { id: string; origin: string; list: TransferListRow["items"] }>()
  for (const item of items) {
    const group = groups.get(item.fromWorksiteId)
    if (group) group.list.push(item)
    else groups.set(item.fromWorksiteId, { id: item.fromWorksiteId, origin: item.fromWorksiteName, list: [item] })
  }
  const grouped = Array.from(groups.values())
  const [firstGroup] = grouped
  const originSummary = grouped.length === 1 && firstGroup
    ? `desde ${firstGroup.origin}`
    : grouped.map((group) => `${group.list.length} desde ${group.origin}`).join(" · ")
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium text-[var(--color-text)]">
        <span className="font-mono tabular-nums">{items.length}</span> equipos
      </p>
      <p className="text-xs text-[var(--color-text-muted)]">{originSummary}</p>
      <details className="group">
        <summary className="inline-flex min-h-6 cursor-pointer list-none items-center gap-1 text-xs font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
          Ver equipos
          <CaretDown aria-hidden className="size-3 transition-transform duration-(--duration-fast) group-open:rotate-180" />
        </summary>
        <div
          className="mt-2 max-h-64 space-y-3 overflow-y-auto pr-1"
          tabIndex={0}
          role="group"
          aria-label={`Equipos del traslado ${row.folio}`}
        >
          {grouped.map((group) => (
            <div key={group.id}>
              <p className="mb-1 text-2xs font-medium text-[var(--color-text-subtle)]">
                {group.list.length} desde {group.origin}
              </p>
              <ul className="space-y-1.5">
                {group.list.map((item) => (
                  <li key={item.vehicleId}>
                    <VehicleIdentity code={item.code} plate={item.plate} href={vehicleFichaHref(item.vehicleId)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </details>
    </div>
  )
}

/**
 * Lista de traslados. La búsqueda es la de la barra superior (DataTable se conecta sola); el período y la
 * faena son filtros de la página. «Anular» sólo aparece en un traslado vigente cuyos equipos siguen donde
 * él los dejó (`voidable`) y para quien puede trasladar. Sin filas, el estado vacío dice si es por los filtros (y ofrece quitarlos) o si aún no hay
 * ninguno (y ofrece registrar el primero).
 */
export function TransfersTable({ toolbar, rows, canTransfer, showAllHref }: {
  /** La barra de filtros de la lista (`TransferFilters`): la tabla le entrega la densidad. */
  toolbar?: React.ReactNode
  rows: TransferListRow[]
  canTransfer: boolean
  /**
   * Sólo si la lista está vacía POR el período o la faena elegidos (hay traslados fuera de ellos): enlace que los
   * quita. Sin él, el vacío significa que aún no hay ninguno.
   */
  showAllHref?: string
}) {
  const router = useRouter()
  const [voiding, setVoiding] = React.useState<{ id: string; folio: string } | null>(null)
  const data = React.useMemo<Row[]>(() => rows.map((row) => ({ ...row, search: searchTextOf(row) })), [rows])

  const voidButton = (row: TransferListRow, className?: string) => (
    canTransfer && row.voidable ? (
      <Button
        size="sm" variant="ghost-danger" className={className} aria-label={`Anular traslado ${row.folio}`}
        onClick={() => setVoiding({ id: row.id, folio: row.folio })}
      >
        Anular
      </Button>
    ) : null
  )

  return (
    <>
      <DataTable
        toolbar={toolbar}
        caption="Traslados de equipos entre faenas"
        columns={COLUMNS}
        rows={data}
        searchKeys={["search"]}
        stickyFirstColumn
        scrollHint
        tableClassName="min-w-[960px]"
        emptyTitle={showAllHref ? "No hay traslados en este período o faena" : "Aún no hay traslados registrados"}
        emptyDescription={showAllHref
          ? "Hay traslados fuera del período o de la faena elegidos."
          : "Cuando Gerencia mueva equipos de faena, regístralo aquí para que quede su recorrido."}
        emptyAction={showAllHref ? (
          <Button type="button" size="sm" variant="secondary" onClick={() => router.replace(showAllHref, { scroll: false })}>
            Ver todos los traslados
          </Button>
        ) : canTransfer ? <TransferButton /> : undefined}
        renderMobileCard={(row) => (
          <article className="rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-sm font-medium">{row.folio}</p>
                <p className="text-xs text-[var(--color-text-muted)]">{formatDate(row.effectiveDate)} · a {row.toWorksiteName}</p>
              </div>
              <VoidedBadge row={row} />
            </div>
            <div className="mt-3"><Items row={row} /></div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div className="col-span-2"><dt className="text-[var(--color-text-subtle)]">Motivo</dt><dd>{row.reason}</dd></div>
              <div><dt className="text-[var(--color-text-subtle)]">Autorizado por</dt><dd>{row.authorizedBy}</dd></div>
              <div><dt className="text-[var(--color-text-subtle)]">Registrado por</dt><dd>{row.createdByName ?? "—"}</dd></div>
            </dl>
            {voidButton(row, "mt-3 w-full")}
          </article>
        )}
        renderRow={(row) => (
          <TableRow key={row.id}>
            <TableCell className="align-top whitespace-nowrap">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono">{row.folio}</span>
                <VoidedBadge row={row} />
              </div>
            </TableCell>
            <TableCell className="align-top whitespace-nowrap">{formatDate(row.effectiveDate)}</TableCell>
            <TableCell className="align-top"><Items row={row} /></TableCell>
            <TableCell className="align-top">{row.toWorksiteName}</TableCell>
            <TableCell className="align-top max-w-xs">{row.reason}</TableCell>
            <TableCell className="align-top">{row.authorizedBy}</TableCell>
            <TableCell className="align-top">{row.createdByName ?? "—"}</TableCell>
            <TableCell className="align-top text-right">{voidButton(row)}</TableCell>
          </TableRow>
        )}
      />
      {voiding && (
        <VoidTransferDialog key={voiding.id} transfer={voiding} open onOpenChange={(open) => { if (!open) setVoiding(null) }} />
      )}
    </>
  )
}
