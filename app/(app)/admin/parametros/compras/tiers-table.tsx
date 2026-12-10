"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Plus, Power, Tag, Trash } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Card } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { RowActions } from "@/components/ui/row-actions"
import { SubmitButton } from "@/components/ui/submit-button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { formatCLP } from "@/lib/utils"
import type { ApprovalTier } from "@/lib/settings/approvals"
import {
  removeApprovalTierAction,
  saveApprovalTierAction,
  toggleApprovalTierAction,
} from "./actions"

const REQUEST_TYPE_OPTIONS = [
  { value: "repuestos", label: "Repuestos" },
  { value: "servicios", label: "Servicios" },
  { value: "*", label: "Todos los tipos (*)" },
]

export interface ApprovalPermissionOption {
  value: string
  label: string
  description: string
}

interface TiersTableProps {
  tiers: ApprovalTier[]
  /**
   * Permisos que la matriz puede exigir. Llegan por prop desde el server
   * component: `lib/settings/approvals.ts` importa la base y no puede entrar al
   * bundle del cliente.
   */
  permissions: readonly ApprovalPermissionOption[]
}

function requestTypeLabel(requestType: string): string {
  return REQUEST_TYPE_OPTIONS.find((option) => option.value === requestType)?.label ?? requestType
}

function permissionLabel(permissions: readonly ApprovalPermissionOption[], value: string): string {
  return permissions.find((option) => option.value === value)?.label ?? value
}

function rangeLabel(tier: ApprovalTier): string {
  const from = formatCLP(tier.minAmountClp)
  return tier.maxAmountClp === null ? `${from} en adelante` : `${from} – ${formatCLP(tier.maxAmountClp)}`
}

function tierIdentity(tier: ApprovalTier): string {
  return `${requestTypeLabel(tier.requestType)} · ${rangeLabel(tier)}`
}

/**
 * CRUD de la matriz de aprobación por monto.
 *
 * Tabla vacía = conducta actual (sólo el permiso del flujo), así que el estado
 * vacío lo dice y ofrece el alta. Los tramos se apagan sin borrarse: la
 * auditoría los conserva y se pueden reactivar.
 */
export function TiersTable({ tiers, permissions }: TiersTableProps) {
  const router = useRouter()
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<ApprovalTier | null>(null)
  const [confirmDelete, setConfirmDelete] = React.useState<ApprovalTier | null>(null)
  const [state, formAction] = useFormAction(saveApprovalTierAction, { initialState: INITIAL_STATE })
  const [seenState, setSeenState] = React.useState(state)
  const rejection = state !== seenState && !state.ok ? state.message : undefined

  React.useEffect(() => {
    if (state.ok && state.message) {
      toast.success(state.message)
      setDialogOpen(false)
      setEditing(null)
      router.refresh()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh estable; sólo importa el estado de la acción
  }, [state])

  const rowOperation = useOperation({
    feedback: "toast",
    onSuccess: () => router.refresh(),
  })

  function openCreate() {
    setSeenState(state)
    setEditing(null)
    setDialogOpen(true)
  }

  function openEdit(tier: ApprovalTier) {
    setSeenState(state)
    setEditing(tier)
    setDialogOpen(true)
  }

  function closeDialog() {
    setDialogOpen(false)
    setEditing(null)
  }

  function toggle(tier: ApprovalTier) {
    const formData = new FormData()
    formData.set("id", tier.id)
    formData.set("active", tier.active ? "false" : "true")
    rowOperation.run(() => toggleApprovalTierAction(INITIAL_STATE, formData))
  }

  function remove(tier: ApprovalTier) {
    const formData = new FormData()
    formData.set("id", tier.id)
    rowOperation.run(() => removeApprovalTierAction(INITIAL_STATE, formData), () => setConfirmDelete(null))
  }

  return (
    <Card className="p-5">
      <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Matriz de aprobación por monto</h2>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Sobre estos montos, aprobar exige además el permiso indicado. Sin tramos rige sólo el permiso de siempre.
            Los tramos activos de un mismo tipo (o del comodín «Todos») no pueden solaparse.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
        >
          <Plus size={14} />
          Agregar tramo
        </button>
      </div>

      {tiers.length === 0 ? (
        <div className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--color-border)] bg-[var(--color-surface-2)] p-6 text-center">
          <Tag size={22} className="mx-auto mb-2 text-[var(--color-text-subtle)]" aria-hidden />
          <p className="text-sm text-[var(--color-text)]">Todavía no hay tramos: se mantiene la conducta actual.</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-[var(--color-text-muted)]">
            Cualquier persona con el permiso de aprobación de su flujo aprueba todo monto de su faena. Agrega un tramo
            si sobre cierto monto debe aprobar alguien más.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-3 inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
          >
            <Plus size={14} />
            Agregar el primer tramo
          </button>
        </div>
      ) : (
        <TableRoot framed={false} className="mt-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Tipo</TableHead>
                <TableHead scope="col">Desde</TableHead>
                <TableHead scope="col">Hasta</TableHead>
                <TableHead scope="col">Permiso requerido</TableHead>
                <TableHead scope="col">Estado</TableHead>
                <TableHead scope="col"><span className="sr-only">Acciones</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tiers.map((tier) => (
                <TableRow key={tier.id} className={tier.active ? undefined : "opacity-60"}>
                  <TableCell className="text-xs">{requestTypeLabel(tier.requestType)}</TableCell>
                  <TableCell className="font-mono text-xs tabular-nums">{formatCLP(tier.minAmountClp)}</TableCell>
                  <TableCell className="font-mono text-xs tabular-nums">
                    {tier.maxAmountClp === null ? "Sin tope" : formatCLP(tier.maxAmountClp)}
                  </TableCell>
                  <TableCell className="text-xs">{permissionLabel(permissions, tier.requiredPermission)}</TableCell>
                  <TableCell>
                    <MetaBadge meta={{ label: tier.active ? "Activo" : "Inactivo", variant: tier.active ? "success" : "default" }} />
                  </TableCell>
                  <TableCell>
                    <RowActions
                      label={tierIdentity(tier)}
                      actions={[
                        { label: "Editar", icon: <Tag size={15} />, onSelect: () => openEdit(tier) },
                        {
                          label: tier.active ? "Desactivar" : "Activar",
                          icon: <Power size={15} />,
                          onSelect: () => toggle(tier),
                        },
                        {
                          label: "Eliminar",
                          tone: "danger",
                          icon: <Trash size={15} />,
                          onSelect: () => setConfirmDelete(tier),
                        },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableRoot>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog() }}>
        <DialogContent>
          {/* La `key` remonta el formulario al cambiar de tramo: los campos no
              controlados no conservan los valores del tramo anterior. */}
          <form key={editing?.id ?? "new"} action={formAction} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{editing ? "Editar tramo" : "Nuevo tramo"}</DialogTitle>
              <DialogDescription>
                El tramo se aplica al monto de lo que se aprueba. «Todos los tipos» es el comodín: cubre también los
                tipos que no tengan un tramo propio.
              </DialogDescription>
            </DialogHeader>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            {rejection && <p role="alert" className="text-sm text-[var(--color-danger)]">{rejection}</p>}
            <FieldGroup className="gap-4">
              <Field label="Tipo de solicitud" htmlFor={`tier-type-${editing?.id ?? "new"}`} required>
                <OptionSelect
                  id={`tier-type-${editing?.id ?? "new"}`}
                  name="requestType"
                  defaultValue={editing?.requestType ?? "repuestos"}
                  options={REQUEST_TYPE_OPTIONS}
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="Desde (CLP)"
                  htmlFor={`tier-min-${editing?.id ?? "new"}`}
                  helper="Monto mínimo del tramo, inclusive."
                  error={state.fieldErrors?.minAmountClp?.[0]}
                  required
                >
                  <Input
                    id={`tier-min-${editing?.id ?? "new"}`}
                    name="minAmountClp"
                    type="number"
                    min={0}
                    step={1}
                    defaultValue={editing ? String(editing.minAmountClp) : "0"}
                    error={!!state.fieldErrors?.minAmountClp}
                  />
                </Field>
                <Field
                  label="Hasta (CLP)"
                  htmlFor={`tier-max-${editing?.id ?? "new"}`}
                  helper="Vacío = sin tope."
                  error={state.fieldErrors?.maxAmountClp?.[0]}
                >
                  <Input
                    id={`tier-max-${editing?.id ?? "new"}`}
                    name="maxAmountClp"
                    type="number"
                    min={0}
                    step={1}
                    defaultValue={editing?.maxAmountClp === null || editing?.maxAmountClp === undefined ? "" : String(editing.maxAmountClp)}
                    error={!!state.fieldErrors?.maxAmountClp}
                  />
                </Field>
              </div>
              <Field
                label="Permiso requerido"
                htmlFor={`tier-perm-${editing?.id ?? "new"}`}
                helper={permissions.find((option) => option.value === (editing?.requiredPermission ?? "approvals:approve"))?.description}
                required
              >
                <OptionSelect
                  id={`tier-perm-${editing?.id ?? "new"}`}
                  name="requiredPermission"
                  defaultValue={editing?.requiredPermission ?? "approvals:approve"}
                  options={permissions.map((option) => ({ value: option.value, label: option.label }))}
                />
              </Field>
              <input type="hidden" name="active__present" value="1" />
              <Checkbox
                id={`tier-active-${editing?.id ?? "new"}`}
                name="active"
                defaultChecked={editing?.active ?? true}
                label="Tramo activo (sólo los activos se aplican)"
              />
            </FieldGroup>
            <DialogFooter>
              <button
                type="button"
                onClick={closeDialog}
                className="rounded-[var(--radius)] border border-[var(--color-border)] px-3 py-1.5 text-sm"
              >
                Cancelar
              </button>
              <SubmitButton label={editing ? "Guardar tramo" : "Crear tramo"} loadingLabel="Guardando..." />
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!confirmDelete}
        onOpenChange={(open) => { if (!open) setConfirmDelete(null) }}
        title="Eliminar tramo"
        description={confirmDelete
          ? `Se eliminará el tramo ${tierIdentity(confirmDelete)}. Si sólo quieres dejar de aplicarlo, desactívalo: desactivar conserva la fila y su auditoría.`
          : ""}
        confirmLabel="Eliminar tramo"
        variant="destructive"
        loading={rowOperation.pending}
        error={rowOperation.messageTone === "error" ? rowOperation.message : undefined}
        onConfirm={() => { if (confirmDelete) remove(confirmDelete) }}
      />
    </Card>
  )
}
