"use client"

import * as React from "react"
import { Package, MagnifyingGlass, BookBookmark } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { MetaBadge } from "@/components/states/state-badge"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatCLP, formatQty, quantityStep } from "@/lib/utils"
import { unlinkSparePartForOcAction } from "./actions"
import { canCatalogLine, lineNeedsCatalog, priceHint, priceSourceLabel, sparePartTag, suggestedSupplierLabel } from "./oc-form.helpers"
import { OcCatalogSheet } from "./oc-catalog-sheet"
import { AskWarehouseDeliveryButton } from "@/components/solicitudes/ask-warehouse-delivery-button"
import type { UnitLabels } from "@/lib/products/unit-label"
import type { SupplierOption, PendingItemOption, LinkedSparePart } from "./oc-form.types"
import { otLabel } from "@/lib/mantencion/work-order-states"

const MODE_LABELS: Record<string, string> = {
  via_oficina:   "Vía oficina",
  directo_faena: "Directo a faena",
}

const URGENCY_LABELS: Record<string, string> = {
  high: "Urgencia alta",
  critical: "Urgencia crítica",
}

interface OcFormItemsProps {
  filteredItems:      PendingItemOption[]
  filteredByWorksite: PendingItemOption[]
  selectedItems:      Set<string>
  suppliers:          SupplierOption[]
  worksiteId:         string
  search:             string
  worksiteModes:      string[]
  modeFilter:         string | null
  onModeChange:       (mode: string) => void
  onToggle:           (itemId: string) => void
  onToggleAll:        () => void
  onSearchChange:     (value: string) => void
  itemPrice:          (item: PendingItemOption) => number | null
  itemDiscount:       (itemId: string) => number
  setItemPrice:       (itemId: string, value: string) => void
  setItemDiscount:    (itemId: string, value: string) => void
  itemQuantity:       (item: PendingItemOption) => number
  setItemQuantity:    (item: PendingItemOption, value: string) => void
  resolveItemSupplierId: (item: PendingItemOption) => string
  setItemSupplier:    (itemId: string, supplierId: string) => void
  /**
   * Catalogar al comprar: vincular una línea en texto libre a un repuesto (la hoja
   * lo guarda en el servidor y avisa aquí para mostrarlo) y quitar ese vínculo. Sin
   * `onLinkPart` la fila no ofrece «Catalogar» (otros usos del selector).
   */
  onLinkPart?:        (itemId: string, part: LinkedSparePart) => void
  onUnlinkPart?:      (itemId: string) => void
  /** `repuestos:catalog`: permite crear el repuesto desde la hoja, no sólo vincular uno existente. */
  canCreateSparePart?: boolean
  /** Código → rótulo del catálogo de unidades, para la hoja «Catalogar». */
  unitLabels?: UnitLabels
}

/**
 * «Desvincular»: quita el vínculo que se hizo desde «Catalogar». Lo guardado en el
 * servidor es lo que manda, así que primero se quita allí y sólo entonces la línea
 * vuelve a texto libre en pantalla; si el servidor lo rechaza (la línea ya está en una
 * OC, por ejemplo) se dice el motivo y la línea no cambia.
 */
function UnlinkPartButton({ item, onUnlinked }: { item: PendingItemOption; onUnlinked: (itemId: string) => void }) {
  const op = useOperation()
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        loading={op.pending}
        aria-label={`Desvincular el repuesto de ${item.productName}`}
        onClick={() => op.run(
          async () => {
            const result = await unlinkSparePartForOcAction({ requestItemId: item.id })
            return result.ok ? { ok: true } : { ok: false, message: result.message }
          },
          () => onUnlinked(item.id),
        )}
      >
        Desvincular
      </Button>
      {op.message && <span role="alert" className="text-[var(--color-danger-ink)]">{op.message}</span>}
    </>
  )
}

export function OcFormItems({
  filteredItems, filteredByWorksite, selectedItems, suppliers,
  worksiteId, search, worksiteModes, modeFilter, onModeChange, onToggle, onToggleAll, onSearchChange,
  itemPrice, itemDiscount, setItemPrice, setItemDiscount, itemQuantity, setItemQuantity,
  resolveItemSupplierId, setItemSupplier,
  onLinkPart, onUnlinkPart, canCreateSparePart = false, unitLabels,
}: OcFormItemsProps) {
  // La hoja «Catalogar» es una sola para todas las filas; esta es la línea abierta.
  const [catalogingId, setCatalogingId] = React.useState<string | null>(null)
  const cataloging = filteredByWorksite.find((i) => i.id === catalogingId) ?? null

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-h2 text-[var(--color-text)]">
          Ítems a incluir
        </h2>
        {filteredItems.length > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={onToggleAll}>
            {selectedItems.size === filteredItems.length ? "Deseleccionar todos" : "Seleccionar todos"}
          </Button>
        )}
      </div>

      {/* This faena has pending items in more than one modo de despacho — the OC
          guard rejects mixing them, so the picker works one mode at a time.
          Es un filtro de UNA lista, no pestañas de contenido distinto — `Tabs`
          prometía un panel por valor que nunca existió (axe
          `aria-valid-attr-value`). `SegmentedControl` en modo `onClick` alterna
          sin esa promesa. */}
      {worksiteModes.length > 1 && modeFilter && (
        <SegmentedControl
          ariaLabel="Modo de despacho"
          items={worksiteModes.map((mode) => {
            const modeCount = filteredByWorksite.filter((i) => i.deliveryMode === mode).length
            return {
              key: mode,
              label: `${MODE_LABELS[mode] ?? mode} (${modeCount})`,
              active: mode === modeFilter,
              onClick: () => onModeChange(mode),
            }
          })}
        />
      )}

      {filteredByWorksite.length > 10 && (
        <div className="relative">
          <MagnifyingGlass size={16} weight="bold" className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-subtle)]" />
          <Input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar por producto, SKU o código de solicitud..."
            className="pl-10"
            aria-label="Buscar ítems para incluir en la OC"
          />
        </div>
      )}

      {filteredItems.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-10 text-center border border-dashed border-[var(--color-border)] rounded-[var(--radius)]">
          <Package size={28} weight="light" className="text-[var(--color-text-subtle)]" />
          <p className="text-sm text-[var(--color-text-muted)]">
            {worksiteId
              ? "No hay ítems aprobados pendientes para esta faena."
              : "Selecciona una faena para ver los ítems disponibles."}
          </p>
        </div>
      ) : (
        <div className="border border-[var(--color-border)] rounded-[var(--radius)] divide-y divide-[var(--color-border)] overflow-hidden">
          {filteredItems.map((item) => {
            const isSelected   = selectedItems.has(item.id)
            const price        = itemPrice(item)
            const disc         = itemDiscount(item.id)
            const qty          = itemQuantity(item)
            const isPartial    = qty < item.quantity
            const costPending  = price === null
            const subtotal     = costPending ? null : qty * price! * (1 - disc / 100)
            const supplierForItem = resolveItemSupplierId(item)
            const hint         = priceHint(item, supplierForItem)
            const hintSource   = priceSourceLabel(item, supplierForItem)
            const supLabel     = suggestedSupplierLabel(item, suppliers)

            return (
              <div
                key={item.id}
                className={`flex flex-wrap items-start gap-3 px-4 py-3 transition-colors duration-[var(--duration-fast)] ${
                  isSelected ? "bg-[var(--color-primary-tint)]" : "bg-[var(--color-surface)]"
                }`}
              >
                <Checkbox
                  labelHidden
                  label={`Incluir ${item.productName}`}
                  checked={isSelected}
                  onChange={() => onToggle(item.id)}
                  className="mt-1 cursor-pointer"
                />

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    {item.productSku && (
                      <span className="font-mono text-2xs text-[var(--color-text-subtle)] bg-[var(--color-surface-2)] px-1.5 py-0.5 rounded">
                        {item.productSku}
                      </span>
                    )}
                    <span className="text-sm font-medium text-[var(--color-text)]">
                      {item.productName}
                    </span>
                    <span className="text-xs text-[var(--color-text-subtle)]">
                      · SOL {item.requestCode}
                    </span>
                    <MetaBadge meta={{ label: MODE_LABELS[item.deliveryMode] ?? item.deliveryMode, variant: "outline" }} className="font-normal shrink-0 text-2xs" />
                    {URGENCY_LABELS[item.urgency] && (
                      <MetaBadge meta={{ label: URGENCY_LABELS[item.urgency]!, variant: "warning" }} className="font-normal shrink-0" />
                    )}
                    {/* `default` y no `warning`: es una pista, no una alerta —la misma
                        que Aprobaciones pinta en quieto—. Con `warning` competía con
                        la urgencia de al lado, que sí pide atención. */}
                    {supLabel && (
                      <MetaBadge meta={{ label: `Sugerido: ${supLabel}`, variant: "default" }} className="font-normal shrink-0" />
                    )}
                    {item.isService && (
                      <MetaBadge meta={{ label: "Servicio", variant: "outline" }} className="font-normal shrink-0" />
                    )}
                  </div>
                  {item.vehicleLabel && (
                    <div className="mt-0.5 text-xs text-[var(--color-text-subtle)]">
                      Equipo: {item.vehicleLabel}
                      {item.workOrderFolio && ` · ${otLabel(item.workOrderFolio)}`}
                    </div>
                  )}
                  {item.isSparePart ? (
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                      <MetaBadge meta={{ label: "Repuesto de catálogo", variant: "primary" }} className="font-normal shrink-0 text-2xs" />
                      <span>{sparePartTag({ sku: null, partNumber: item.partNumber ?? null }) || "Sin N° de parte"}</span>
                      {item.linkedFromSheet && onUnlinkPart && (
                        <UnlinkPartButton item={item} onUnlinked={onUnlinkPart} />
                      )}
                    </div>
                  ) : onLinkPart && canCatalogLine(item) ? (
                    <div className="mt-1.5">
                      <Button type="button" variant={isSelected && lineNeedsCatalog(item) ? "primary" : "secondary"} size="sm" onClick={() => setCatalogingId(item.id)}>
                        <BookBookmark size={14} weight="bold" className="mr-1.5" aria-hidden="true" />
                        Catalogar
                      </Button>
                      {lineNeedsCatalog(item) && (
                        <span className="ml-2 text-xs text-[var(--color-warning-ink)]">Es para una OT o una nota de pedido: cataloga el repuesto para poder emitir la orden.</span>
                      )}
                    </div>
                  ) : null}
                  {/* SRE-10 (M23, D40): lo que ya hay en bodega, antes de comprar. Sólo la cantidad agregada;
                      comprar sigue permitido (D38): informa, no frena. */}
                  {item.stockAvailable != null && item.stockAvailable > 0 && (
                    <div className="mt-1 text-xs text-[var(--color-info-ink)]" data-testid={`oc-stock-${item.id}`}>
                      Hay {formatQty(item.stockAvailable, item.unitOfMeasure)} en la bodega de {item.worksiteName}
                      {item.stockAvailable >= item.quantity
                        ? " · alcanza para lo aprobado: revisa si basta con entregarlo desde bodega"
                        : " · cubre una parte de lo aprobado"}
                    </div>
                  )}
                  {/* M23: pedir que lo entreguen contra la solicitud, sin frenar la compra (D38). Sólo si el stock cubre entera la línea. */}
                  {item.stockAvailable != null && item.stockAvailable > 0 && item.stockAvailable >= item.quantity && (
                    <div className="mt-1.5">
                      <AskWarehouseDeliveryButton requestId={item.requestId} requestCode={item.requestCode} itemName={item.productName} />
                    </div>
                  )}
                  <div className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Aprobado: {formatQty(item.quantity, item.unitOfMeasure)}
                    {item.notes && ` · ${item.notes}`}
                    {isSelected && isPartial && (
                      <span className="text-[var(--color-warning-ink)]">
                        {" "}· El remanente ({formatQty(item.quantity - qty, item.unitOfMeasure)}) vuelve pendiente de OC
                      </span>
                    )}
                  </div>
                </div>

                {isSelected && (
                  <div className="flex flex-wrap items-start gap-2 shrink-0">
                    <div className="flex flex-col gap-1">
                      <label htmlFor={`qty-${item.id}`} className="text-2xs text-[var(--color-text-subtle)]">
                        Cantidad
                      </label>
                      <Input
                        id={`qty-${item.id}`}
                        type="number" step={quantityStep(item.unitOfMeasure)} min={quantityStep(item.unitOfMeasure)} max={item.quantity}
                        value={qty}
                        onChange={(e) => setItemQuantity(item, e.target.value)}
                        className="h-11 w-20 text-base tabular-nums sm:h-7 sm:text-sm"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor={`supplier-${item.id}`} className="text-2xs text-[var(--color-text-subtle)]">
                        Proveedor
                      </label>
                      <Select value={supplierForItem} onValueChange={(v) => setItemSupplier(item.id, v)}>
                        <SelectTrigger id={`supplier-${item.id}`} className="h-11 w-36 text-base sm:h-7 sm:text-xs">
                          <SelectValue placeholder="Seleccionar" />
                        </SelectTrigger>
                        <SelectContent>
                          {suppliers.map((s) => (
                            <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor={`price-${item.id}`} className="text-2xs text-[var(--color-text-subtle)]">
                        Precio unit.
                      </label>
                      <Input
                        id={`price-${item.id}`}
                        type="number" step="1" min="0"
                        // `price || ""` mostraba un 0 explícito como campo
                        // vacío, así que una OC en $0 se veía igual que una sin
                        // precio cargado. Y en un servicio el campo vacío es un
                        // dato: significa que el costo aún no se conoce.
                        value={price === null ? "" : String(price)}
                        onChange={(e) => setItemPrice(item.id, e.target.value)}
                        className="h-11 w-28 text-base tabular-nums sm:h-7 sm:text-sm"
                        placeholder={item.isService ? "Por definir" : "0"}
                        title={hint ?? (item.isService ? "Déjalo vacío si el costo aún no se conoce" : undefined)}
                      />
                      {hint ? (
                        <span className="text-2xs text-[var(--color-text-subtle)]">{hintSource}</span>
                      ) : item.isService && costPending ? (
                        <span className="text-2xs text-[var(--color-warning-ink)]">se registra después</span>
                      ) : price === 0 && !item.isService ? (
                        // F67: sin hint ni precio escrito la línea suma $0 y la orden no lo advertía.
                        <span className="text-2xs text-[var(--color-warning-ink)]">sin precio: queda en $0</span>
                      ) : null}
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor={`disc-${item.id}`} className="text-2xs text-[var(--color-text-subtle)]">
                        Desc. %
                      </label>
                      <Input
                        id={`disc-${item.id}`}
                        type="number" step="0.1" min="0" max="100"
                        value={disc || ""}
                        onChange={(e) => setItemDiscount(item.id, e.target.value)}
                        className="h-11 w-20 text-base tabular-nums sm:h-7 sm:text-sm"
                        placeholder="0"
                      />
                    </div>
                    <div className="flex flex-col gap-1 min-w-[80px] text-right">
                      <span className="text-2xs text-[var(--color-text-subtle)]">Subtotal</span>
                      <span className={`text-sm font-medium ${subtotal === null ? "text-[var(--color-warning-ink)]" : "tabular-nums text-[var(--color-text)]"}`}>
                        {subtotal === null ? "Costo pendiente" : formatCLP(subtotal)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {onLinkPart && (
        <OcCatalogSheet
          item={cataloging}
          canCreate={canCreateSparePart}
          unitLabels={unitLabels}
          onOpenChange={(open) => { if (!open) setCatalogingId(null) }}
          onLink={onLinkPart}
        />
      )}
    </div>
  )
}
