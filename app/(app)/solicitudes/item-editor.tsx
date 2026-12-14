"use client"

import * as React from "react"
import { Package, Trash, Warning } from "@phosphor-icons/react"
import { Input } from "@/components/ui/input"
import { Field } from "@/components/ui/field"
import { MetaBadge } from "@/components/states/state-badge"
import { Combobox } from "@/components/ui/combobox"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select"
import { COST_PENDING_LABEL, normalizeEquipmentCode } from "@/lib/products/service-items"
import { ProductPicker } from "./product-picker"
import type { ItemRow, ProductOption, SparePartOption, SupplierOption, WorkerOption, EquipmentOption, VehicleOption } from "./request-form.types"
import { QUOTATION_TYPES } from "@/lib/request-types"
import { ItemEditorEquipment } from "./item-editor-equipment"
import { ItemEditorSparePart } from "./item-editor-spare-part"
import { sparePartFacts } from "./spare-part-options"
import { ItemEditorSupplier } from "./item-editor-supplier"
import { ItemEditorCotizaciones } from "./item-editor-cotizaciones"
import { VariantSelector } from "./variant-selector"
import { getVariantAxes } from "./variant-selector.helpers"
import { ItemEditorAttributes } from "./item-editor-attributes"
import { groupProductVariants, formatVariantProductName } from "@/lib/products/variant-grouping"
import { URGENCY_OPTS } from "./request-form.constants"
import { getWorkerEppStatusAction, type WorkerEppStatusResult } from "./actions"
import { formatCLP, formatDate, formatQty } from "@/lib/utils"
import { getEditableItemAttributes } from "./item-editor-attributes.helpers"

// ── Props ─────────────────────────────────────────────────────────────────────

interface ItemEditorProps {
  item:            ItemRow
  idx:             number
  products:        ProductOption[]
  /** Repuestos que el formulario conoce (los de la solicitud y los elegidos): la ficha del ítem. */
  spareParts?:     SparePartOption[]
  suppliers:       SupplierOption[]
  workers?:        WorkerOption[]
  equipment?:      EquipmentOption[]
  /** Equipos de flota del selector de repuestos/servicios (se filtran por `worksiteId`). */
  vehicles?:       VehicleOption[]
  /** Faena elegida en el formulario. */
  worksiteId?:     string
  /**
   * SRE-4 (M23): cuánto hay de este producto en la bodega de la faena, leído sin bloqueo al elegirlo.
   * Sólo informa; `null`/ausente = no hay nada que decir (sin stock, o todavía no se sabe).
   */
  stockAvailable?: number | null
  stockWorksiteName?: string
  readOnly:        boolean
  requestType?:    string
  maxFileSizeMb:   number
  /** Cómo está la regla de cotizaciones de la solicitud (ver `request-form.helpers`). */
  quotationRule?:   string
  quotationNotice?: string | null
  onUpdate:        (patch: Partial<ItemRow>) => void
  onSelectVehicle?: (vehicleId: string) => void
  onSelectWorkOrder?: (workOrderId: string) => void
  onSelectProduct: (pid: string) => void
  /** Repuesto elegido del buscador (viene del servidor, con sus datos). */
  onSelectSparePart?: (part: SparePartOption) => void
  onSelectFreeProduct: (name: string) => void
  onClearProduct:  () => void
  onUpdateAttr:    (i: number, v: string) => void
  onUpdateWorker:  (workerId: string) => void
  onRemove:        () => void
  canRemove:       boolean
}

const noop = () => {}
const NO_SPARE_PARTS: SparePartOption[] = []

// ── Component ─────────────────────────────────────────────────────────────────

export function ItemEditor({
  item, idx, products, spareParts = NO_SPARE_PARTS, suppliers, workers, equipment, vehicles = [], worksiteId = "", stockAvailable = null, stockWorksiteName, readOnly, requestType, maxFileSizeMb,
  quotationRule, quotationNotice,
  onUpdate, onSelectVehicle = noop, onSelectWorkOrder = noop, onSelectProduct, onSelectSparePart, onSelectFreeProduct, onClearProduct, onUpdateAttr, onUpdateWorker,
  onRemove, canRemove,
}: ItemEditorProps) {
  const isQuotationType    = QUOTATION_TYPES.has(requestType ?? "")
  // El proveedor sugerido sirve a quien compra repuestos (precio estimado y
  // proveedor orientan la OC); servicios y el resto lo resuelven distinto.
  const showSupplier = !isQuotationType || requestType === "repuestos"
  const selectedProduct = item.productId ? products.find((product) => product.id === item.productId) : null
  // Repuesto del catálogo: se busca aparte del producto general (no tiene
  // atributos, tallas ni colaborador).
  const selectedPart = requestType === "repuestos" && item.productId
    ? spareParts.find((part) => part.id === item.productId)
    : undefined
  const variants = selectedProduct
    ? groupProductVariants(products).find((group) => group.variants.some((variant) => variant.id === selectedProduct.id))?.variants ?? []
    : []
  // Los atributos que elige el selector de variante (talla, color…) no se
  // repiten como campos sueltos ni en el resumen de consulta. Conjunto propio de
  // strings y no un `.map` del resultado: el React Compiler supone que ese
  // resultado puede ser alias de `selectedProduct` y descarta los `useMemo` de abajo.
  const variantAxisNames = new Set<string>()
  for (const axis of (selectedProduct ? getVariantAxes(variants, selectedProduct.id) : null) ?? []) {
    variantAxisNames.add(axis.attributeName.toLocaleLowerCase("es-CL"))
  }

  const workerRequired = selectedProduct?.requiresWorker ?? false
  const quantityDriver = item.attributes.find((attribute) => attribute.drivesQuantity)

  // El servicio declara qué familia de equipos atiende. El equipo se identifica
  // por su código interno y no eligiéndolo de una lista: el registro de
  // instrumentos se forma con estas solicitudes, y exigir que el aparato ya
  // estuviera dado de alta dejaba el servicio imposible de pedir. Los códigos ya
  // conocidos se ofrecen como sugerencias, no como opciones cerradas.
  const equipmentKind = selectedProduct?.equipmentKind ?? null
  const showEquipmentPicker = !isQuotationType && (!!equipmentKind || (readOnly && !!item.equipmentCode))
  const knownEquipment = React.useMemo(
    () => (equipment ?? []).filter((option) => !equipmentKind || option.kind === equipmentKind),
    [equipment, equipmentKind],
  )
  const matchedEquipment = React.useMemo(() => {
    const code = normalizeEquipmentCode(item.equipmentCode)
    return code ? knownEquipment.find((option) => option.code === code) : undefined
  }, [knownEquipment, item.equipmentCode])
  // En consulta el bloque se muestra si el ítem tiene colaborador, aunque la
  // pantalla no cargue el padrón de trabajadores (la ficha de detalle no lo pasa).
  const showWorkerPicker = !isQuotationType && (
    workerRequired
    || (requestType === "epp" && !!workers?.length)
    || (!!item.workerId && (readOnly || !!workers?.length))
  )
  const workerOptions = React.useMemo(
    () => (workers ?? []).map((worker) => ({
      value: worker.id,
      label: `${worker.firstName} ${worker.lastName}`,
      hint:  worker.rut ?? undefined,
    })),
    [workers],
  )

  const [statusInfo, setStatusInfo] = React.useState<WorkerEppStatusResult | null>(null)

  React.useEffect(() => {
    let active = true
    if (!readOnly && requestType === "epp" && item.workerId && item.productId) {
      getWorkerEppStatusAction(item.workerId, item.productId).then((res) => {
        if (active) setStatusInfo(res)
      })
    }
    return () => { active = false }
  }, [readOnly, requestType, item.workerId, item.productId])

  if (readOnly) {
    const attributeDetails = isQuotationType
      ? [
          // Con un repuesto de catálogo el SKU, el N° de parte y la marca salen del
          // producto; el N° de parte libre sólo existe en los ítems sin catálogo.
          ...(selectedPart ? sparePartFacts(selectedPart) : [{ label: "N° de parte", value: item.partNumber }]),
          { label: "Ubicación", value: item.location },
          { label: "Equipo / máquina", value: item.equipmentName },
          { label: "Patente / código interno", value: item.patent },
          { label: "Marca", value: item.brand },
          { label: "Modelo", value: item.model },
        ].filter((detail) => detail.value.trim())
      : getEditableItemAttributes(item.attributes)
          .filter(({ attribute }) =>
            attribute.value.trim()
            && !attribute.drivesQuantity
            && !variantAxisNames.has(attribute.attributeName.toLocaleLowerCase("es-CL")),
          )
          .map(({ attribute }) => ({ label: attribute.attributeName, value: attribute.value }))
    const supplierName = item.suggestedSupplierId
      ? suppliers.find((supplier) => supplier.id === item.suggestedSupplierId)?.name
      : item.supplierHint
    const facts = [
      { label: "Cantidad", value: formatQty(Number(item.quantity)) },
      { label: "Unidad", value: item.unitOfMeasure },
      ...(!isQuotationType ? [{ label: "Urgencia", value: URGENCY_OPTS.find((option) => option.value === item.urgency)?.label ?? item.urgency }] : []),
      ...(item.workerId ? [{ label: "Colaborador", value: item.workerName || "Sin asignar" }] : []),
      ...(showEquipmentPicker && item.equipmentCode ? [{ label: "Código del equipo", value: item.equipmentLabel || item.equipmentCode }] : []),
      ...(item.emergencyResourceId ? [{ label: "Activo de emergencia", value: item.emergencyResourceLabel || "Registrado en la solicitud" }] : []),
      ...(item.vehicleId ? [{ label: "Equipo de flota", value: item.vehicleLabel || "Equipo vinculado" }] : []),
      ...(item.workOrderId ? [{ label: "Orden de trabajo", value: item.workOrderFolio || "Vinculada" }] : []),
      ...(item.estimatedUnitPrice.trim() ? [{ label: "Precio estimado", value: `${formatCLP(Number(item.estimatedUnitPrice))} c/u` }] : []),
      ...(showSupplier && supplierName ? [{ label: "Proveedor sugerido", value: supplierName }] : []),
    ].filter((fact) => fact.value.trim())

    return (
      <article className="rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface-2)] text-xs font-mono text-[var(--color-text-muted)]">
            {idx + 1}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-sm font-semibold text-[var(--color-text)]">
                {item.productId ? formatVariantProductName(item.productName, [], item.attributes.map((attribute) => ({ name: attribute.attributeName, value: attribute.value }))) : item.productNameFree || "Ítem sin descripción"}
              </h3>
              {selectedProduct?.isService && (
                <MetaBadge meta={{ label: `${COST_PENDING_LABEL}`, variant: "outline" }} title="El precio de este servicio se conoce al ejecutarlo o facturarlo; se registra sobre la orden de compra." />
              )}
              {(selectedProduct?.isInactive || selectedPart?.isInactive) && (
                <span className="inline-flex items-center rounded-full border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] px-1.5 py-px text-2xs font-medium text-[var(--color-warning-ink)]">
                  Inactivo
                </span>
              )}
            </div>
            {facts.length > 0 && (
              <dl className="mt-2 grid gap-x-5 gap-y-1.5 border-t border-[var(--color-border)] pt-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
                {facts.map((fact) => (
                  <div key={fact.label} className="flex min-w-0 gap-1.5">
                    <dt className="shrink-0 text-[var(--color-text-subtle)]">{fact.label}:</dt>
                    <dd className="min-w-0 break-words text-[var(--color-text)]">{fact.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {attributeDetails.length > 0 && (
              <dl aria-label="Detalles del ítem" className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {attributeDetails.map((detail) => (
                  <div key={detail.label} className="flex gap-1.5">
                    <dt className="text-[var(--color-text-subtle)]">{detail.label}:</dt>
                    <dd className="text-[var(--color-text)]">{detail.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {item.notes.trim() && (
              <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">
                <span className="font-medium text-[var(--color-text-subtle)]">Observación:</span> {item.notes}
              </p>
            )}
          </div>
        </div>
      </article>
    )
  }

  return (
    <div className="rounded-(--radius-2xl) bg-(--color-surface) shadow-(--shadow-card) p-4 space-y-4">
      {/* Row header */}
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-(--color-surface-2) text-2xs font-mono text-(--color-text-muted)">
          {idx + 1}
        </span>

        {/* Product picker / Description */}
        <div className="flex-1 space-y-2">
          {requestType === "repuestos" ? (
            <ItemEditorSparePart
              item={item}
              spareParts={spareParts}
              vehicles={vehicles}
              onUpdate={onUpdate}
              onSelectProduct={onSelectProduct}
              onSelectSparePart={onSelectSparePart}
              onClearProduct={onClearProduct}
            />
          ) : isQuotationType ? (
            <Field label="Descripción" required htmlFor={`desc-${item._key}`}>
              <Input
                id={`desc-${item._key}`}
                className="h-8 text-sm"
                placeholder="Describe el ítem requerido..."
                value={item.productNameFree}
                onChange={(e) => onUpdate({ productNameFree: e.target.value, productId: null })}
                disabled={readOnly}
              />
            </Field>
          ) : item.productId ? (
            <div className="flex items-center gap-2">
              <Package size={14} className="text-(--color-text-subtle) shrink-0" />
              <span className="flex-1 text-sm font-medium text-(--color-text)">
                {formatVariantProductName(item.productName, [], item.attributes.map((a) => ({ name: a.attributeName, value: a.value })))}
                {selectedProduct?.isService && (
                  <MetaBadge meta={{ label: `${COST_PENDING_LABEL}`, variant: "outline" }} title="El precio de este servicio se conoce al ejecutarlo o facturarlo; se registra sobre la orden de compra." className="ml-1.5 font-normal align-middle" />
                )}
                {selectedProduct?.isInactive && (
                  <span className="ml-1.5 inline-flex items-center rounded-full bg-(--color-warning-tint) border border-(--color-warning-line) px-1.5 py-px text-2xs font-medium text-(--color-warning-ink)" title="Este producto fue desactivado del catálogo">
                    inactivo
                  </span>
                )}
              </span>
              {!readOnly && (
                <button
                  type="button"
                  onClick={onClearProduct}
                  className="inline-flex min-h-6 items-center px-1 text-(--color-text-subtle) hover:text-(--color-danger) text-xs transition-colors duration-(--duration-fast)"
                >
                  Cambiar
                </button>
              )}
            </div>
          ) : item.productNameFree ? (
            <div className="flex items-center gap-2 rounded-(--radius) border border-(--color-warning-line) bg-(--color-warning-tint) px-3 py-2">
              <Package size={14} className="text-(--color-text-subtle) shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-(--color-text)">{item.productNameFree}</p>
                <p className="text-2xs text-(--color-text-subtle)">Ítem histórico sin catálogo</p>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => onUpdate({ productNameFree: "" })}
                  className="shrink-0 text-xs text-(--color-primary) transition-colors duration-(--duration-fast) hover:text-(--color-primary-ink)"
                >
                  Elegir catálogo
                </button>
              )}
            </div>
          ) : (
            !readOnly && (
              <ProductPicker
                products={products}
                onSelectProduct={(pid) => onSelectProduct(pid)}
                onSelectFreeText={(name) => onSelectFreeProduct(name)}
              />
            )
          )}
        </div>

        {/* Remove button */}
        {!readOnly && canRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="mt-0.5 size-6 flex items-center justify-center shrink-0 rounded text-(--color-text-subtle) hover:text-(--color-danger) hover:bg-(--color-surface-2) transition-colors duration-(--duration-fast)"
            aria-label="Eliminar ítem"
          >
            <Trash size={14} />
          </button>
        )}
      </div>

      {selectedProduct && variants.length > 1 && (
        <div className="ml-8">
          <VariantSelector
            variants={variants}
            selectedVariantId={selectedProduct.id}
            readOnly={readOnly}
            onSelect={onSelectProduct}
            itemKey={item._key}
          />
        </div>
      )}

      {/* SRE-4 (M23): lo que ya hay en bodega, a la vista apenas se elige el producto (y la talla), no
          sólo en el aviso al enviar. Sólo informa: «Pedir entrega a bodega» aparece en ese aviso. */}
      {!isQuotationType && item.productId && stockAvailable !== null && stockAvailable > 0 && (
        <p className="ml-8 flex items-start gap-1.5 text-xs text-(--color-info-ink)" data-testid={`stock-glance-${item._key}`}>
          <Package size={13} aria-hidden className="mt-px shrink-0" />
          <span>
            Hay <strong>{formatQty(stockAvailable, item.unitOfMeasure)}</strong> en la bodega{stockWorksiteName ? ` de ${stockWorksiteName}` : ""}
            {stockCoverage(stockAvailable, Number(item.quantity))}
          </span>
        </p>
      )}

      {/* Colaborador — para EPP (opcional, sugiere tallas) y para cualquier
          producto que lo exija (`requiresWorker`: vacunas y lo que venga).
          Se muestra también en consulta: la ficha de una solicitud enviada tiene
          que decir para quién es. */}
      {showWorkerPicker && (
        <div className="ml-8 max-w-sm">
          <Field
            label="Colaborador"
            required={workerRequired}
            htmlFor={`worker-${item._key}`}
            helper={readOnly ? undefined : workerRequired
              ? `Obligatorio para ${selectedProduct?.name ?? "este ítem"}. Busca por nombre o RUT.`
              : "Opcional. Si se asigna, las tallas se sugerirán automáticamente."}
          >
            {readOnly ? (
              <Input
                id={`worker-${item._key}`}
                className="h-8 text-sm disabled:opacity-100 disabled:cursor-default"
                value={item.workerName || "Sin asignar"}
                disabled
                readOnly
              />
            ) : (
              <Combobox
                id={`worker-${item._key}`}
                options={workerOptions}
                value={item.workerId}
                onChange={onUpdateWorker}
                placeholder="Buscar colaborador..."
                clearLabel={workerRequired ? undefined : "Sin asignar"}
              />
            )}
          </Field>
          {!readOnly && item.workerId && item.workerName && !workerRequired && (
            <p className="mt-1 text-2xs text-(--color-text-subtle)">
              Usando tallas registradas para {item.workerName}
            </p>
          )}

          {/* F-6: Advertencia de solicitud duplicada */}
          {statusInfo?.activeRequest && (
            <div className="mt-2 flex items-start gap-1.5 rounded border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] p-2 text-xs text-[var(--color-warning-ink)] font-medium">
              <Warning size={14} aria-hidden className="mt-px shrink-0" />
              <span>Ya existe la solicitud <strong>{statusInfo.activeRequest.code}</strong> en trámite para este trabajador.</span>
            </div>
          )}

          {/* F-2: Vigencia / Entrega previa */}
          {statusInfo?.lastDelivery && (
            <div className="mt-1 text-xs">
              <span className="text-[var(--color-text-subtle)]">Última entrega: </span>
              <span className="font-medium text-[var(--color-text)]">{formatDate(statusInfo.lastDelivery.deliveredAt)}</span>
            </div>
          )}
        </div>
      )}

      {/* Equipo del registro — servicios sobre instrumentos (monogás, alcotest).
          Apunta a `service_equipment` en vez de re-escribir código y serie. */}
      {showEquipmentPicker && (
        <div className="ml-8 max-w-sm">
          <Field
            label="Código del equipo"
            required={!!equipmentKind}
            htmlFor={`equipment-${item._key}`}
            helper={readOnly ? undefined : "El código interno grabado en el aparato. Se registra el equipo, no una copia de sus datos."}
          >
            {readOnly ? (
              <Input
                id={`equipment-${item._key}`}
                className="h-8 text-sm disabled:opacity-100 disabled:cursor-default"
                value={item.equipmentLabel || item.equipmentCode || "Sin asignar"}
                disabled
                readOnly
              />
            ) : (
              <>
                <Input
                  id={`equipment-${item._key}`}
                  className="h-8 text-sm font-mono"
                  list={`equipment-codes-${item._key}`}
                  autoComplete="off"
                  placeholder="Ej: MG-014 o 000123456789"
                  value={item.equipmentCode}
                  onChange={(e) => onUpdate({ equipmentCode: e.target.value })}
                />
                <datalist id={`equipment-codes-${item._key}`}>
                  {knownEquipment.map((option) => (
                    <option key={option.id} value={option.code}>{option.name}</option>
                  ))}
                </datalist>
              </>
            )}
          </Field>
          {!readOnly && item.equipmentCode.trim() !== "" && (
            <p className="mt-1 text-2xs text-(--color-text-subtle)">
              {matchedEquipment
                ? `Ya está en el catálogo: ${matchedEquipment.name}.`
                : "No está en el catálogo: se dará de alta con este código en la faena de la solicitud."}
            </p>
          )}
        </div>
      )}

      {item.emergencyResourceId && (
        <div className="ml-8 max-w-sm rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2">
          <p className="text-eyebrow">Activo de emergencia</p>
          <p className="mt-0.5 text-sm font-medium text-[var(--color-text)]">{item.emergencyResourceLabel || item.emergencyResourceId}</p>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">Al enviar, termina su asignación vigente y la cobertura queda en brecha hasta instalar un reemplazo.</p>
        </div>
      )}

      {/* Quantity + unit + (urgency for catalog types only) */}
      <div className={`ml-8 grid gap-3 ${isQuotationType ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3"}`}>
        {/* Cuando el catálogo declara que un atributo gobierna la cantidad
            (el nº de dosis de una vacuna), este campo pasa a ser de lectura:
            eran dos números para el mismo dato y nada obligaba a que
            coincidieran. El servidor la deriva del atributo igual. */}
        <Field
          label="Cantidad"
          required={!quantityDriver}
          htmlFor={`qty-${item._key}`}
          helper={!readOnly && quantityDriver ? `Se toma de ${quantityDriver.attributeName}.` : undefined}
        >
          <Input
            id={`qty-${item._key}`}
            type="number"
            min="0.01"
            step="any"
            className="h-8 text-sm tabular-nums disabled:opacity-100 disabled:cursor-default"
            value={item.quantity}
            onChange={(e) => onUpdate({ quantity: e.target.value })}
            disabled={readOnly || !!quantityDriver}
            readOnly={!!quantityDriver}
          />
        </Field>

        {/* Texto libre para una unidad de medida produce los mismos datos sucios
            que la condición de pago (A-30): "unidad"/"Unidad"/"un". Mismo remedio
            —`datalist` nativo— porque el catálogo de unidades lo administra el
            usuario y un `Select` rechazaría las que ya existen en productos
            heredados (hallazgo nuevo, auditoría UI/UX 2026-07-29 §5.7). */}
        <Field label="Unidad" htmlFor={`uom-${item._key}`}>
          <Input
            id={`uom-${item._key}`}
            className="h-8 text-sm"
            list="unit-of-measure-options"
            value={item.unitOfMeasure}
            onChange={(e) => onUpdate({ unitOfMeasure: e.target.value })}
            disabled={readOnly}
          />
        </Field>

        {!isQuotationType && (
          <Field label="Urgencia" htmlFor={`urg-${item._key}`}>
            <Select
              value={item.urgency}
              onValueChange={(v) => onUpdate({ urgency: v })}
              disabled={readOnly}
            >
              <SelectTrigger id={`urg-${item._key}`} className="h-8 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {URGENCY_OPTS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>

      {/* Equipment data — quotation types (repuestos/servicios) */}
      {isQuotationType && (
        <ItemEditorEquipment
          item={item}
          requestType={requestType ?? ""}
          readOnly={readOnly}
          vehicles={vehicles}
          worksiteId={worksiteId}
          catalogPrice={selectedPart?.lastPrice ?? null}
          onUpdate={onUpdate}
          onSelectVehicle={onSelectVehicle}
          onSelectWorkOrder={onSelectWorkOrder}
        />
      )}

      {/* Supplier hint — catalog types and repuestos (hidden for servicios) */}
      {showSupplier && (
        <ItemEditorSupplier
          item={item}
          suppliers={suppliers}
          readOnly={readOnly}
          onUpdate={onUpdate}
        />
      )}

      {/* Notes — hidden for quotation types */}
      {!isQuotationType && (
        <div className="ml-8">
          <Field label="Observación" htmlFor={`notes-${item._key}`}>
            <Input
              id={`notes-${item._key}`}
              className="h-8 text-sm"
              placeholder="Detalle opcional del ítem..."
              value={item.notes}
              onChange={(e) => onUpdate({ notes: e.target.value })}
              disabled={readOnly}
            />
          </Field>
        </div>
      )}

      {/* Cotizaciones upload — for quotation types */}
      {isQuotationType && (
        <ItemEditorCotizaciones
          item={item}
          requestType={requestType ?? ""}
          maxFileSizeMb={maxFileSizeMb}
          readOnly={readOnly}
          suppliers={suppliers}
          ruleHint={quotationRule}
          notice={quotationNotice}
          onUpdate={onUpdate}
        />
      )}

      {/* Attributes — for non-quotation types only */}
      {!isQuotationType && (
        <ItemEditorAttributes
          item={item}
          readOnly={readOnly}
          onUpdate={onUpdate}
          onUpdateAttr={onUpdateAttr}
          hiddenAttributeNames={[...variantAxisNames]}
        />
      )}
    </div>
  )
}

/** «· alcanza para lo que pides» / «· cubre una parte»: sólo cuando ya hay una cantidad escrita. */
function stockCoverage(available: number, requested: number): string {
  if (!Number.isFinite(requested) || requested <= 0) return ""
  return available >= requested ? " · alcanza para lo que pides" : " · cubre una parte de lo que pides"
}
