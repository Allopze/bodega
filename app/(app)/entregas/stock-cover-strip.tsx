import Link from "next/link"
import { Button } from "@/components/ui/button"
import { StateBadge } from "@/components/states/state-badge"
import { formatQty } from "@/lib/utils"
import type { StockCoverableRequestItem } from "./delivery-form.types"

export type StockCoverRow = StockCoverableRequestItem & { worksiteName: string }

/** Cuántas filas se pintan antes de plegar el resto: la lista no debe empujar el historial fuera de pantalla. */
const VISIBLE_ROWS = 5

/**
 * Pedidos abiertos que el stock de la bodega cubre enteros (SRE-3, F64/M23): el EPP ya está aquí y la
 * solicitud todavía dice que falta comprarlo. Es el mismo trabajo que «EPP por entregar», pero del
 * otro lado de la compra: lo que está por aprobar, aprobado o por comprar. Entregar contra la
 * solicitud la cierra y le ahorra a Compras comprar lo que ya hay.
 *
 * «Entregar» abre el formulario con la faena, el producto y la cantidad pedida; sólo falta elegir
 * al trabajador. Oculto cuando no hay nada que ofrecer (no ocupa lugar para decir «0»).
 */
export function StockCoverStrip({ items, canCreate }: { items: StockCoverRow[]; canCreate: boolean }) {
  if (items.length === 0) return null
  const visible = items.slice(0, VISIBLE_ROWS)
  const hidden = items.slice(VISIBLE_ROWS)

  const renderRow = (item: StockCoverRow) => (
    <li key={item.requestItemId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-56">
        <p className="break-words text-sm font-medium text-[var(--color-text)]">{item.productName}</p>
        <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
          {item.worksiteName} · Solicitud <span className="font-mono">{item.requestCode}</span>
          {item.requesterName ? ` · pedida por ${item.requesterName}` : ""}
          {item.workerName ? ` · para ${item.workerName}` : ""}
        </p>
      </div>
      <StateBadge state={item.status} entity="item" size="sm" />
      <p className="text-sm tabular-nums text-[var(--color-text)]">
        <span className="font-semibold">{formatQty(item.quantity, item.unitOfMeasure)}</span>
        <span className="text-[var(--color-text-muted)]"> pedidas · en bodega {formatQty(item.stockQuantity)}</span>
      </p>
      {canCreate && (
        <Button asChild variant="secondary" size="sm" className="max-sm:min-h-11">
          <Link
            href={`/entregas?${new URLSearchParams({ faena: item.worksiteId, item: item.requestItemId, nueva: "1" }).toString()}`}
            scroll={false}
            aria-label={`Entregar contra ${item.requestCode}: ${item.productName}`}
          >
            Entregar
          </Link>
        </Button>
      )}
    </li>
  )

  return (
    <section aria-labelledby="stock-cover-title" className="flex flex-col gap-3">
      <div>
        <h2 id="stock-cover-title" className="text-base font-semibold text-[var(--color-text)]">
          Pedidos que el stock cubre <span className="font-normal text-[var(--color-text-muted)]">({items.length})</span>
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Solicitudes de EPP u otros que aún no se compran y que la bodega puede entregar completas. Entregar contra la solicitud la cierra y evita comprar lo que ya hay.
        </p>
      </div>
      <div className="rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <ul className="divide-y divide-[var(--color-border)]">{visible.map(renderRow)}</ul>
        {hidden.length > 0 && (
          <details className="border-t border-[var(--color-border)]">
            <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium text-[var(--color-primary)]">
              Ver {hidden.length} más
            </summary>
            <ul className="divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">{hidden.map(renderRow)}</ul>
          </details>
        )}
      </div>
    </section>
  )
}
