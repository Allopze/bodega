import Link from "next/link"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { FuelTerm } from "@/components/combustibles/fuel-glossary"
import { MetaBadge, metaFor } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { ServerPagination } from "@/components/ui/server-pagination"
import { Table, TableBody, TableCell, TableCellNum, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { FUEL_LOAD_STATUS_LABELS } from "@/lib/combustibles/labels"
import { fuelLoadHref } from "@/lib/combustibles/routes"
import type { PaginationState } from "@/lib/pagination"
import { formatCLP, formatDate, formatQty } from "@/lib/utils"
import { SERVICE_TYPE_LABELS, invoiceEquipmentLabel } from "./invoice-params"

export interface InvoiceRow {
  id: string
  loadDate: string
  serviceType: string
  product: string
  receiptNumber: string | null
  odometerReading: number | null
  hourMeterReading: number | null
  liters: number
  baseAmount: number
  iecTotal: number
  ivaAmount: number
  totalAmount: number
  status: string
  vehicle: { code: string | null; plate: string; type?: string | null } | null
  supplierName: string | null
  worksiteName: string | null
}

/** Lectura del medidor al cargar: kilómetros o horas, lo que tenga el equipo. */
function meterText(row: Pick<InvoiceRow, "odometerReading" | "hourMeterReading">): string | null {
  if (row.odometerReading != null) return `${formatQty(row.odometerReading)} km`
  if (row.hourMeterReading != null) return `${formatQty(row.hourMeterReading)} h`
  return null
}

/**
 * Lista de «Pagos › Facturas»: una fila por carga facturada, con el neto, el IEC
 * y el IVA como columnas (antes sólo se veía el total). La misma información sale
 * dos veces —tarjetas bajo `md`, tabla desde `md`— porque a 390 px una tabla de
 * 12 columnas queda tras un desplazamiento horizontal. Cada fila lleva a la ficha
 * de la carga.
 */
export function InvoicesTable({
  rows,
  pagination,
  hrefForPage,
}: {
  rows: InvoiceRow[]
  pagination: PaginationState
  hrefForPage: (page: number) => string
}) {
  return (
    <div>
      <p className="mb-3 text-sm text-[var(--color-text-muted)]" aria-live="polite">
        <span className="font-mono tabular-nums">{formatQty(pagination.totalItems)}</span>{" "}
        {pagination.totalItems === 1 ? "factura" : "facturas"} en esta lista
      </p>

      <div className="grid grid-cols-1 gap-2 md:hidden">
        {rows.map((row) => {
          const status = metaFor(FUEL_LOAD_STATUS_LABELS, row.status)
          const href = fuelLoadHref({ origen: "factura", id: row.id })
          return (
            // Toda la tarjeta es el enlace a la ficha (TB4): identidad, estado y dos datos (TB6). El desglose
            // Neto / IEC / IVA y los litros quedan en el detalle.
            <Link
              key={row.id}
              href={href}
              className="block rounded-[var(--radius-2xl)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              <ResponsiveDataListCard
                // La lista es el contenido de la página: sus tarjetas cuelgan del h1 (paso 6).
                headingLevel={2}
                title={invoiceEquipmentLabel(row.vehicle)}
                description={`${formatDate(row.loadDate)} · ${row.supplierName ?? "—"}`}
                status={<MetaBadge meta={status} />}
              >
                <ResponsiveDataListField label="N.º factura"><span className="font-mono">{row.receiptNumber ?? "—"}</span></ResponsiveDataListField>
                <ResponsiveDataListField label="Total"><span className="font-mono font-semibold tabular-nums">{formatCLP(row.totalAmount)}</span></ResponsiveDataListField>
              </ResponsiveDataListCard>
            </Link>
          )
        })}
      </div>

      <TableRoot className="hidden md:block" scrollHint aria-label="Facturas de combustible">
        <Table className="min-w-[980px]">
          <TableHeader>
            <TableRow>
              <TableHead>Fecha</TableHead>
              <TableHead>Equipo</TableHead>
              <TableHead>Proveedor</TableHead>
              <TableHead>Faena y producto</TableHead>
              <TableHead className="whitespace-nowrap">N.º factura</TableHead>
              <TableHead className="text-right">Litros</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Neto</TableHead>
              <TableHead className="text-right"><FuelTerm term="IEC">IEC</FuelTerm></TableHead>
              <TableHead className="text-right"><FuelTerm term="IVA">IVA</FuelTerm></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const status = metaFor(FUEL_LOAD_STATUS_LABELS, row.status)
              const href = fuelLoadHref({ origen: "factura", id: row.id })
              const meter = meterText(row)
              return (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap font-mono text-sm">{formatDate(row.loadDate)}</TableCell>
                  <TableCell>
                    {/* La identidad abre la ficha (TB4: el detalle se abre en la identidad, no con un botón «Ver») y,
                        si la carga no tiene equipo, el enlace pasa al número de factura. La insignia de estado sólo
                        aparece cuando la factura se sale de «Registrada» (TB2). El medidor al cargar va en su propia
                        línea, rotulado: en el lugar del tipo se leía como otro dato del equipo. */}
                    {row.vehicle ? (
                      <>
                        <VehicleIdentity
                          code={row.vehicle.code}
                          plate={row.vehicle.plate}
                          type={row.vehicle.type}
                          href={href}
                          linkLabel={`Abrir la factura ${row.receiptNumber ?? "sin número"} del ${formatDate(row.loadDate)}`}
                        />
                        {meter ? <span className="block whitespace-nowrap text-xs text-[var(--color-text-subtle)]">Medidor: <span className="font-mono tabular-nums">{meter}</span></span> : null}
                      </>
                    ) : row.receiptNumber ? <Link href={href} className="font-mono text-sm text-[var(--color-primary-ink)] underline-offset-2 hover:underline">{row.receiptNumber}</Link> : "—"}
                    {row.status !== "registered" && <span className="mt-1 block"><MetaBadge meta={status} size="sm" /></span>}
                  </TableCell>
                  <TableCell className="max-w-40 whitespace-nowrap">
                    <span className="block truncate" title={row.supplierName ?? undefined}>{row.supplierName ?? "—"}</span>
                    <span className="block truncate text-xs text-[var(--color-text-subtle)]">{SERVICE_TYPE_LABELS[row.serviceType] ?? row.serviceType}</span>
                  </TableCell>
                  <TableCell className="max-w-40">
                    <span className="block truncate" title={row.worksiteName ?? undefined}>{row.worksiteName ?? "—"}</span>
                    <span className="block truncate text-xs text-[var(--color-text-subtle)]" title={row.product}>{row.product}</span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-sm">{row.receiptNumber ?? "—"}</TableCell>
                  <TableCellNum>{formatQty(row.liters)}</TableCellNum>
                  <TableCellNum className="font-semibold">{formatCLP(row.totalAmount)}</TableCellNum>
                  <TableCellNum>{formatCLP(row.baseAmount)}</TableCellNum>
                  <TableCellNum>{formatCLP(row.iecTotal)}</TableCellNum>
                  <TableCellNum>{formatCLP(row.ivaAmount)}</TableCellNum>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableRoot>
      <ServerPagination pagination={pagination} hrefForPage={hrefForPage} className="mt-3" />
    </div>
  )
}
