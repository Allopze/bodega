"use client"

import * as React from "react"
import { toast } from "@/lib/toast"
import { useFormAction } from "@/lib/hooks/use-form-action"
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
import { Plus } from "@phosphor-icons/react"
import { createLicenseAction, updateLicenseAction } from "./actions"
import { IT_LICENSE_PERIODICITIES } from "@/lib/validation/ti"
import { IT_LICENSE_PERIODICITY_META } from "@/lib/services/ti/constants"

interface LicenseSheetProps {
  trigger: React.ReactNode
  suppliers: { id: string; name: string }[]
  users: { id: string; name: string }[]
  editLicense?: {
    id: string
    name: string
    supplierId: string | null
    type: string | null
    purchasedQuantity: number
    cost: number | null
    periodicity: string
    startDate: string | null
    renewalDate: string | null
    responsibleUserId?: string | null
    notes: string | null
    isActive: boolean
  }
}

/**
 * CTA del encabezado. El botón se construye acá, en el cliente, y no lo recibe
 * la página: ver la nota de `SheetTrigger` en `@/components/ui/sheet`.
 */
export function LicenseCta({ suppliers, users }: Omit<LicenseSheetProps, "trigger" | "editLicense">) {
  return (
    <LicenseSheet
      trigger={<Button><Plus size={14} className="mr-1.5" /> Nueva licencia</Button>}
      suppliers={suppliers}
      users={users}
    />
  )
}

export function LicenseSheet({ trigger, ...formProps }: LicenseSheetProps) {
  const [open, setOpen] = React.useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent className="sm:max-w-xl">
        {/* El formulario —y con él el estado de la acción y lo que se conserva con `keep`— vive dentro del
            contenido, que Radix desmonta al cerrar: cada apertura parte de cero o del registro, no de lo que se
            rechazó la vez anterior (revisión 2026-12-06). */}
        <LicenseForm {...formProps} onDone={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  )
}

function LicenseForm({ suppliers, users, editLicense, onDone }: Omit<LicenseSheetProps, "trigger"> & { onDone: () => void }) {
  const [periodicity, setPeriodicity] = React.useState(editLicense?.periodicity ?? "anual")
  const isEditing = Boolean(editLicense)
  const action = isEditing ? updateLicenseAction : createLicenseAction

  const [state, formAction] = useFormAction<ActionState>(async (prev, formData) => {
    const result = await action(prev, formData)
    if (result.ok) {
      toast.success(result.message ?? (isEditing ? "Licencia actualizada" : "Licencia registrada"))
      onDone()
    } else if (result.message && !result.fieldErrors) toast.error(result.message)
    return result
  }, { initialState: INITIAL_STATE, keep: ["name", "type", "notes"] })
  const kept = keptValues(state)

  return (
    <form action={formAction} className="flex flex-col flex-1 min-h-0">
      {editLicense && <input type="hidden" name="id" value={editLicense.id} />}
      {editLicense && <input type="hidden" name="isActive" value={editLicense.isActive ? "true" : "false"} />}
      <SheetHeader>
        <div>
          <SheetTitle>{isEditing ? `Editar ${editLicense?.name ?? "licencia"}` : "Nueva licencia"}</SheetTitle>
          <SheetDescription>{isEditing ? "Actualiza los datos de la suscripción y conserva su historial de asignaciones." : "Software, SaaS o servicio contratado con su cantidad y renovación."}</SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>

      <SheetBody className="space-y-4">
        {state.message && !state.ok && !state.fieldErrors && (
          <p className="text-sm text-[var(--color-danger-ink)]" role="alert">{state.message}</p>
        )}
        <FieldGroup>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre" required error={state.fieldErrors?.name?.[0]}>
              <Input name="name" maxLength={120} placeholder="Microsoft 365 Business" defaultValue={kept("name") ?? editLicense?.name ?? ""} />
            </Field>
            <Field label="Proveedor">
              <OptionSelect name="supplierId" defaultValue={editLicense?.supplierId ?? ""} emptyLabel="Sin proveedor" placeholder="Sin proveedor" aria-label="Proveedor" options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Tipo" helper="SaaS, antivirus, hosting…">
              <Input name="type" maxLength={80} defaultValue={kept("type") ?? editLicense?.type ?? ""} />
            </Field>
            <Field label="Cantidad comprada" required error={state.fieldErrors?.purchasedQuantity?.[0]}>
              <Input name="purchasedQuantity" type="number" min={0} step={1} defaultValue={String(editLicense?.purchasedQuantity ?? 0)} />
            </Field>
            <Field label="Costo (CLP)">
              <Input name="cost" type="number" min={0} step={1} defaultValue={editLicense?.cost != null ? String(editLicense.cost) : ""} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Periodicidad" required>
              <Select name="periodicity" value={periodicity} onValueChange={setPeriodicity}>
                <SelectTrigger aria-label="Periodicidad">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {IT_LICENSE_PERIODICITIES.map((p) => (
                    <SelectItem key={p} value={p}>{IT_LICENSE_PERIODICITY_META[p] ?? p}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Fecha de inicio">
              <DatePicker name="startDate" defaultValue={editLicense?.startDate ?? ""} placeholder="Sin fecha" />
            </Field>
            <Field label="Fecha de renovación" helper="Genera alerta 14 días antes.">
              <DatePicker name="renewalDate" defaultValue={editLicense?.renewalDate ?? ""} placeholder="Sin fecha" />
            </Field>
          </div>

          <Field label="Responsable">
            <OptionSelect name="responsibleUserId" defaultValue={editLicense?.responsibleUserId ?? ""} emptyLabel="Sin responsable" placeholder="Sin responsable" aria-label="Responsable" options={users.map((user) => ({ value: user.id, label: user.name }))} />
          </Field>

          <Field label="Notas">
            <Textarea name="notes" maxLength={500} defaultValue={kept("notes") ?? editLicense?.notes ?? ""} rows={3} />
          </Field>
        </FieldGroup>
      </SheetBody>

      <SheetFooter>
        <Button type="button" variant="secondary" onClick={onDone}>Cancelar</Button>
        <SubmitButton label={isEditing ? "Guardar cambios" : "Registrar licencia"} loadingLabel="Guardando..." />
      </SheetFooter>
    </form>
  )
}
