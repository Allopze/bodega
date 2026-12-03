import type { ReactNode } from "react"
import Link from "next/link"
import { StateBadge } from "@/components/states/state-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DetailItem } from "@/components/ui/detail-item"
import { EmptyState } from "@/components/ui/empty-state"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableCellNum, TableHead, TableHeader, TableRoot, Table, TableBody, TableRow } from "@/components/ui/table"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { plural } from "@/lib/mantencion/format"
import type {
  SparePartPurchaseLine,
  SparePartRecord,
  SparePartVehicleUsage,
} from "@/lib/services/spare-parts-catalog"
import { formatCLP, formatDate, formatQty } from "@/lib/utils"

/**
 * Secciones de lectura de la ficha de un repuesto. Son componentes de servidor sin estado: la edición y el
 * cambio de estado viven en `SparePartDetailActions`. Cada enlace se pinta sólo si quien mira puede abrir el
 * destino (un enlace que da 403 es peor que ninguno), la misma regla que la tarjeta de compras del equipo.
 *
 * Cada tabla tiene su versión en tarjetas bajo `md` (`md:hidden` + `hidden md:block`, el patrón de la
 * plataforma): a 390 px las tablas cortaban columnas y obligaban a desplazar dentro de la tarjeta.
 */

export interface SparePartLinkAccess {
  /** `flota:view` o, a falta de él, una vista de mantención de equipos: la ficha del equipo a la que enlazar. */
  vehicleHref: ((vehicleId: string) => string) | null
  /** `repuestos:view_all`: abre la solicitud. */
  canOpenRequests: boolean
  /** `purchasing:view`: abre la OC. */
  canOpenOrders: boolean
  /**
   * `repuestos:create`: el destino de «Solicitar compra» en los vacíos (con el repuesto ya elegido si está
   * activo); `null` sin permiso.
   */
  requestPartsHref: string | null
}

function RequestPartsButton({ access }: { access: SparePartLinkAccess }) {
  if (!access.requestPartsHref) return null
  return <Button asChild size="sm" variant="secondary"><Link href={access.requestPartsHref}>Solicitar compra</Link></Button>
}

/** La tabla en escritorio y las tarjetas en móvil; las dos quedan en el DOM. */
export function Responsive({ cards, cardsLabel, table }: { cards: ReactNode; cardsLabel: string; table: ReactNode }) {
  return (
    <>
      <ul aria-label={cardsLabel} className="flex flex-col gap-2 md:hidden">{cards}</ul>
      <div className="hidden md:block">{table}</div>
    </>
  )
}

// `min-h-6`: los códigos de solicitud y de OC quedan uno sobre otro cuando la columna es angosta, y a 16 px de alto con 4 px de
// separación incumplen el tamaño mínimo de 24 px de WCAG 2.5.8 (axe `target-size`, accessibility.spec.ts).
const LINK_CLASS = "inline-flex min-h-6 items-center font-mono text-xs text-[var(--color-primary-ink)] underline-offset-4 hover:underline"
export const MUTED = "text-[var(--color-text-subtle)]"

/** Origen de un precio del historial, en lenguaje de usuario (nunca el valor crudo del enum). */
export const PRICE_SOURCE_LABELS: Record<string, string> = {
  purchase_order: "Orden de compra",
  invoice_reconciliation: "Conciliación de factura",
  product_form: "Edición del catálogo",
  variant_creator: "Alta de variantes",
  epp_import: "Importación",
  baseline: "Precio inicial",
}

export function priceSourceLabel(source: string): string {
  return PRICE_SOURCE_LABELS[source] ?? "Otro origen"
}

export function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div>
        <h2 id={id} className="text-h3 text-[var(--color-text)]">{title}</h2>
        {description && <p className="mt-0.5 text-sub">{description}</p>}
      </div>
      {children}
    </section>
  )
}

export function EmptyCard({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <Card>
      <EmptyState compact align="start" className="py-5" title={title} description={description} action={action} />
    </Card>
  )
}

/**
 * Un repuesto recién creado no tiene proveedores, precios, equipos ni compras: cuatro tarjetas vacías seguidas
 * se leen como un muro de nada. Mientras no haya ninguna actividad, la ficha dice una sola vez qué falta y cómo se llena.
 */
export function NoActivityNotice({ access }: { access: SparePartLinkAccess }) {
  return (
    <EmptyCard
      title="Todavía no se ha comprado"
      description="Aparecerá aquí cuando se emita una orden de compra que lo incluya."
      action={access.requestPartsHref ? <RequestPartsButton access={access} /> : undefined}
    />
  )
}

function Code({ href, children }: { href: string | null; children: ReactNode }) {
  if (!href) return <span className="font-mono text-xs text-[var(--color-text-muted)]">{children}</span>
  return <Link href={href} className={LINK_CLASS}>{children}</Link>
}

/* ── Datos ─────────────────────────────────────────────────────────────────── */

/**
 * `bodegaHref` es el destino de «Ver existencias en bodega» (Bodega ya filtrada por este repuesto); `null` o ausente
 * cuando quien mira no tiene el permiso que exige /bodega (`warehouse:view_stock`). La ficha no trae existencias
 * propias: cuánto hay y cuánto está reservado se lee en Bodega, y el enlace evita ir a buscarlo a mano.
 */
export function SparePartDataCard({ part, unitLabel, bodegaHref = null }: { part: SparePartRecord; unitLabel: string; bodegaHref?: string | null }) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle as="h2">Datos del repuesto</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="divide-y divide-[var(--color-border)]">
          <DetailItem label="Estado" value={part.isActive ? <Badge variant="success">Activo</Badge> : <Badge variant="default">Inactivo</Badge>} />
          <DetailItem label="SKU" value={part.sku} mono />
          <DetailItem label="N° de parte" value={part.partNumber} mono />
          <DetailItem label="Marca del repuesto" value={part.partBrand} />
          <DetailItem label="Unidad" value={unitLabel} />
          <DetailItem label="Precio de referencia" value={part.referencePrice === null ? null : formatCLP(part.referencePrice)} mono />
          <DetailItem label="Creado" value={formatDate(part.createdAt)} mono />
          <DetailItem label="Última edición" value={formatDate(part.updatedAt)} mono />
        </dl>
        {part.notes && (
          <div className="mt-3 border-t border-[var(--color-border)] pt-3">
            <p className="text-xs text-[var(--color-text-subtle)]">Notas</p>
            <p className="mt-1 whitespace-pre-line text-sm text-[var(--color-text)]">{part.notes}</p>
          </div>
        )}
        {bodegaHref && (
          <div className="mt-3 border-t border-[var(--color-border)] pt-3">
            <Button asChild variant="link" size="sm" className="h-auto min-h-11 p-0 text-xs sm:min-h-0">
              <Link href={bodegaHref}>Ver existencias en bodega</Link>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/* ── Comprado para ─────────────────────────────────────────────────────────── */

export function PurchasedForSection({ usage, access }: { usage: SparePartVehicleUsage[]; access: SparePartLinkAccess }) {
  return (
    <Section id="rp-vehicles" title="Comprado para">
      {usage.length === 0 ? (
        <EmptyCard
          title="Todavía no se compró para ningún equipo"
          description="Aparece al emitir una orden de compra para un equipo."
          action={access.requestPartsHref ? <RequestPartsButton access={access} /> : undefined}
        />
      ) : (
        <Responsive
          cardsLabel="Equipos para los que se compró"
          cards={usage.map((vehicle) => (
            <li key={vehicle.vehicleId}>
              <ResponsiveDataListCard
                title={<VehicleIdentity code={vehicle.vehicleCode} plate={vehicle.vehiclePlate} href={access.vehicleHref?.(vehicle.vehicleId) ?? null} />}
                description={[vehicle.vehicleBrand, vehicle.vehicleModel].filter(Boolean).join(" ") || undefined}
              >
                <ResponsiveDataListField label="Compras">{vehicle.requestCount}</ResponsiveDataListField>
                <ResponsiveDataListField label="Último pedido"><span className="font-mono">{formatDate(vehicle.lastRequestedAt)}</span></ResponsiveDataListField>
              </ResponsiveDataListCard>
            </li>
          ))}
          table={(
            <TableRoot aria-label="Tabla de equipos para los que se compró">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Equipo</TableHead>
                    <TableHead>Marca y modelo</TableHead>
                    <TableHead className="text-right">Compras</TableHead>
                    <TableHead>Último pedido</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usage.map((vehicle) => {
                    return (
                      <TableRow key={vehicle.vehicleId}>
                        <TableCell>
                          <VehicleIdentity code={vehicle.vehicleCode} plate={vehicle.vehiclePlate} href={access.vehicleHref?.(vehicle.vehicleId) ?? null} />
                        </TableCell>
                        <TableCell>{[vehicle.vehicleBrand, vehicle.vehicleModel].filter(Boolean).join(" ") || <span className={MUTED}>—</span>}</TableCell>
                        <TableCellNum>{vehicle.requestCount}</TableCellNum>
                        <TableCell nowrap className="font-mono text-sm">{formatDate(vehicle.lastRequestedAt)}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableRoot>
          )}
        />
      )}
    </Section>
  )
}

/* ── Últimas solicitudes y órdenes de compra ──────────────────────────────────────────────── */

function LineCodes({ line, access }: { line: SparePartPurchaseLine; access: SparePartLinkAccess }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {line.requestId && line.requestCode
        ? <Code href={access.canOpenRequests ? `/solicitudes/${line.requestId}` : null}>{line.requestCode}</Code>
        : <span className={`text-xs ${MUTED}`}>Sin solicitud</span>}
      {line.orderId && line.orderCode
        ? <Code href={access.canOpenOrders ? `/compras/${line.orderId}` : null}>{line.orderCode}</Code>
        : <span className={`text-xs ${MUTED}`}>Sin orden de compra</span>}
      {line.orderStatus && <StateBadge state={line.orderStatus} entity="oc" />}
    </div>
  )
}

/** El equipo de la línea con la identidad de siempre (código en mono y patente debajo), enlazado a su ficha si quien mira puede abrirla. */
function LineVehicle({ line, access }: { line: SparePartPurchaseLine; access: SparePartLinkAccess }) {
  if (!line.vehiclePlate && !line.vehicleCode) return <span className={MUTED}>—</span>
  const href = line.vehicleId ? access.vehicleHref?.(line.vehicleId) ?? null : null
  return <VehicleIdentity code={line.vehicleCode} plate={line.vehiclePlate} href={href} />
}

export function RecentLinesSection({ lines, access }: { lines: SparePartPurchaseLine[]; access: SparePartLinkAccess }) {
  return (
    <Section id="rp-lines" title="Últimas solicitudes y órdenes de compra">
      {lines.length === 0 ? (
        <EmptyCard
          title="Todavía no hay solicitudes ni órdenes con este repuesto"
          description="Se llena al pedirlo o cuando Compras lo incluye en una orden de compra."
          action={access.requestPartsHref ? <RequestPartsButton access={access} /> : undefined}
        />
      ) : (
        <Responsive
          cardsLabel="Últimas solicitudes y órdenes de compra"
          cards={lines.map((line, index) => (
            <li key={`${line.orderId ?? "sin-oc"}-${line.requestItemId ?? index}`}>
              <ResponsiveDataListCard
                title={<LineCodes line={line} access={access} />}
                description={line.supplierName ?? undefined}
              >
                <ResponsiveDataListField label="Fecha"><span className="font-mono">{formatDate(line.date)}</span></ResponsiveDataListField>
                <ResponsiveDataListField label="Equipo"><LineVehicle line={line} access={access} /></ResponsiveDataListField>
                <ResponsiveDataListField label="Cantidad"><span className="font-mono">{formatQty(line.quantity)}</span></ResponsiveDataListField>
                <ResponsiveDataListField label="Precio unitario">
                  {line.unitPrice === null ? "Sin precio" : <span className="font-mono">{formatCLP(line.unitPrice)}</span>}
                </ResponsiveDataListField>
              </ResponsiveDataListCard>
            </li>
          ))}
          table={(
            <TableRoot aria-label="Tabla de últimas solicitudes y órdenes de compra">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Solicitud y orden de compra</TableHead>
                    <TableHead>Equipo</TableHead>
                    <TableHead className="text-right">Cantidad</TableHead>
                    <TableHead className="text-right">Precio unitario</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((line, index) => {
                    return (
                      <TableRow key={`${line.orderId ?? "sin-oc"}-${line.requestItemId ?? index}`}>
                        <TableCell nowrap className="font-mono text-sm">{formatDate(line.date)}</TableCell>
                        <TableCell>
                          <LineCodes line={line} access={access} />
                          {line.supplierName && <p className={`mt-0.5 text-xs ${MUTED}`}>{line.supplierName}</p>}
                        </TableCell>
                        <TableCell nowrap>
                          <LineVehicle line={line} access={access} />
                        </TableCell>
                        <TableCellNum>{formatQty(line.quantity)}</TableCellNum>
                        <TableCellNum>{line.unitPrice === null ? <span className={MUTED}>Sin precio</span> : formatCLP(line.unitPrice)}</TableCellNum>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableRoot>
          )}
        />
      )}
    </Section>
  )
}

/** Resumen de una línea para la descripción de la página: «3 equipos» / «Sin compras». */
export function purchaseSummary(usage: SparePartVehicleUsage[]): string {
  return usage.length === 0 ? "Sin compras registradas" : `Comprado para ${plural(usage.length, "equipo", "equipos")}`
}
