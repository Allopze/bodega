"use client"

import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { FUEL_PRODUCT_CATEGORIES, FUEL_PRODUCT_CATEGORY_LABELS, FUEL_PRODUCT_UNITS, FUEL_PRODUCT_UNIT_LABELS } from "@/lib/combustibles/validation"
import { createFuelProductAction, updateFuelProductAction } from "./actions"

export interface FuelProductRow { id: string; code: string; name: string; category: string; unit: string; aliases: string[]; description: string | null; isSystem: boolean; isActive: boolean; vehicleCount: number }

export function FuelProductForm({ open, onClose, row }: { open: boolean; onClose: () => void; row: FuelProductRow | null }) {
  return <CatalogFormSheet open={open} onClose={onClose} isEdit={Boolean(row)} entityId={row?.id} title={row ? "Editar producto" : "Nuevo producto"} description={row ? row.name : "Define el producto, su unidad y los alias usados por integraciones."} create={createFuelProductAction} update={updateFuelProductAction} highlightSaved submitLabel={row ? "Guardar cambios" : "Crear producto"} successMessage={row ? "Producto actualizado" : "Producto creado"}>
    {(state) => <FieldGroup className="gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" htmlFor="fuel-product-name" required error={state.fieldErrors?.name?.[0]}><Input id="fuel-product-name" name="name" defaultValue={row?.name ?? ""} aria-required="true" error={!!state.fieldErrors?.name} /></Field>
        <Field label="Código" htmlFor="fuel-product-code" required helper="Identifica el producto en las integraciones. Letras, números y guiones." error={state.fieldErrors?.code?.[0]}><Input id="fuel-product-code" name="code" className="font-mono" defaultValue={row?.code ?? ""} placeholder="DIESEL" aria-required="true" error={!!state.fieldErrors?.code} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Categoría" htmlFor="fuel-product-category" required error={state.fieldErrors?.category?.[0]}><Select name="category" defaultValue={row?.category}><SelectTrigger id="fuel-product-category" aria-required="true" error={!!state.fieldErrors?.category}><SelectValue placeholder="Elige la categoría" /></SelectTrigger><SelectContent>{FUEL_PRODUCT_CATEGORIES.map((item) => <SelectItem key={item} value={item}>{FUEL_PRODUCT_CATEGORY_LABELS[item]}</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Unidad" htmlFor="fuel-product-unit" required error={state.fieldErrors?.unit?.[0]}><Select name="unit" defaultValue={row?.unit}><SelectTrigger id="fuel-product-unit" aria-required="true" error={!!state.fieldErrors?.unit}><SelectValue placeholder="Elige la unidad" /></SelectTrigger><SelectContent>{FUEL_PRODUCT_UNITS.map((item) => <SelectItem key={item} value={item}>{FUEL_PRODUCT_UNIT_LABELS[item]}</SelectItem>)}</SelectContent></Select></Field>
      </div>
      <Field label="Alias de importación" htmlFor="fuel-product-aliases" helper="Otros nombres con que llega el producto en las planillas, separados por coma."><Input id="fuel-product-aliases" name="aliases" defaultValue={row?.aliases.join(", ") ?? ""} /></Field>
      <Field label="Descripción" htmlFor="fuel-product-description" error={state.fieldErrors?.description?.[0]}><Textarea id="fuel-product-description" name="description" rows={3} defaultValue={row?.description ?? ""} /></Field>
    </FieldGroup>}
  </CatalogFormSheet>
}
