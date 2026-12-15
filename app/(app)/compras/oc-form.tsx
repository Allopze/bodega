"use client"

import * as React from "react"
import { Warning } from "@phosphor-icons/react"
import Link from "next/link"
import { SubmitButton } from "@/components/ui/submit-button"
import { deliveryHelper, ocSubmitLabel } from "./oc-form.helpers"
import { Field } from "@/components/ui/field"
import { INITIAL_STATE } from "@/lib/form-state"
import { countOf } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { DatePicker } from "@/components/ui/date-picker"
import { Textarea } from "@/components/ui/textarea"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select"
import { useOcForm } from "./use-oc-form"
import { OcFormItems } from "./oc-form-items"
import { OcFormSummary } from "./oc-form-summary"
import { PAYMENT_TERMS_OPTIONS } from "./oc-form.types"
import type { SupplierOption, WorksiteOption, PendingItemOption } from "./oc-form.types"
import type { UnitLabels } from "@/lib/products/unit-label"

export type { SupplierOption, WorksiteOption, PendingItemOption }

export function OcForm({
  suppliers,
  worksites,
  pendingItems,
  initialWorksiteId,
  initialItemIds,
  canCreateSparePart = false,
  unitLabels,
  taxRate,
}: {
  suppliers:    SupplierOption[]
  worksites:    WorksiteOption[]
  pendingItems: PendingItemOption[]
  initialWorksiteId?: string
  initialItemIds?: string[]
  /** `repuestos:catalog`: «Catalogar» puede crear el repuesto, no sólo vincular uno existente. */
  canCreateSparePart?: boolean
  /** Código → rótulo del catálogo de unidades («bidon» → «Bidón»). */
  unitLabels?: UnitLabels
  /**
   * IVA vigente como factor (0,19 = 19 %), resuelto en el servidor con la fecha
   * de la orden. Sólo atraviesa el formulario: el cálculo lo hace `useOcForm`.
   */
  taxRate?: number
}) {
  const f = useOcForm({ suppliers, worksites, pendingItems, initialWorksiteId, initialItemIds, taxRate })

  return (
    <form action={f.action} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]">
      <input type="hidden" name="itemsJson"  value={f.itemsJson} />
      <input type="hidden" name="supplierId" value={f.supplierId} />
      <input type="hidden" name="worksiteId" value={f.worksiteId} />

      <div className="space-y-6">
        {/* Header fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="Faena" required htmlFor="ocWorksiteId">
          <Select value={f.worksiteId} onValueChange={f.setWorksiteId}>
            <SelectTrigger id="ocWorksiteId"><SelectValue placeholder="Selecciona faena" /></SelectTrigger>
            <SelectContent>
              {f.worksites.map((w: WorksiteOption) => (
                <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="Proveedor por defecto" htmlFor="supplierId">
          <Select value={f.supplierId} onValueChange={f.onSupplierValueChange}>
            <SelectTrigger id="supplierId"><SelectValue placeholder="Selecciona proveedor (opcional)" /></SelectTrigger>
            <SelectContent>
              {f.suppliers.map((s: SupplierOption) => (
                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        {/* A-30: era texto libre y los datos ya divergen ("30 días", "Contado",
            "CREDITO"). No se convirtió en `Select` a propósito: rechazaría los
            valores que ya existen en proveedores y OC históricas. Un `datalist`
            nativo guía hacia el vocabulario canónico sin bloquear lo demás, y el
            valor que trae el proveedor sigue autocompletándose. */}
        <Field label="Condición de pago" htmlFor="paymentTerms" helper="Elige una opción o escribe la condición acordada.">
          <Input
            id="paymentTerms"
            name="paymentTerms"
            list="payment-terms-options"
            value={f.paymentTerms}
            onChange={(e) => f.setPaymentTerms(e.target.value)}
            placeholder="30 días, contado, etc."
          />
          <datalist id="payment-terms-options">
            {PAYMENT_TERMS_OPTIONS.map((term) => <option key={term} value={term} />)}
          </datalist>
        </Field>

        {/* M13: opcional, pero con repuestos de una nota de pedido o de una OT el mecánico ve esta fecha en su app. */}
        <Field label="Entrega estimada" htmlFor="estimatedDelivery" helper={deliveryHelper(f.includedItems)}>
          <DatePicker
            id="estimatedDelivery"
            name="estimatedDelivery"
            value={f.estDelivery}
            onChange={f.setEstDelivery}
          />
        </Field>

        <Field label="Dirección de entrega" className="md:col-span-2" htmlFor="deliveryAddress">
          <Input
            id="deliveryAddress"
            name="deliveryAddress"
            value={f.address}
            onChange={(e) => f.setAddress(e.target.value)}
            placeholder="Dirección donde se recibirán los ítems"
          />
        </Field>

        <Field label="Notas" className="md:col-span-2" htmlFor="ocNotes">
          <Textarea
            id="ocNotes"
            name="notes"
            value={f.notes}
            onChange={(e) => f.setNotes(e.target.value)}
            rows={2}
            placeholder="Instrucciones adicionales para el proveedor..."
          />
        </Field>
        </div>

        {/* Item selection */}
        <OcFormItems
          filteredItems={f.filteredItems}
          filteredByWorksite={f.filteredByWorksite}
          selectedItems={f.selectedItems}
          suppliers={f.suppliers}
          worksiteId={f.worksiteId}
          search={f.search}
          worksiteModes={f.worksiteModes}
          modeFilter={f.modeFilter}
          onModeChange={f.handleModeChange}
          onToggle={f.toggleItem}
          onToggleAll={f.toggleAll}
          onSearchChange={f.setSearch}
          itemPrice={f.itemPrice}
          itemDiscount={f.itemDiscount}
          setItemPrice={f.setItemPrice}
          setItemDiscount={f.setItemDiscount}
          itemQuantity={f.itemQuantity}
          setItemQuantity={f.setItemQuantity}
          resolveItemSupplierId={f.resolveItemSupplierId}
          setItemSupplier={f.setItemSupplier}
          onLinkPart={f.linkSparePart}
          onUnlinkPart={f.unlinkSparePart}
          canCreateSparePart={canCreateSparePart}
          unitLabels={unitLabels}
        />

        {/* Error */}
        {f.state.ok === false && f.state.message && f.state !== INITIAL_STATE && (
          <p className="text-sm text-[var(--color-danger)] flex items-center gap-1.5">
            <Warning size={14} /> {f.state.message}
          </p>
        )}

        {f.uncataloguedCount > 0 && (
          <p role="status" className="text-sm text-[var(--color-warning-ink)] flex items-center gap-1.5">
            <Warning size={14} />
            {f.uncataloguedCount === 1 ? "Falta catalogar 1 repuesto" : `Faltan catalogar ${f.uncataloguedCount} repuestos`}: sin catálogo la orden no se puede emitir. Usa «Catalogar» en cada línea marcada.
          </p>
        )}

        {/* F17: sin proveedor la orden no se crea; dice cuántas líneas faltan en vez de fallar recién al tocar «Crear OC». */}
        {f.missingSupplier && (
          <p role="status" className="text-sm text-[var(--color-warning-ink)] flex items-center gap-1.5">
            <Warning size={14} />
            {f.missingSupplier}. Elige un «Proveedor por defecto» arriba o uno en cada línea elegida.
          </p>
        )}

        {/* F67: no bloquea —puede que el precio aún no se sepa—, pero una línea en $0 no se crea sin que se diga. */}
        {f.zeroPriceCount > 0 && (
          <p role="status" className="text-sm text-[var(--color-warning-ink)] flex items-center gap-1.5">
            <Warning size={14} />
            {countOf(f.zeroPriceCount, "línea")} sin precio: {f.zeroPriceCount === 1 ? "quedará" : "quedarán"} en $0 en la orden. Escribe el precio o créala así si aún no lo sabes.
          </p>
        )}

        {/* Submit */}
        <div className="flex items-center justify-end gap-3 pt-2 border-t border-[var(--color-border)]">
          <Link
            href="/compras"
            className="text-sm text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
          >
            Cancelar
          </Link>
          <SubmitButton
            label={ocSubmitLabel(f.includedItems.length, f.supplierGroupCount)}
            loadingLabel="Creando..."
            variant="primary"
            disabled={f.includedItems.length === 0 || !f.worksiteId || f.uncataloguedCount > 0 || f.missingSupplierCount > 0}
          />
        </div>
      </div>

      <OcFormSummary
        includedItems={f.includedItems}
        worksiteId={f.worksiteId}
        supplierId={f.supplierId}
        supplierGroupCount={f.supplierGroupCount}
        totals={f.totals}
        zeroPriceLines={f.zeroPriceCount}
      />
    </form>
  )
}
