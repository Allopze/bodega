import { Table, TableBody, TableCell, TableCellNum, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import type { SparePartPriceHistoryEntry } from "@/lib/services/spare-parts-catalog"
import { formatCLP, formatDate } from "@/lib/utils"
import { EmptyCard, MUTED, priceSourceLabel, Responsive, Section } from "./spare-part-detail-sections"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"


/**
 * Tabla compacta, sin gráfico: con pocas compras una línea de dos o tres puntos es ruido, y la comparación que
 * importa («antes → ahora», con el proveedor y el origen) se lee mejor en filas.
 */
export function PriceHistorySection({ history }: { history: SparePartPriceHistoryEntry[] }) {
  return (
    <Section id="rp-history" title="Historial de precio">
      {history.length === 0 ? (
        <EmptyCard
          title="Sin cambios de precio"
          description="Se anota cuando un proveedor cobra un precio distinto, al emitir una orden de compra o al conciliar una factura."
        />
      ) : (
        <Responsive
          cardsLabel="Historial de precio"
          cards={history.map((entry) => (
            <li key={entry.id}>
              <ResponsiveDataListCard
                title={entry.supplierName}
                description={<span className="font-mono">{formatDate(entry.effectiveDate)}</span>}
              >
                <ResponsiveDataListField label="Antes">
                  {entry.previousPrice === null ? "—" : <span className="font-mono">{formatCLP(entry.previousPrice)}</span>}
                </ResponsiveDataListField>
                <ResponsiveDataListField label="Ahora">
                  {entry.newPrice === null ? "Sin precio" : <span className="font-mono font-medium text-[var(--color-text)]">{formatCLP(entry.newPrice)}</span>}
                </ResponsiveDataListField>
                <ResponsiveDataListField label="Origen" className="col-span-2">
                  {priceSourceLabel(entry.source)}{entry.createdByName ? ` · ${entry.createdByName}` : ""}
                </ResponsiveDataListField>
              </ResponsiveDataListCard>
            </li>
          ))}
          table={(
            <TableRoot aria-label="Tabla del historial de precio">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Proveedor</TableHead>
                    <TableHead className="text-right">Antes</TableHead>
                    <TableHead className="text-right">Ahora</TableHead>
                    <TableHead>Origen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell nowrap className="font-mono text-sm">{formatDate(entry.effectiveDate)}</TableCell>
                      <TableCell>{entry.supplierName}</TableCell>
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
          )}
        />
      )}
    </Section>
  )
}
