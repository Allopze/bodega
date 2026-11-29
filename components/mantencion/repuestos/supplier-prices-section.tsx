import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableCellNum, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import type { SparePartSupplierPrice } from "@/lib/services/spare-parts-catalog"
import { formatCLP, formatDate } from "@/lib/utils"
import { EmptyCard, MUTED, Responsive, Section } from "./spare-part-detail-sections"

/** Proveedores del repuesto y su precio vigente: tabla en escritorio y tarjetas en móvil (UI-REP-3: sección aparte de la ficha). */

export function SupplierPricesSection({ suppliers, ordersHref }: { suppliers: SparePartSupplierPrice[]; ordersHref: string | null }) {
  return (
    <Section id="rp-suppliers" title="Proveedores y precio vigente">
      {suppliers.length === 0 ? (
        <EmptyCard
          title="Todavía no hay precios registrados"
          description="Se llena al emitir una orden de compra."
          action={ordersHref ? <Button asChild size="sm" variant="secondary"><Link href={ordersHref}>Ver órdenes de compra</Link></Button> : undefined}
        />
      ) : (
        <Responsive
          cardsLabel="Proveedores y precios"
          cards={suppliers.map((supplier) => (
            <li key={supplier.supplierId}>
              <ResponsiveDataListCard
                title={supplier.supplierName}
                status={supplier.isPreferred ? <Badge variant="primary" size="sm">Preferido</Badge> : undefined}
              >
                <ResponsiveDataListField label="Precio unitario">
                  {supplier.unitPrice === null ? "Sin precio" : <span className="font-mono">{formatCLP(supplier.unitPrice)}</span>}
                </ResponsiveDataListField>
                <ResponsiveDataListField label="Actualizado"><span className="font-mono">{formatDate(supplier.lastUpdated)}</span></ResponsiveDataListField>
              </ResponsiveDataListCard>
            </li>
          ))}
          table={(
            <TableRoot aria-label="Tabla de proveedores y precios">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Proveedor</TableHead>
                    <TableHead className="text-right">Precio unitario</TableHead>
                    <TableHead>Actualizado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {suppliers.map((supplier) => (
                    <TableRow key={supplier.supplierId}>
                      <TableCell>
                        <span className="font-medium">{supplier.supplierName}</span>
                        {supplier.isPreferred && <Badge variant="primary" size="sm" className="ml-2 align-middle">Preferido</Badge>}
                      </TableCell>
                      <TableCellNum>{supplier.unitPrice === null ? <span className={MUTED}>Sin precio</span> : formatCLP(supplier.unitPrice)}</TableCellNum>
                      <TableCell nowrap className="font-mono text-sm">{formatDate(supplier.lastUpdated)}</TableCell>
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
