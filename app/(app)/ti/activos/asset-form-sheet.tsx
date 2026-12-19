"use client"

import * as React from "react"
import { toast } from "@/lib/toast"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useHighlightSaved } from "@/lib/hooks/use-highlight-saved"
import { keptValues } from "@/lib/validation/action-values"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import {
  Sheet, SheetContent, SheetHeader, SheetBody, SheetFooter,
  SheetTitle, SheetDescription, SheetCloseButton, SheetTrigger,
} from "@/components/admin/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Field, FieldGroup } from "@/components/ui/field"
import { DatePicker } from "@/components/ui/date-picker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { OptionSelect } from "@/components/ui/option-select"
import Link from "next/link"
import { PencilSimple, Plus } from "@phosphor-icons/react"
import { createAssetAction, updateAssetAction } from "./actions"
import { IT_ASSET_STATUS_META } from "@/lib/services/ti/constants"
import type { ItAssetFormData } from "@/lib/validation/ti"

interface AssetFormSheetProps {
  trigger: React.ReactNode
  assetTypes: { id: string; name: string; category: string; hasSpecs: boolean; isActive?: boolean; codePrefix?: string }[]
  suppliers: { id: string; name: string }[]
  worksites: { id: string; name: string }[]
  /** El usuario administra el catálogo de tipos: el alta sin tipos le enlaza ahí. */
  canManageTypes?: boolean
  /** Modo edición: activo existente. */
  editAsset?: ItAssetFormData & { id: string }
  /** «Aquí quedó»: el alta que se cierra sobre el inventario resalta el activo nuevo. La edición vive en la ficha. */
  highlightSaved?: boolean
}

const EMPTY_FORM: Record<string, string> = {}

export function AssetFormSheet({ trigger, ...formProps }: AssetFormSheetProps) {
  const [open, setOpen] = React.useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent className="sm:max-w-xl">
        {/* El formulario —y con él el estado de la acción— vive dentro del contenido, que Radix desmonta al cerrar:
            cada apertura parte del registro y no de lo que se rechazó la vez anterior (revisión 2026-12-06). */}
        <AssetForm {...formProps} onDone={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  )
}

function AssetForm({ assetTypes, worksites, suppliers, editAsset, canManageTypes = false, highlightSaved = false, onDone }: Omit<AssetFormSheetProps, "trigger"> & { onDone: () => void }) {
  const [typeId, setTypeId] = React.useState(editAsset?.assetTypeId ?? "")
  const action = editAsset ? updateAssetAction : createAssetAction
  const highlight = useHighlightSaved()
  const [state, formAction] = useFormAction<ActionState>(async (prev, formData) => {
    const result = await action(prev, formData)
    if (result.ok) {
      toast.success(result.message ?? (editAsset ? "Activo actualizado" : "Activo creado"))
      onDone()
      if (highlightSaved) highlight(result.data?.id)
    } else if (result.message && !result.fieldErrors) {
      toast.error(result.message)
    }
    return result
  }, {
    initialState: INITIAL_STATE,
    keep: [
      "code", "brand", "model", "serialNumber", "location",
      "cost", "purchaseDocRef", "processor", "ram", "storage", "os", "observations",
    ],
  })
  const kept = keptValues(state)

  const activeTypes = assetTypes.filter((t) => t.isActive !== false || t.id === editAsset?.assetTypeId)
  const selectedType = assetTypes.find((t) => t.id === typeId)
  const showSpecs = Boolean(selectedType?.hasSpecs)

  return (
    <form action={formAction} className="flex flex-col flex-1 min-h-0">
      {editAsset && <input type="hidden" name="id" value={editAsset.id} />}
      <SheetHeader>
        <div>
          <SheetTitle>{editAsset ? `Editar ${editAsset.code}` : "Nuevo activo"}</SheetTitle>
          <SheetDescription>
            {editAsset ? "Actualiza los datos del activo. El historial se conserva." : "Registra un activo tecnológico en el inventario."}
          </SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>

      <SheetBody className="space-y-4">
        {state.message && !state.ok && !state.fieldErrors && (
          <p className="text-sm text-[var(--color-danger-ink)]" role="alert">{state.message}</p>
        )}

        <FieldGroup>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Código interno"
              required={Boolean(editAsset)}
              error={editAsset ? state.fieldErrors?.code?.[0] : undefined}
              helper={editAsset
                ? undefined
                : selectedType?.codePrefix
                  ? `Se genera automáticamente al guardar con el prefijo ${selectedType.codePrefix} (ej. ${selectedType.codePrefix}-001).`
                  : "Se genera automáticamente al guardar según el tipo de activo."}
            >
              {editAsset ? (
                <Input name="code" defaultValue={kept("code") ?? editAsset.code ?? EMPTY_FORM["code"]} placeholder="TI-NB-0042" maxLength={40} />
              ) : (
                <p className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text-muted)]">
                  Automático
                </p>
              )}
            </Field>
            <Field label="Tipo de activo" required error={state.fieldErrors?.assetTypeId?.[0]}>
              {activeTypes.length === 0 && !editAsset ? (
                // Un select vacío no dice qué falta ni cómo resolverlo (TIUX-50).
                <p className="rounded-lg border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] px-3 py-2 text-sm text-[var(--color-warning-ink)]" role="status">
                  No hay tipos de activo activos, y sin tipo no se puede registrar un equipo.{" "}
                  {canManageTypes
                    ? <Link href="/admin/tipos-activo" className="font-semibold underline">Crear un tipo de activo</Link>
                    : "Pide a quien administra el catálogo que cree uno."}
                </p>
              ) : (
                <Select
                  value={typeId}
                  onValueChange={setTypeId}
                >
                  <SelectTrigger aria-label="Tipo de activo">
                    <SelectValue placeholder="Selecciona el tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeTypes.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <input type="hidden" name="assetTypeId" value={typeId} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Marca">
              <Input name="brand" defaultValue={kept("brand") ?? editAsset?.brand ?? ""} maxLength={80} />
            </Field>
            <Field label="Modelo">
              <Input name="model" defaultValue={kept("model") ?? editAsset?.model ?? ""} maxLength={80} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Número de serie" helper="Único por equipo. Déjalo vacío si no aplica.">
              <Input name="serialNumber" defaultValue={kept("serialNumber") ?? editAsset?.serialNumber ?? ""} maxLength={80} />
            </Field>
            <Field label={editAsset ? "Estado actual" : "Estado inicial"} error={state.fieldErrors?.status?.[0]}>
              <p className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text)]">
                {editAsset ? (IT_ASSET_STATUS_META[editAsset.status]?.label ?? editAsset.status) : "Disponible"}
              </p>
              {!editAsset && <input type="hidden" name="status" value="disponible" />}
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                {editAsset ? "Los cambios de estado se registran desde la ficha del activo." : "La custodia y las bajas cambian el estado mediante sus flujos registrados."}
              </p>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Faena" helper="Faena u oficina donde se ubica (opcional).">
              <OptionSelect name="worksiteId" defaultValue={editAsset?.worksiteId ?? ""} emptyLabel="Sin faena" placeholder="Sin faena asignada" aria-label="Faena" options={worksites.map((worksite) => ({ value: worksite.id, label: worksite.name }))} />
            </Field>
            <Field label="Ubicación" helper="Oficina, bodega o detalle libre.">
              <Input name="location" defaultValue={kept("location") ?? editAsset?.location ?? ""} maxLength={120} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Fecha de compra">
              <DatePicker name="purchaseDate" defaultValue={editAsset?.purchaseDate ?? ""} placeholder="Sin fecha" />
            </Field>
            <Field label="Proveedor">
              <OptionSelect name="supplierId" defaultValue={editAsset?.supplierId ?? ""} emptyLabel="Sin proveedor" placeholder="Sin proveedor" aria-label="Proveedor" options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))} />
            </Field>
            <Field label="Costo (CLP)">
              <Input name="cost" type="number" min={0} step={1} defaultValue={kept("cost") ?? (editAsset?.cost != null ? String(editAsset.cost) : "")} placeholder="0" />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Documento de compra">
              <OptionSelect
                name="purchaseDocType"
                defaultValue={editAsset?.purchaseDocType ?? ""}
                emptyLabel="Sin documento"
                placeholder="Sin documento"
                aria-label="Tipo de documento"
                options={[{ value: "factura", label: "Factura" }, { value: "oc", label: "Orden de compra" }, { value: "otro", label: "Otro" }]}
              />
            </Field>
            <Field label="Nº documento">
              <Input name="purchaseDocRef" defaultValue={kept("purchaseDocRef") ?? editAsset?.purchaseDocRef ?? ""} maxLength={80} />
            </Field>
            <Field label="Fin de garantía">
              <DatePicker name="warrantyEndDate" defaultValue={editAsset?.warrantyEndDate ?? ""} placeholder="Sin garantía" />
            </Field>
          </div>

          {showSpecs && (
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
              <p className="mb-3 text-eyebrow">Especificaciones técnicas</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Procesador">
                  <Input name="processor" defaultValue={kept("processor") ?? editAsset?.processor ?? ""} maxLength={80} placeholder="Intel Core i5-1235U" />
                </Field>
                <Field label="RAM">
                  <Input name="ram" defaultValue={kept("ram") ?? editAsset?.ram ?? ""} maxLength={40} placeholder="16 GB" />
                </Field>
                <Field label="Almacenamiento">
                  <Input name="storage" defaultValue={kept("storage") ?? editAsset?.storage ?? ""} maxLength={80} placeholder="512 GB SSD" />
                </Field>
                <Field label="Sistema operativo">
                  <Input name="os" defaultValue={kept("os") ?? editAsset?.os ?? ""} maxLength={80} placeholder="Windows 11 Pro" />
                </Field>
              </div>
            </div>
          )}

          <Field label="Observaciones">
            <Textarea name="observations" defaultValue={kept("observations") ?? editAsset?.observations ?? ""} maxLength={500} rows={3} />
          </Field>
        </FieldGroup>
      </SheetBody>

      <SheetFooter>
        <Button type="button" variant="secondary" onClick={onDone}>Cancelar</Button>
        <SubmitButton label={editAsset ? "Guardar cambios" : "Crear activo"} loadingLabel="Guardando..." />
      </SheetFooter>
    </form>
  )
}

/**
 * CTA de alta del encabezado. El botón se construye acá, en el cliente, y no lo
 * recibe la página: ver la nota de `SheetTrigger` en `@/components/ui/sheet`.
 */
export function NewAssetCta({
  assetTypes,
  suppliers,
  worksites,
  canManageTypes,
}: Omit<AssetFormSheetProps, "trigger" | "editAsset">) {
  return (
    <AssetFormSheet
      trigger={<Button><Plus size={14} className="mr-1.5" /> Nuevo activo</Button>}
      assetTypes={assetTypes}
      suppliers={suppliers}
      worksites={worksites}
      canManageTypes={canManageTypes}
      highlightSaved
    />
  )
}

/** CTA de edición del encabezado del detalle. Misma razón que `NewAssetCta`. */
export function EditAssetCta({
  assetTypes,
  suppliers,
  worksites,
  editAsset,
}: Omit<AssetFormSheetProps, "trigger"> & { editAsset: ItAssetFormData & { id: string } }) {
  return (
    <AssetFormSheet
      trigger={<Button variant="secondary"><PencilSimple size={14} className="mr-1.5" /> Editar</Button>}
      assetTypes={assetTypes}
      suppliers={suppliers}
      worksites={worksites}
      editAsset={editAsset}
    />
  )
}
