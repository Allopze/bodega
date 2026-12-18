import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { SparePartPriceHistoryEntry, SparePartSupplierPrice } from "@/lib/services/spare-parts-catalog"
import { formatCLP, formatDate } from "@/lib/utils"
import { SupplierPriceHistory } from "./price-history-section"
import { EmptyCard, MUTED, Section } from "./spare-part-detail-sections"

/**
 * Un solo bloque «Precios» (SIM-CFG-1): una fila por proveedor con su precio vigente, si es el preferido, cuándo se
 * actualizó y el precio anterior, y el historial de ese proveedor tras «Ver historial». Antes eran dos tablas
 * («Proveedores y precio vigente» e «Historial de precio») y la primera era la última fila de la segunda por proveedor.
 */

interface PriceRow {
  supplierId: string
  supplierName: string
  unitPrice: number | null
  isPreferred: boolean
  updatedAt: string
  /** El precio que tenía antes del último cambio; `null` si no hay cambio anterior. */
  previousPrice: number | null
  history: SparePartPriceHistoryEntry[]
}

/**
 * Proveedores con precio vigente y, para cada uno, su historial (más reciente primero). Un proveedor que sólo aparece
 * en el historial entra con el último precio anotado: no se pierde una fila que antes se veía.
 */
function priceRows(suppliers: SparePartSupplierPrice[], history: SparePartPriceHistoryEntry[]): PriceRow[] {
  const bySupplier = new Map<string, SparePartPriceHistoryEntry[]>()
  for (const entry of history) bySupplier.set(entry.supplierId, [...(bySupplier.get(entry.supplierId) ?? []), entry])
  const rows: PriceRow[] = suppliers.map((supplier) => {
    const own = bySupplier.get(supplier.supplierId) ?? []
    return {
      supplierId: supplier.supplierId, supplierName: supplier.supplierName, unitPrice: supplier.unitPrice,
      isPreferred: supplier.isPreferred, updatedAt: supplier.lastUpdated, previousPrice: own[0]?.previousPrice ?? null, history: own,
    }
  })
  const listed = new Set(suppliers.map((supplier) => supplier.supplierId))
  for (const [supplierId, own] of bySupplier) {
    if (listed.has(supplierId)) continue
    const latest = own[0]!
    rows.push({
      supplierId, supplierName: latest.supplierName, unitPrice: latest.newPrice, isPreferred: false,
      updatedAt: latest.effectiveDate, previousPrice: latest.previousPrice, history: own,
    })
  }
  return rows
}

export function SupplierPricesSection({ suppliers, history, ordersHref }: {
  suppliers: SparePartSupplierPrice[]
  history: SparePartPriceHistoryEntry[]
  ordersHref: string | null
}) {
  const rows = priceRows(suppliers, history)
  return (
    <Section id="rp-prices" title="Precios">
      {rows.length === 0 ? (
        <EmptyCard
          title="Todavía no hay precios registrados"
          description="Se llena al emitir una orden de compra. Cada vez que un proveedor cobra un precio distinto queda anotado."
          action={ordersHref ? <Button asChild size="sm" variant="secondary"><Link href={ordersHref}>Ver órdenes de compra</Link></Button> : undefined}
        />
      ) : (
        <ul aria-label="Precios por proveedor" className="flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.supplierId} className="rounded-(--radius-xl) border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <p className="min-w-0 break-words font-medium">
                  {row.supplierName}
                  {row.isPreferred && <Badge variant="primary" className="ml-2 align-middle">Preferido</Badge>}
                </p>
                <p className="font-mono text-sm tabular-nums">
                  {row.unitPrice === null ? <span className={MUTED}>Sin precio</span> : <span className="font-medium">{formatCLP(row.unitPrice)}</span>}
                </p>
              </div>
              <p className={`mt-0.5 text-xs ${MUTED}`}>
                Actualizado <span className="font-mono">{formatDate(row.updatedAt)}</span>
                {row.previousPrice !== null && <> · antes <span className="font-mono">{formatCLP(row.previousPrice)}</span></>}
              </p>
              {row.history.length > 0 && <SupplierPriceHistory supplierName={row.supplierName} entries={row.history} />}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
