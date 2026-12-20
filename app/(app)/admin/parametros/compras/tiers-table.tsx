"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { PencilSimple, Plus, Power, Trash } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DataTable } from "@/components/ui/data-table"
import type { ColumnDef } from "@/components/ui/data-table.types"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { EmptyState } from "@/components/ui/empty-state"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { SubmitButton } from "@/components/ui/submit-button"
import { TableCell, TableRow } from "@/components/ui/table"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { formatCLP } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import type { ApprovalTier } from "@/lib/settings/approvals"
import { formatInt } from "../number-field"
import {
  removeApprovalTierAction,
  saveApprovalTierAction,
  toggleApprovalTierAction,
} from "./actions"

const REQUEST_TYPE_OPTIONS = [
  { value: "repuestos", label: "Repuestos" },
  { value: "servicios", label: "Servicios" },
  { value: "*", label: "Todos los tipos" },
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
  const found = permissions.find((option) => option.value === value)
  return found ? found.label : value
}

function rangeLabel(tier: ApprovalTier): string {
  const from = formatCLP(tier.minAmountClp)
  return tier.maxAmountClp === null ? `${from} en adelante` : `${from} – ${formatCLP(tier.maxAmountClp)}`
}

function tierIdentity(tier: ApprovalTier): string {
  return `${requestTypeLabel(tier.requestType)} · ${rangeLabel(tier)}`
}

const COLUMNS: ColumnDef<ApprovalTier>[] = [
  { key: "requestType", label: "Tipo" },
  { key: "minAmountClp", label: "Desde" },
  { key: "maxAmountClp", label: "Hasta" },
  { key: "requiredPermission", label: "Permiso requerido" },
  { key: "active", label: "Estado" },
  { key: "actions", label: "", width: "w-12", toggleable: false },
]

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
  const [state, formAction] = useFormAction(saveApprovalTierAction, {
    initialState: INITIAL_STATE,
    keep: ["minAmountClp", "maxAmountClp"],
  })
  const kept = keptValues(state)
  const [seenState, setSeenState] = React.useState(state)
  // Lo que dejó un envío anterior no se muestra al abrir el diálogo otra vez.
  const fresh = state !== seenState
  const rejection = fresh && !state.ok && !state.fieldErrors ? state.message : undefined
  const fieldError = (name: string) => (fresh ? state.fieldErrors?.[name]?.[0] : undefined)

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

  function rowActions(tier: ApprovalTier) {
    return (
      <RowActions
        label={`tramo ${tierIdentity(tier)}`}
        actions={[
          { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => openEdit(tier) },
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
    )
  }

  const newTierButton = (
    <Button type="button" variant="secondary" size="sm" onClick={openCreate}>
      <Plus size={14} aria-hidden="true" />
      Nuevo tramo
    </Button>
  )

  const idSuffix = editing?.id ?? "new"
  const selectedPermission = editing?.requiredPermission ?? "approvals:approve"

  return (
    <Card className="p-5">
      <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Matriz de aprobación por monto</h2>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Sobre estos montos, aprobar exige además el permiso indicado. Sin tramos rige sólo el permiso de siempre.
            Los tramos activos de un mismo tipo (o del comodín «Todos los tipos») no pueden solaparse.
          </p>
        </div>
        {tiers.length > 0 && newTierButton}
      </div>

      {tiers.length === 0 ? (
        <EmptyState
          compact
          title="Todavía no hay tramos"
          description="Se mantiene la conducta actual: quien tiene el permiso de aprobación de su flujo aprueba todo monto de su faena. Agrega un tramo si sobre cierto monto debe aprobar alguien más."
          action={newTierButton}
        />
      ) : (
        <DataTable
          caption="Matriz de aprobación por monto"
          columns={COLUMNS}
          rows={tiers}
          searchKeys={["requestType", "requiredPermission"]}
          // El buscador del TopBar no tiene nada que filtrar aquí: son pocos tramos y el listado completo cabe.
          disableInternalSearch
          hideDensityToggle
          framed={false}
          pageSize={20}
          className="mt-4"
          renderRow={(tier) => (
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
              <TableCell>{rowActions(tier)}</TableCell>
            </TableRow>
          )}
          renderMobileCard={(tier) => (
            <ResponsiveDataListCard
              key={tier.id}
              title={requestTypeLabel(tier.requestType)}
              description={rangeLabel(tier)}
              status={<MetaBadge meta={{ label: tier.active ? "Activo" : "Inactivo", variant: tier.active ? "success" : "default" }} />}
              actions={rowActions(tier)}
              className={tier.active ? undefined : "opacity-60"}
            >
              <ResponsiveDataListField label="Permiso requerido" className="col-span-2">
                {permissionLabel(permissions, tier.requiredPermission)}
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )}
        />
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog() }}>
        <DialogContent>
          {/* La `key` remonta el formulario al cambiar de tramo: los campos no
              controlados no conservan los valores del tramo anterior. */}
          <form key={idSuffix} action={formAction} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>{editing ? "Editar tramo" : "Nuevo tramo"}</DialogTitle>
              <DialogDescription>
                {editing
                  ? tierIdentity(editing)
                  : "El tramo se aplica al monto de lo que se aprueba. «Todos los tipos» es el comodín: cubre también los tipos que no tengan un tramo propio."}
              </DialogDescription>
            </DialogHeader>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            {rejection && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{rejection}</p>}
            <FieldGroup className="gap-4">
              <Field label="Tipo de solicitud" htmlFor={`tier-type-${idSuffix}`} required error={fieldError("requestType")}>
                <OptionSelect
                  id={`tier-type-${idSuffix}`}
                  name="requestType"
                  defaultValue={editing?.requestType ?? "repuestos"}
                  options={REQUEST_TYPE_OPTIONS}
                  error={!!fieldError("requestType")}
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="Desde (CLP)"
                  htmlFor={`tier-min-${idSuffix}`}
                  helper="Monto mínimo del tramo, inclusive."
                  error={fieldError("minAmountClp")}
                  required
                >
                  <Input
                    id={`tier-min-${idSuffix}`}
                    name="minAmountClp"
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    defaultValue={kept("minAmountClp") ?? (editing ? formatInt(editing.minAmountClp) : "0")}
                    error={!!fieldError("minAmountClp")}
                  />
                </Field>
                <Field
                  label="Hasta (CLP)"
                  htmlFor={`tier-max-${idSuffix}`}
                  helper="Vacío = sin tope."
                  error={fieldError("maxAmountClp")}
                >
                  <Input
                    id={`tier-max-${idSuffix}`}
                    name="maxAmountClp"
                    inputMode="numeric"
                    autoComplete="off"
                    defaultValue={kept("maxAmountClp") ?? (editing?.maxAmountClp === null || editing?.maxAmountClp === undefined ? "" : formatInt(editing.maxAmountClp))}
                    error={!!fieldError("maxAmountClp")}
                  />
                </Field>
              </div>
              <Field
                label="Permiso requerido"
                htmlFor={`tier-perm-${idSuffix}`}
                helper={permissions.find((option) => option.value === selectedPermission)?.description}
                required
                error={fieldError("requiredPermission")}
              >
                <OptionSelect
                  id={`tier-perm-${idSuffix}`}
                  name="requiredPermission"
                  defaultValue={selectedPermission}
                  options={permissions.map((option) => ({ value: option.value, label: option.label }))}
                  error={!!fieldError("requiredPermission")}
                />
              </Field>
              <input type="hidden" name="active__present" value="1" />
              <Checkbox
                id={`tier-active-${idSuffix}`}
                name="active"
                defaultChecked={editing?.active ?? true}
                label="Tramo activo (sólo los activos se aplican)"
              />
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={closeDialog}>Cancelar</Button>
              <SubmitButton label={editing ? "Guardar cambios" : "Crear tramo"} loadingLabel="Guardando…" />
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
