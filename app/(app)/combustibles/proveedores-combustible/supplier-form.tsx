"use client"

import { useState } from "react"
import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cleanRut } from "@/lib/rut"
import { createFuelSupplierAction, updateFuelSupplierAction } from "../actions"

export type FuelSupplierRow = {
  id: string
  supplierId: string | null
  name: string
  rut: string | null
  contactName: string | null
  contactPhone: string | null
  contactEmail: string | null
  notes: string | null
  isActive: boolean
}

export interface GeneralSupplierOption {
  id: string
  name: string
  rut: string | null
  isActive: boolean
}

/** Sin vincular: el servidor asocia el proveedor por RUT al general que ya lo tenga, o crea uno. */
const UNLINKED = "__new__"

export function FuelSupplierForm({
  open,
  onClose,
  editSupplier,
  generalSuppliers,
}: {
  open: boolean
  onClose: () => void
  editSupplier?: FuelSupplierRow | null
  generalSuppliers: GeneralSupplierOption[]
}) {
  const isEdit = !!editSupplier
  const [selectedSupplierId, setSelectedSupplierId] = useState(editSupplier?.supplierId ?? "")
  const linked = generalSuppliers.find((supplier) => supplier.id === selectedSupplierId)

  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isEdit}
      entityId={editSupplier?.id}
      title={isEdit ? "Editar proveedor" : "Nuevo proveedor"}
      description={isEdit ? editSupplier.name : "Proveedor de combustible. Su razón social, RUT y contacto son los mismos que en Proveedores."}
      create={createFuelSupplierAction}
      update={updateFuelSupplierAction}
      highlightSaved
      submitLabel={isEdit ? "Guardar cambios" : "Crear proveedor"}
      successMessage={isEdit ? "Proveedor actualizado" : "Proveedor creado"}
      hiddenFields={<input type="hidden" name="supplierId" value={selectedSupplierId} />}
    >
      {(state) => (
        <FieldGroup className="gap-4">
          <Field label="Razón social" htmlFor="fuel-supplier-name" required error={state.fieldErrors?.name?.[0]}>
            <Input id="fuel-supplier-name" name="name" defaultValue={editSupplier?.name ?? ""} placeholder="Nombre del proveedor" aria-required="true" error={!!state.fieldErrors?.name} />
          </Field>
          <Field label="RUT" htmlFor="fuel-supplier-rut" helper="Con o sin puntos: se guarda como 12345678-9." error={state.fieldErrors?.rut?.[0]}>
            <Input id="fuel-supplier-rut" name="rut" className="font-mono" autoComplete="off" defaultValue={editSupplier?.rut ? cleanRut(editSupplier.rut) : ""} placeholder="12345678-9" error={!!state.fieldErrors?.rut} />
          </Field>
          <Field label="Contacto" htmlFor="fuel-supplier-contact" error={state.fieldErrors?.contactName?.[0]}>
            <Input id="fuel-supplier-contact" name="contactName" defaultValue={editSupplier?.contactName ?? ""} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Teléfono" htmlFor="fuel-supplier-phone" error={state.fieldErrors?.contactPhone?.[0]}>
              <Input id="fuel-supplier-phone" name="contactPhone" autoComplete="off" defaultValue={editSupplier?.contactPhone ?? ""} placeholder="+56 9 1234 5678" />
            </Field>
            <Field label="Correo" htmlFor="fuel-supplier-email" error={state.fieldErrors?.contactEmail?.[0]}>
              <Input id="fuel-supplier-email" name="contactEmail" type="email" autoComplete="off" defaultValue={editSupplier?.contactEmail ?? ""} placeholder="contacto@proveedor.cl" error={!!state.fieldErrors?.contactEmail} />
            </Field>
          </div>
          <Field label="Notas" htmlFor="fuel-supplier-notes" error={state.fieldErrors?.notes?.[0]}>
            <Textarea id="fuel-supplier-notes" name="notes" defaultValue={editSupplier?.notes ?? ""} rows={3} />
          </Field>

          {/* Vinculado, el select muestra ese proveedor y no ofrece «sin vincular»; sin vincular, dice qué pasará al guardar. */}
          <Field
            label="Proveedor general"
            htmlFor="fuel-supplier-general"
            helper={linked ? "Comparte razón social, RUT y contacto con este proveedor de Proveedores." : "Sin vincular: al guardar se asocia por RUT al proveedor que ya lo tenga, o se crea uno nuevo."}
            error={state.fieldErrors?.supplierId?.[0]}
          >
            <Select value={selectedSupplierId || UNLINKED} onValueChange={(value) => setSelectedSupplierId(value === UNLINKED ? "" : value)}>
              <SelectTrigger id="fuel-supplier-general"><SelectValue placeholder="Sin vincular" /></SelectTrigger>
              <SelectContent>
                {!linked && <SelectItem value={UNLINKED}>Sin vincular (asociar por RUT)</SelectItem>}
                {generalSuppliers.map((supplier) => (
                  <SelectItem key={supplier.id} value={supplier.id}>
                    {supplier.name}{supplier.rut ? ` · ${cleanRut(supplier.rut)}` : ""}{!supplier.isActive ? " · Inactivo" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}
