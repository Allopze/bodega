"use client"

import * as React from "react"
import { FilePdf, Trash, Upload, Warning } from "@phosphor-icons/react"
import { toast } from "@/lib/toast"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select"
import { nanoid } from "@/lib/id"
import { useListMotion } from "@/lib/hooks/use-list-motion"
import type { ItemRow, PendingCotizacion, SupplierOption } from "./request-form.types"

interface Props {
  item: ItemRow
  requestType: string
  maxFileSizeMb: number
  readOnly: boolean
  suppliers: SupplierOption[]
  /** Explica la regla vigente (con el umbral de repuestos); ver `quotationRuleHint`. */
  ruleHint?: string
  /**
   * Qué le falta a la solicitud según la regla única de cotizaciones
   * (`evaluateRequestQuotations`), o `null` si está en regla. Es el mismo texto
   * que el panel de pendientes y que rechazaría el servidor al enviar.
   */
  notice?: string | null
  onUpdate: (patch: Partial<ItemRow>) => void
}

/**
 * Respaldo si el formulario no manda `ruleHint` (siempre lo hace). Sin número:
 * el mínimo se configura en `/admin/parametros/compras` y un «3» fijo mentiría.
 */
const DEFAULT_RULE_HINT = "Se exige un mínimo de cotizaciones, o menos con una justificación en Notas generales. Cada archivo necesita proveedor y monto."

export function ItemEditorCotizaciones({ item, requestType, maxFileSizeMb, readOnly, suppliers, ruleHint, notice, onUpdate }: Props) {
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  // Cada archivo cargado es una tarjeta: entra y sale con AutoAnimate (pocas por línea de la solicitud).
  const listRef = useListMotion<HTMLUListElement>()
  const cotizacionesRef = React.useRef(item.cotizaciones)
  React.useEffect(() => { cotizacionesRef.current = item.cotizaciones })
  // Qué cotizaciones están en modo "escribir nombre" — puramente de UI, no
  // vive en PendingCotizacion para no inventarle un sentinel al dato.
  const [freeTextIds, setFreeTextIds] = React.useState<Set<string>>(new Set())

  const handleFileSelect = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files) return
    const newCots: PendingCotizacion[] = []
    for (const file of Array.from(files)) {
      if (file.size > maxFileSizeMb * 1024 * 1024) {
        toast.error(`${file.name} excede el tamaño máximo de ${maxFileSizeMb}MB`)
        continue
      }
      newCots.push({
        _id: nanoid(),
        file,
        fileName: file.name,
        fileSize: file.size,
        totalAmount: "",
        supplierId: "",
        supplierNameFree: "",
      })
    }
    if (newCots.length > 0) {
      onUpdate({ cotizaciones: [...cotizacionesRef.current, ...newCots] })
    }
    if (fileInputRef.current) fileInputRef.current.value = ""
  }, [onUpdate, maxFileSizeMb])

  const removeCotizacion = React.useCallback((id: string) => {
    onUpdate({ cotizaciones: cotizacionesRef.current.filter((c) => c._id !== id) })
  }, [onUpdate])

  const patchCotizacion = React.useCallback((id: string, patch: Partial<PendingCotizacion>) => {
    onUpdate({ cotizaciones: cotizacionesRef.current.map((c) => (c._id === id ? { ...c, ...patch } : c)) })
  }, [onUpdate])

  if (readOnly) return null

  return (
    <div className="ml-8 space-y-3">
      <div className="flex items-center justify-between">
        {/* En repuestos ya no siempre es obligatoria: bajo el umbral basta el precio estimado. */}
        <Field label="Cotizaciones" required={requestType === "servicios"} htmlFor={`cot-${item._key}`}>
          <p className="text-2xs text-(--color-text-subtle) mt-0.5">
            {ruleHint ?? DEFAULT_RULE_HINT}
          </p>
        </Field>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        id={`cot-${item._key}`}
        className="hidden"
        accept=".pdf,.jpg,.jpeg,.png"
        multiple
        onChange={handleFileSelect}
      />

      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="flex w-full items-center justify-center gap-2 rounded-(--radius) border border-dashed border-(--color-border) bg-(--color-surface-2) px-4 py-3 text-xs text-(--color-text-subtle) hover:border-(--color-primary) hover:text-(--color-primary) transition-colors duration-(--duration-fast)"
      >
        <Upload size={14} />
        {item.cotizaciones?.length
          ? "Agregar más cotizaciones"
          : "Seleccionar archivos (PDF, JPG, PNG)"}
      </button>

      {item.cotizaciones?.length > 0 && (
        <ul ref={listRef} className="space-y-2">
          {item.cotizaciones.map((cot) => {
            const showFreeText = suppliers.length === 0 || freeTextIds.has(cot._id)
            return (
              <li
                key={cot._id}
                className="space-y-2 rounded-(--radius) border border-(--color-border) bg-(--color-surface) px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <FilePdf size={14} className="shrink-0 text-(--color-text-subtle)" />
                  <span title={cot.fileName} className="flex-1 truncate text-xs text-(--color-text)">{cot.fileName}</span>
                  <span className="text-2xs text-(--color-text-muted)">
                    {(cot.fileSize / 1024).toFixed(0)} KB
                  </span>
                  <button
                    type="button"
                    onClick={() => removeCotizacion(cot._id)}
                    className="shrink-0 size-6 flex items-center justify-center rounded text-(--color-text-subtle) hover:text-(--color-danger) hover:bg-(--color-danger-tint) transition-colors"
                    aria-label="Quitar archivo"
                  >
                    <Trash size={12} />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Proveedor" htmlFor={`cot-sup-${cot._id}`}>
                    {!showFreeText ? (
                      <Select
                        value={cot.supplierId || "__free__"}
                        onValueChange={(v) => {
                          if (v === "__free__") {
                            setFreeTextIds((prev) => new Set(prev).add(cot._id))
                            patchCotizacion(cot._id, { supplierId: "" })
                          } else {
                            patchCotizacion(cot._id, { supplierId: v, supplierNameFree: "" })
                          }
                        }}
                      >
                        <SelectTrigger id={`cot-sup-${cot._id}`} className="h-8 text-xs">
                          <SelectValue placeholder="Seleccionar..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__free__">Escribir nombre...</SelectItem>
                          {suppliers.map((s) => (
                            <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Input
                        id={`cot-sup-${cot._id}`}
                        className="h-8 text-xs"
                        placeholder="Nombre del proveedor"
                        value={cot.supplierNameFree}
                        onChange={(e) => patchCotizacion(cot._id, { supplierNameFree: e.target.value, supplierId: "" })}
                      />
                    )}
                  </Field>
                  <Field label="Monto" htmlFor={`cot-amt-${cot._id}`}>
                    <Input
                      id={`cot-amt-${cot._id}`}
                      className="h-8 text-xs"
                      type="number"
                      min="0"
                      step="1"
                      placeholder="0"
                      value={cot.totalAmount}
                      onChange={(e) => patchCotizacion(cot._id, { totalAmount: e.target.value })}
                    />
                  </Field>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {notice && (item.cotizaciones?.length ?? 0) > 0 && (
        <p className="flex items-center gap-1.5 text-2xs text-(--color-warning-ink)">
          <Warning size={12} className="shrink-0" />
          {notice}
        </p>
      )}
    </div>
  )
}

/** Una cotización pendiente cuenta como completa cuando tiene proveedor y monto (LOG-9/UX-3). */
export function isCotizacionComplete(cot: PendingCotizacion): boolean {
  const hasSupplier = !!cot.supplierId || cot.supplierNameFree.trim().length > 0
  const amount = Number(cot.totalAmount)
  return hasSupplier && Number.isFinite(amount) && amount > 0
}
