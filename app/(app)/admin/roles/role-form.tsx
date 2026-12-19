"use client"

import * as React from "react"
import { useActionState } from "react"
import { Warning } from "@phosphor-icons/react"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetFooter,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from "@/components/admin/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { toast } from "@/lib/toast"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { runFormAction } from "@/lib/hooks/use-form-action"
import { useHighlightSaved } from "@/lib/hooks/use-highlight-saved"
import { permissionModuleLabel, permissionModuleTitle } from "@/components/admin/permission-module-labels"
import { diffPermissions, permissionDiffNeedsConfirmation, summarizePermissionDiff } from "./permission-diff"
import { saveRoleAction } from "./actions"

export interface RoleRow {
  id: string
  name: string
  label: string
  description: string
  isGlobal: boolean
  isProtected: boolean
  permissionCount: number
  permissionIds: string[]
  /** UIUX-67: cuántas personas tienen el rol; el permiso se aplica a todas. */
  userCount: number
}

export interface PermissionOption {
  id: string
  name: string
  module: string
  description: string
}

export interface GroupedPermission {
  module: string
  permissions: PermissionOption[]
}

interface RoleFormProps {
  open: boolean
  onClose: () => void
  editRole?: RoleRow | null
  groupedPermissions: GroupedPermission[]
  permissions: PermissionOption[]
}

export function RoleForm({ open, onClose, editRole, groupedPermissions, permissions }: RoleFormProps) {
  const isEdit = !!editRole
  // Ambos call sites montan el form con `key={editRole?.id ?? "nuevo"}`, así que
  // cambiar de rol remonta el componente y el initializer ya trae los permisos
  // correctos — no hace falta resincronizar por efecto.
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(editRole?.permissionIds ?? []))
  // UIUX-67: el delta se calcula contra lo que el rol tenía al abrir la hoja, y
  // se confirma antes de aplicarlo a todas las personas que lo tienen.
  const initialIds = React.useMemo(() => editRole?.permissionIds ?? [], [editRole?.permissionIds])
  const diff = React.useMemo(() => diffPermissions(initialIds, selected), [initialIds, selected])
  const permissionNames = React.useMemo(
    () => Object.fromEntries(permissions.map((p) => [p.id, p.name])),
    [permissions],
  )
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const formRef = React.useRef<HTMLFormElement>(null)
  const confirmedRef = React.useRef(false)
  const userCount = editRole?.userCount ?? 0
  function togglePermission(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function toggleModule(group: GroupedPermission) {
    setSelected((prev) => {
      const next = new Set(prev)
      const allSelected = group.permissions.every((p) => next.has(p.id))
      for (const p of group.permissions) {
        if (allSelected) next.delete(p.id)
        else next.add(p.id)
      }
      return next
    })
  }
  const highlight = useHighlightSaved()
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      formData.set("permissionIds", Array.from(selected).join(","))
      const result = await runFormAction(saveRoleAction, prev, formData)
      if (result.ok) {
        toast.success(result.message ?? (isEdit ? "Rol actualizado" : "Rol creado"))
        onClose()
        highlight(result.data?.id)
      } else if (result.message && !result.fieldErrors) {
        toast.error(result.message)
      }
      return result
    },
    INITIAL_STATE,
  )
  function confirmPermissionChange() {
    confirmedRef.current = true
    setConfirmOpen(false)
    formRef.current?.requestSubmit()
  }
  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <SheetContent className="sm:max-w-2xl">
        <form
        ref={formRef}
          action={formAction}
          className="flex flex-col flex-1 min-h-0"
          onSubmit={(event) => {
            if (confirmedRef.current) { confirmedRef.current = false; return }
            if (!isEdit) return
            if (!permissionDiffNeedsConfirmation(diff, permissionNames)) return
            event.preventDefault()
            setConfirmOpen(true)
          }}
        >
          {isEdit && <input type="hidden" name="id" value={editRole!.id} />}
          <SheetHeader>
            <div>
              <SheetTitle>{isEdit ? "Editar rol" : "Nuevo rol"}</SheetTitle>
              <SheetDescription>
                Define el nombre, el alcance y los permisos incluidos en este rol.
              </SheetDescription>
            </div>
            <SheetCloseButton />
          </SheetHeader>

          <SheetBody>
            {state.message && !state.ok && !state.fieldErrors && (
              <p className="mb-4 text-sm text-[var(--color-danger)]">{state.message}</p>
            )}
            {editRole?.isProtected && (
              <div className="mb-4 flex items-start gap-2 rounded-[var(--radius)] border border-[var(--color-warning)] bg-[var(--color-warning-tint, var(--color-surface-2))] p-3 text-xs text-[var(--color-text)]">
                <Warning size={16} className="mt-0.5 shrink-0 text-[var(--color-warning-ink)]" aria-hidden />
                <span>
                  Este rol está protegido. Conserva al menos un permiso; los cambios se aplican a todos los usuarios asignados.
                </span>
              </div>
            )}
            {isEdit && !editRole?.isProtected && (
              <div className="mb-4 flex items-start gap-2 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-xs text-[var(--color-text)]">
                <Warning size={16} className="mt-0.5 shrink-0 text-[var(--color-warning-ink)]" aria-hidden />
                <span>
                  Los cambios de permisos se aplican a todos los usuarios con este rol: {summarizePermissionDiff(userCount, diff)}.
                </span>
              </div>
            )}
            <FieldGroup className="gap-4">
              <section aria-labelledby="role-profile-title">
                <h3 id="role-profile-title" className="text-eyebrow mb-2">1. Perfil del rol</h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Identificador interno" htmlFor="role-name" required error={state.fieldErrors?.name?.[0]} helper="En minúsculas y sin espacios (ej.: jefe_bodega).">
                  <Input
                  id="role-name"
                    name="name"
                    defaultValue={editRole?.name ?? ""}
                    error={!!state.fieldErrors?.name}
                    disabled={editRole?.isProtected}
                  />
                  {editRole?.isProtected && <input type="hidden" name="name" value={editRole.name} />}
                </Field>
                <Field label="Etiqueta" htmlFor="role-label" required error={state.fieldErrors?.label?.[0]}>
                  <Input
                  id="role-label"
                    name="label"
                    defaultValue={editRole?.label ?? ""}
                    error={!!state.fieldErrors?.label}
                  />
                </Field>
              </div>
              <Field label="Descripción (opcional)" htmlFor="role-desc" error={state.fieldErrors?.description?.[0]}>
                <Input
                id="role-desc"
                  name="description"
                  defaultValue={editRole?.description ?? ""}
                  error={!!state.fieldErrors?.description}
                />
              </Field>
              </section>

              <section aria-labelledby="role-scope-title">
                <h3 id="role-scope-title" className="text-eyebrow mb-1">2. Alcance</h3>
                <p className="mb-2 text-xs text-[var(--color-text-subtle)]">Define si este rol puede operar en todas las faenas o debe limitarse al alcance asignado a cada usuario.</p>
              <Checkbox
              id="role-global"
                name="isGlobal"
                value="on"
                defaultChecked={editRole?.isGlobal ?? false}
                label="Rol global (acceso a todas las faenas)"
              />
              </section>

              <section className="mt-2" aria-labelledby="role-permissions-title">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h3 id="role-permissions-title" className="text-eyebrow">3. Permisos incluidos</h3>
                  <span className="rounded-[var(--radius-full)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2 py-0.5 text-2xs font-medium text-[var(--color-text-muted)]">
                    {selected.size} {selected.size === 1 ? "permiso" : "permisos"}
                  </span>
                </div>
                <p className="mb-2 text-xs text-[var(--color-text-subtle)]">Estos permisos se aplicarán por defecto a quienes reciban este rol.</p>
                <div className="max-h-72 space-y-3 overflow-y-auto rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                  {groupedPermissions.map((group) => {
                    const allOn = group.permissions.every((p) => selected.has(p.id))
                    return (
                      <div key={group.module}>
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="text-eyebrow" title={permissionModuleTitle(group.module)}>
                            {permissionModuleLabel(group.module)}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleModule(group)}
                            className="text-2xs text-[var(--color-primary)] hover:underline"
                          >
                            {allOn ? "Quitar todos" : "Seleccionar todos"}
                          </button>
                        </div>
                        <ul className="space-y-1">
                          {group.permissions.map((p) => {
                            const checked = selected.has(p.id)
                            return (
                              <li key={p.id}>
                                <div className="flex min-h-11 items-start rounded px-1 py-1.5 hover:bg-[var(--color-surface)] sm:min-h-9">
                                  <Checkbox
                                  checked={checked}
                                    onChange={() => togglePermission(p.id)}
                                    label={<span className="min-w-0 text-xs font-medium text-[var(--color-text)]">
                                      {p.description}
                                    </span>}
                                  />
                                </div>
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    )
                  })}
                </div>
              </section>
            </FieldGroup>
          </SheetBody>

          <SheetFooter className="flex-wrap justify-between gap-3">
            {isEdit ? (
              <div className="min-w-0 text-left text-xs text-[var(--color-text-muted)]">
                <p>{summarizePermissionDiff(userCount, diff)}</p>
                {diff.added.length > 0 && (
                  <p className="mt-1 text-[var(--color-text-subtle)]">
                    Añade: {diff.added.map((id) => permissionNames[id] ?? id).join(", ")}
                  </p>
                )}
                {diff.removed.length > 0 && (
                  <p className="mt-1 text-[var(--color-danger-ink)]">
                    Quita: {diff.removed.map((id) => permissionNames[id] ?? id).join(", ")}
                  </p>
                )}
              </div>
            ) : <span />}
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
              <SubmitButton label={isEdit ? "Guardar cambios" : "Crear rol"} loadingLabel="Guardando..." />
            </div>
          </SheetFooter>
        </form>
      </SheetContent>
      <ConfirmDialog
      open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Cambiar los permisos del rol"
        description={`Los permisos se aplican en el acto a ${userCount === 1 ? "1 usuario" : `${userCount} usuarios`} con este rol. ${summarizePermissionDiff(userCount, diff)}.`}
        confirmLabel="Aplicar cambios"
        variant={diff.removed.length > 0 ? "warning" : "default"}
        onConfirm={confirmPermissionChange}
      >
        <div className="space-y-2 text-sm">
          {diff.added.length > 0 && (
            <p><span className="font-medium text-[var(--color-text)]">Permisos añadidos:</span> {diff.added.map((id) => permissionNames[id] ?? id).join(", ")}</p>
          )}
          {diff.removed.length > 0 && (
            <p><span className="font-medium text-[var(--color-text)]">Permisos quitados:</span> {diff.removed.map((id) => permissionNames[id] ?? id).join(", ")}</p>
          )}
        </div>
      </ConfirmDialog>
    </Sheet>
  )
}
