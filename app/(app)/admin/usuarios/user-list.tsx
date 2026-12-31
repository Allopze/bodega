"use client"

import * as React from "react"
import { useOperation } from "@/lib/hooks/use-operation"
import { PencilSimple, ToggleLeft, ToggleRight, Trash } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { UserForm } from "./user-form"
import { UserInvitationsPanel, type InvitationRow } from "./user-invitations-panel"
import { Avatar } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { MetaBadge } from "@/components/states/state-badge"
import { TableRow, TableCell } from "@/components/ui/table"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { RowActions, type RowAction } from "@/components/ui/row-actions"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import Link from "next/link"
import { formatDate } from "@/lib/utils"
import { deleteUser } from "./actions/delete"
import { toggleUserActive } from "./actions/toggle-active"
import { INITIAL_STATE } from "@/lib/form-state"

interface Role    { id: string; name: string; label: string }
interface Permission {
  id: string
  name: string
  module: string
  description: string | null
  roleIds: string[]
}
interface Worksite { id: string; name: string; code: string }
interface WorkerOption {
  id: string
  name: string
  rut: string | null
  worksiteId: string
  worksiteName: string
  linkedUserId: string | null
}
type UserRow = {
  id:          string
  name:        string
  email:       string
  isActive:    boolean
  emailNotifications: boolean
  passwordSetupPending: boolean
  createdAt:   string
  avatarColor: string | null
  roleIds:     string[]
  roleLabels:  string[]
  permissionIds: string[]
  workerId: string | null
  emailBlock?: string | null
  worksiteAssignments: { worksiteId: string; isPrimary: boolean }[]
  worksiteCount: number
  /** Persona de un mandante: su acceso se administra en Mandantes, no aquí (el servidor también lo rechaza). */
  portalClientId?: string | null
}

interface UserListProps {
  users:        UserRow[]
  invitations:  InvitationRow[]
  allRoles:     Role[]
  allPermissions: Permission[]
  allWorksites: Worksite[]
  allWorkers: WorkerOption[]
  workerLinkBlock?: string | null
  /**
   * Quien mira la lista. Su propia fila no se edita, activa ni borra desde aquí
   * (el servidor lo rechaza: nadie se cambia sus roles a sí mismo); en vez de
   * ofrecer tres botones que fallan, la fila lleva a Mi perfil.
   */
  currentUserId?: string
}

/** Lo que va en la columna de acciones de la propia fila. */
function OwnAccountLink() {
  return (
    <Button asChild variant="ghost" size="sm" className="text-[var(--color-text-muted)]">
      <Link href="/perfil" title="Tu ficha la edita otro administrador">Mi perfil</Link>
    </Button>
  )
}

function PortalAccountLink({ clientId }: { clientId: string }) {
  return (
    <Button asChild variant="ghost" size="sm" className="text-[var(--color-text-muted)]">
      <Link href={`/mandantes/${clientId}?vista=personas`}>Ver en Mandantes</Link>
    </Button>
  )
}

/** Estado visible de un usuario: «Pendiente» (aún no define su contraseña) manda sobre activo e inactivo. */
type UserStatus = "active" | "pending" | "inactive"
const userStatus = (u: UserRow): UserStatus => u.passwordSetupPending ? "pending" : u.isActive ? "active" : "inactive"
const STATUS_LABELS: Record<UserStatus, string> = { active: "Activos", pending: "Pendientes", inactive: "Inactivos" }

/** Radix Select prohíbe `value=""` en un ítem: este centinela es sólo para él. */
const ALL_ROLES = "_all"

const COLUMNS = [
  { key: "name",      label: "Usuario",   sortable: true  },
  { key: "roleLabels",label: "Roles",     sortable: false, width: "max-w-[280px]" },
  { key: "worksiteCount", label: "Faenas",sortable: true, numeric: true, width: "w-20" },
  { key: "isActive",  label: "Estado",    sortable: true  },
  // A 1024 px la tabla no cabe y empujaba las acciones fuera de la vista: la fecha de alta aparece desde `xl`.
  { key: "createdAt", label: "Alta",      sortable: true, width: "hidden xl:table-cell" },
  { key: "",          label: "",          sortable: false, width: "w-28" },
]

export function UserList({ users, invitations, allRoles, allPermissions, allWorksites, allWorkers, workerLinkBlock, currentUserId }: UserListProps) {
  const [sheetOpen, setSheetOpen]   = React.useState(false)
  const [editUser,  setEditUser]    = React.useState<UserRow | null>(null)
  const [deleteUserConfirm, setDeleteUserConfirm] = React.useState<UserRow | null>(null)
  // TB4: activar/desactivar y eliminar se eligen en el menú de la fila (o en
  // su confirmación), no se envían desde un `<form>`: son handlers imperativos
  // y van con `useOperation`, que avisa el resultado con un toast.
  const rowOperation = useOperation({ feedback: "toast" })
  // Filtros de la lista (A2/A5): el estado es una sola dimensión, un solo control; el rol, un selector.
  const [statusFilter, setStatusFilter] = React.useState<UserStatus | "all">("all")
  const [roleFilter, setRoleFilter] = React.useState(ALL_ROLES)
  const statusCounts = React.useMemo(() => {
    const counts: Record<UserStatus, number> = { active: 0, pending: 0, inactive: 0 }
    for (const u of users) counts[userStatus(u)] += 1
    return counts
  }, [users])
  const filteredUsers = React.useMemo(
    () => users.filter((u) =>
      (statusFilter === "all" || userStatus(u) === statusFilter)
      && (roleFilter === ALL_ROLES || u.roleIds.includes(roleFilter))),
    [users, statusFilter, roleFilter],
  )
  const hasFilters = statusFilter !== "all" || roleFilter !== ALL_ROLES

  function openEdit(u: UserRow) { setEditUser(u); setSheetOpen(true) }

  function toggleActive(u: UserRow) {
    const fd = new FormData()
    fd.set("id", u.id)
    fd.set("activate", String(!u.isActive))
    rowOperation.run(() => toggleUserActive(INITIAL_STATE, fd))
  }

  /**
   * Editar, activar/desactivar y eliminar en un solo «⋯» por fila (TB4). Los
   * íconos van en tono sutil y «Eliminar» al final, en rojo, con confirmación.
   */
  function rowActions(u: UserRow): RowAction[] {
    return [
      { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => openEdit(u) },
      {
        label: u.isActive ? "Desactivar" : "Activar",
        icon: u.isActive ? <ToggleLeft size={15} /> : <ToggleRight size={15} />,
        disabled: rowOperation.pending,
        onSelect: () => toggleActive(u),
      },
      { label: "Eliminar", tone: "danger", icon: <Trash size={15} />, disabled: rowOperation.pending, onSelect: () => setDeleteUserConfirm(u) },
    ]
  }

  const rowControls = (u: UserRow) => u.id === currentUserId ? <OwnAccountLink />
    : u.portalClientId ? <PortalAccountLink clientId={u.portalClientId} />
    : <RowActions label={`usuario ${u.name}`} actions={rowActions(u)} />

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SegmentedControl
          ariaLabel="Filtrar usuarios por estado"
          variant="segmented"
          items={[
            { key: "all", label: `Todos ${users.length}`, active: statusFilter === "all", onClick: () => setStatusFilter("all") },
            ...(["active", "pending", "inactive"] as const)
              // Un estado sin usuarios no ofrece un filtro vacío, salvo que ya esté elegido.
              .filter((status) => statusCounts[status] > 0 || statusFilter === status)
              .map((status) => ({
                key: status,
                label: `${STATUS_LABELS[status]} ${statusCounts[status]}`,
                active: statusFilter === status,
                onClick: () => setStatusFilter(status),
              })),
          ]}
        />
        <Select value={roleFilter} onValueChange={setRoleFilter}>
          <SelectTrigger aria-label="Filtrar usuarios por rol" className="w-full sm:w-56">
            <SelectValue placeholder="Todos los roles" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_ROLES}>Todos los roles</SelectItem>
            {allRoles.map((role) => (
              <SelectItem key={role.id} value={role.id}>{role.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button type="button" variant="ghost" size="sm" onClick={() => { setStatusFilter("all"); setRoleFilter(ALL_ROLES) }}>
            Limpiar filtros
          </Button>
        )}
      </div>
      <DataTable
        caption="Usuarios de la plataforma"
        columns={COLUMNS}
        rows={filteredUsers}
        searchKeys={["name", "email"]}
        pageSize={25}

        emptyTitle={hasFilters ? "Sin resultados" : "Sin usuarios"}
        emptyDescription={hasFilters ? "Ningún usuario coincide con los filtros." : "Invita al equipo o crea usuarios manualmente."}
        renderRow={(u) => {
          return (
            <TableRow key={u.id}>
              {/* User */}
              <TableCell>
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar name={u.name} size="sm" />
                  <div className="min-w-0">
                    <p title={u.name} className="text-sm font-medium text-[var(--color-text)] truncate">{u.name}</p>
                    <p title={u.email} className="text-xs text-[var(--color-text-subtle)] truncate">{u.email}</p>
                  </div>
                </div>
              </TableCell>
              {/* Roles */}
              <TableCell>
                <div className="flex flex-wrap items-center gap-1 max-w-[280px]">
                  {u.roleLabels.slice(0, 3).map((label) => (
                    <MetaBadge key={label} meta={{ label: `${label}`, variant: "default" }} />
                  ))}
                  {u.roleLabels.length > 3 && (
                    <span className="text-2xs font-medium text-[var(--color-text-subtle)] whitespace-nowrap">
                      +{u.roleLabels.length - 3} más
                    </span>
                  )}
                </div>
              </TableCell>
              {/* Faenas count */}
              <TableCell className="font-mono text-xs text-right text-[var(--color-text-muted)]">
                {u.worksiteCount}
              </TableCell>
              {/* Status */}
              <TableCell>
                <MetaBadge meta={{ label: `${u.passwordSetupPending ? "Pendiente" : u.isActive ? "Activo" : "Inactivo"}`, variant: u.passwordSetupPending ? "warning" : u.isActive ? "success" : "neutral" }} dot className="w-24 justify-center" />
              </TableCell>
              {/* Created */}
              <TableCell className="hidden text-xs text-[var(--color-text-muted)] xl:table-cell">
                {formatDate(u.createdAt)}
              </TableCell>
              {/* La propia fila no se edita, activa ni borra desde aquí: lleva a Mi perfil. */}
              <TableCell>
                <div className="flex justify-end">{rowControls(u)}</div>
              </TableCell>
            </TableRow>
          )
        }}
        renderMobileCard={(u) => {
          return (
            <article className="rounded-[var(--radius-2xl)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={u.name} size="sm" />
                  <div className="min-w-0">
                    <h2 className="text-sm font-medium text-[var(--color-text)]">{u.name}</h2>
                    <p title={u.email} className="truncate text-xs text-[var(--color-text-subtle)]">{u.email}</p>
                  </div>
                </div>
                <MetaBadge meta={{ label: `${u.passwordSetupPending ? "Pendiente" : u.isActive ? "Activo" : "Inactivo"}`, variant: u.passwordSetupPending ? "warning" : u.isActive ? "success" : "neutral" }} dot />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1">
                {u.roleLabels.slice(0, 3).map((label) => (
                  <MetaBadge key={label} meta={{ label: `${label}`, variant: "default" }} />
                ))}
                {u.roleLabels.length > 3 && (
                  <span className="text-2xs font-medium text-[var(--color-text-subtle)] whitespace-nowrap">
                    +{u.roleLabels.length - 3} más
                  </span>
                )}
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div>
                  <dt className="text-[var(--color-text-subtle)]">Faenas</dt>
                  <dd className="font-mono tabular-nums text-[var(--color-text)]">{u.worksiteCount}</dd>
                </div>
                <div className="text-right">
                  <dt className="text-[var(--color-text-subtle)]">Alta</dt>
                  <dd className="text-[var(--color-text-muted)]">{formatDate(u.createdAt)}</dd>
                </div>
              </dl>

              <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--color-border)] pt-2">
                {rowControls(u)}
              </div>
            </article>
          )
        }}
      />

      <ConfirmDialog
        open={deleteUserConfirm !== null}
        onOpenChange={(open) => { if (!open) setDeleteUserConfirm(null) }}
        title={`¿Eliminar usuario ${deleteUserConfirm?.name ?? ""}?`}
        description="Esta acción no se puede deshacer. El usuario perderá acceso al sistema."
        confirmLabel="Eliminar"
        variant="destructive"
        loading={rowOperation.pending}
        onConfirm={() => {
          if (!deleteUserConfirm) return
          const fd = new FormData()
          fd.set("id", deleteUserConfirm.id)
          rowOperation.run(
            () => deleteUser(INITIAL_STATE, fd),
            () => setDeleteUserConfirm(null),
            () => setDeleteUserConfirm(null),
          )
        }}
      />

      <UserInvitationsPanel invitations={invitations} />

      <UserForm
        key={editUser?.id ?? "nuevo"}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        editUser={editUser}
        allRoles={allRoles}
        allPermissions={allPermissions}
        allWorksites={allWorksites}
        allWorkers={allWorkers}
        workerLinkBlock={workerLinkBlock}
      />
    </>
  )
}
