import { Table, TableBody, TableCell, TableCellNum, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { plural } from "@/lib/mantencion/format"
import type { SparePartPriceHistoryEntry } from "@/lib/services/spare-parts-catalog"
import { formatCLP, formatDate } from "@/lib/utils"
import { MUTED, priceSourceLabel } from "./spare-part-detail-sections"

/**
 * El historial de precio de UN proveedor, desplegable bajo su fila del bloque «Precios» (SIM-CFG-1). Antes era una
 * tabla aparte con todos los proveedores mezclados; ahora cada fila lo trae a un clic. Tabla compacta, sin gráfico:
 * con pocas compras una línea de dos o tres puntos es ruido, y la comparación que importa («antes → ahora», con el
 * origen) se lee mejor en filas. `entries` viene del más reciente al más antiguo.
 */
export function SupplierPriceHistory({ supplierName, entries }: { supplierName: string; entries: SparePartPriceHistoryEntry[] }) {
  return (
    <details className="group mt-2">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-[var(--color-primary-ink)] hover:underline sm:min-h-6 [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">Ver historial ({plural(entries.length, "cambio", "cambios")})</span>
        <span className="hidden group-open:inline">Ocultar historial</span>
      </summary>
      <TableRoot aria-label={`Historial de precio de ${supplierName}`} className="mt-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fecha</TableHead>
              <TableHead className="text-right">Antes</TableHead>
              <TableHead className="text-right">Ahora</TableHead>
              <TableHead>Origen</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell nowrap className="font-mono text-sm">{formatDate(entry.effectiveDate)}</TableCell>
                <TableCellNum className={MUTED}>{entry.previousPrice === null ? "—" : formatCLP(entry.previousPrice)}</TableCellNum>
                <TableCellNum className="font-medium">{entry.newPrice === null ? "Sin precio" : formatCLP(entry.newPrice)}</TableCellNum>
                <TableCell>
                  {priceSourceLabel(entry.source)}
                  {entry.createdByName && <span className={`block text-xs ${MUTED}`}>{entry.createdByName}</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>
    </details>
  )
}
