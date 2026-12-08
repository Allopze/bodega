"use client"

import * as React from "react"
import { toast } from "@/lib/toast"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import {
  Sheet, SheetContent, SheetHeader, SheetBody, SheetFooter,
  SheetTitle, SheetDescription, SheetCloseButton,
} from "@/components/admin/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { EmptyState } from "@/components/ui/empty-state"
import { Field, FieldGroup } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { createSupplierLinkAction } from "./actions"
import { IT_SUPPLIER_CATEGORIES } from "@/lib/validation/ti"
import { IT_SUPPLIER_CATEGORY_META } from "@/lib/services/ti/constants"
import { formatCLP } from "@/lib/utils"
import { Plus } from "@phosphor-icons/react"

interface LinkRow {
  id: string
  supplierId: string
  category: string
  notes: string | null
  supplierName: string
  supplierRut: string | null
  supplierEmail: string | null
  supplierPhone: string | null
  assetCount: number
  maintenanceCount: number
  maintenanceCost: number
  licenseCount: number
}

interface SupplierLinksPanelProps {
  links: LinkRow[]
  canManage: boolean
  suppliers: { id: string; name: string }[]
}

export function SupplierLinksPanel({ links, canManage, suppliers }: SupplierLinksPanelProps) {
  const [open, setOpen] = React.useState(false)

  return (
    <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xs">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-h2">Proveedores TI</h2>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
            Reutiliza el catálogo de proveedores de CHOME; acá se identifica qué categorías TI atiende cada uno.
          </p>
        </div>
        {canManage && links.length > 0 && (
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            <Plus size={14} className="mr-1.5" /> Vincular proveedor
          </Button>
        )}
      </div>

      {links.length === 0 ? (
        // Qué significa + cómo llenarlo + CTA real (A4). Sin permiso no hay
        // acción posible: la descripción lo dice en vez de mostrar un botón muerto.
        <EmptyState
          compact
          align="start"
          title="Aún no hay proveedores identificados como TI"
          description={canManage
            ? "Vincúlalos desde el catálogo de proveedores para ver cuántos equipos, reparaciones y licencias atiende cada uno."
            : "Quien gestiona activos TI puede vincular proveedores del catálogo para ver sus equipos, reparaciones y licencias."}
          action={canManage ? (
            <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
              <Plus size={14} className="mr-1.5" /> Vincular proveedor
            </Button>
          ) : undefined}
        />
      ) : (
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {links.map((link) => (
            <li key={link.id} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[var(--color-text)]">{link.supplierName}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {IT_SUPPLIER_CATEGORY_META[link.category] ?? link.category}
                    {link.supplierRut && ` · ${link.supplierRut}`}
                  </p>
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-[var(--color-text-muted)] sm:grid-cols-4">
                <div><dt>Activos</dt><dd className="font-mono font-semibold tabular-nums text-[var(--color-text)]">{link.assetCount}</dd></div>
                <div><dt>Reparaciones</dt><dd className="font-mono font-semibold tabular-nums text-[var(--color-text)]">{link.maintenanceCount}</dd></div>
                <div><dt>Costo reparaciones</dt><dd className="font-mono font-semibold tabular-nums text-[var(--color-text)]">{formatCLP(link.maintenanceCost)}</dd></div>
                <div><dt>Licencias</dt><dd className="font-mono font-semibold tabular-nums text-[var(--color-text)]">{link.licenseCount}</dd></div>
              </dl>
              {(link.supplierEmail || link.supplierPhone) && (
                <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                  {[link.supplierEmail, link.supplierPhone].filter(Boolean).join(" · ")}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <Sheet open={open} onOpenChange={(v) => { if (!v) setOpen(false) }}>
        <SheetContent className="sm:max-w-md">
          {/* Formulario aparte, dentro del contenido que Radix desmonta al cerrar: cada apertura parte en blanco y no
              con lo que se rechazó la vez anterior (revisión 2026-12-06). */}
          <SupplierLinkForm suppliers={suppliers} onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </section>
  )
}

function SupplierLinkForm({ suppliers, onDone }: { suppliers: SupplierLinksPanelProps["suppliers"]; onDone: () => void }) {
  const [state, formAction] = useFormAction<ActionState>(async (prev, formData) => {
    const result = await createSupplierLinkAction(prev, formData)
    if (result.ok) {
      toast.success(result.message ?? "Proveedor TI registrado")
      onDone()
    } else if (result.message && !result.fieldErrors) {
      toast.error(result.message)
    }
    return result
  }, { initialState: INITIAL_STATE, keep: ["notes"] })
  const kept = keptValues(state)

  return (
    <form action={formAction} className="flex flex-col flex-1 min-h-0">
      <SheetHeader>
        <div>
          <SheetTitle>Vincular proveedor TI</SheetTitle>
          <SheetDescription>Identifica a qué categorías TI atiende este proveedor del catálogo.</SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>
      <SheetBody className="space-y-4">
        {state.message && !state.ok && !state.fieldErrors && (
          <p className="text-sm text-[var(--color-danger-ink)]" role="alert">{state.message}</p>
        )}
        <FieldGroup>
          <Field label="Proveedor" required error={state.fieldErrors?.supplierId?.[0]}>
            <Select name="supplierId">
              <SelectTrigger aria-label="Proveedor">
                <SelectValue placeholder="Selecciona del catálogo" />
              </SelectTrigger>
              <SelectContent>
                {suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Categoría TI" required error={state.fieldErrors?.category?.[0]}>
            <Select name="category">
              <SelectTrigger aria-label="Categoría TI">
                <SelectValue placeholder="Selecciona" />
              </SelectTrigger>
              <SelectContent>
                {IT_SUPPLIER_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>{IT_SUPPLIER_CATEGORY_META[c] ?? c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Notas">
            <Textarea name="notes" maxLength={300} defaultValue={kept("notes")} rows={3} />
          </Field>
        </FieldGroup>
      </SheetBody>
      <SheetFooter>
        <Button type="button" variant="secondary" onClick={onDone}>Cancelar</Button>
        <SubmitButton label="Vincular" loadingLabel="Guardando..." />
      </SheetFooter>
    </form>
  )
}
