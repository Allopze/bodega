"use client"

import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cleanRut } from "@/lib/rut"
import { createSupplier, updateSupplier } from "./actions"

interface SupplierForEdit {
  id:           string
  name:         string
  rut:          string | null
  businessActivity: string | null
  contactName:  string | null
  email:        string | null
  phone:        string | null
  address:      string | null
  commune:      string | null
  city:         string | null
  paymentTerms: string | null
  notes:        string | null
  isActive:     boolean
}

interface SupplierFormProps {
  open:          boolean
  onClose:       () => void
  editSupplier?: SupplierForEdit | null
}

export function SupplierForm({ open, onClose, editSupplier }: SupplierFormProps) {
  const isEdit = !!editSupplier

  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isEdit}
      entityId={editSupplier?.id}
      title={isEdit ? "Editar proveedor" : "Nuevo proveedor"}
      description={isEdit ? editSupplier.name : "Registra un nuevo proveedor"}
      create={createSupplier}
      update={updateSupplier}
      highlightSaved
      // Doce campos: la hoja más ancha los reparte de a dos y cabe sin recorrer tanto.
      contentClassName="sm:max-w-2xl"
      submitLabel={isEdit ? "Guardar cambios" : "Crear proveedor"}
      successMessage={isEdit ? "Proveedor actualizado" : "Proveedor creado"}
    >
      {(state) => (
        <FieldGroup className="gap-4">
          <Field label="Razón social" htmlFor="sup-name" required error={state.fieldErrors?.name?.[0]}>
            <Input id="sup-name" name="name" autoComplete="off" defaultValue={editSupplier?.name ?? ""} placeholder="Ferretería Industrial Cáceres Ltda." aria-required="true" error={!!state.fieldErrors?.name} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="RUT" htmlFor="sup-rut" helper="Con o sin puntos: se guarda como 12345678-9." error={state.fieldErrors?.rut?.[0]}>
              <Input id="sup-rut" name="rut" autoComplete="off" defaultValue={editSupplier?.rut ? cleanRut(editSupplier.rut) : ""} placeholder="12345678-9" error={!!state.fieldErrors?.rut} className="font-mono" />
            </Field>
            <Field label="Giro" htmlFor="sup-business-activity" error={state.fieldErrors?.businessActivity?.[0]}>
              <Input id="sup-business-activity" name="businessActivity" defaultValue={editSupplier?.businessActivity ?? ""} placeholder="Venta de equipos de protección personal" error={!!state.fieldErrors?.businessActivity} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Contacto" htmlFor="sup-contact" error={state.fieldErrors?.contactName?.[0]}>
              <Input id="sup-contact" name="contactName" defaultValue={editSupplier?.contactName ?? ""} placeholder="Nombre contacto" />
            </Field>
            <Field label="Teléfono" htmlFor="sup-phone" error={state.fieldErrors?.phone?.[0]}>
              <Input id="sup-phone" name="phone" autoComplete="off" defaultValue={editSupplier?.phone ?? ""} placeholder="+56 9 1234 5678" />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Correo" htmlFor="sup-email" error={state.fieldErrors?.email?.[0]}>
              <Input id="sup-email" name="email" type="email" autoComplete="off" defaultValue={editSupplier?.email ?? ""} placeholder="contacto@proveedor.cl" error={!!state.fieldErrors?.email} />
            </Field>
            <Field label="Condiciones de pago" htmlFor="sup-payment" helper='Ej: "30 días", "contado", "60 días factura"' error={state.fieldErrors?.paymentTerms?.[0]}>
              <Input id="sup-payment" name="paymentTerms" defaultValue={editSupplier?.paymentTerms ?? ""} placeholder="30 días" />
            </Field>
          </div>

          <Field label="Dirección" htmlFor="sup-address" error={state.fieldErrors?.address?.[0]}>
            <Input id="sup-address" name="address" autoComplete="off" defaultValue={editSupplier?.address ?? ""} placeholder="Av. Industrial 1234, Santiago" />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Comuna" htmlFor="sup-commune" error={state.fieldErrors?.commune?.[0]}>
              <Input id="sup-commune" name="commune" autoComplete="off" defaultValue={editSupplier?.commune ?? ""} placeholder="San Joaquín" error={!!state.fieldErrors?.commune} />
            </Field>
            <Field label="Ciudad" htmlFor="sup-city" error={state.fieldErrors?.city?.[0]}>
              <Input id="sup-city" name="city" autoComplete="off" defaultValue={editSupplier?.city ?? ""} placeholder="Santiago" error={!!state.fieldErrors?.city} />
            </Field>
          </div>

          <Field label="Notas" htmlFor="sup-notes" error={state.fieldErrors?.notes?.[0]}>
            <Textarea id="sup-notes" name="notes" defaultValue={editSupplier?.notes ?? ""} placeholder="Observaciones adicionales..." rows={3} />
          </Field>

          <Checkbox id="sup-isActive" name="isActive" value="on" defaultChecked={editSupplier?.isActive ?? true} label="Proveedor activo" />
        </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}
