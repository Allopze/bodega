"use client"

import * as React from "react"
import { useActionState } from "react"
import { useEffect } from "react"
import { useReducer } from "react"
import { toast } from "@/lib/toast"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { useHighlightSaved } from "@/lib/hooks/use-highlight-saved"
import { createUser } from "./actions/create"
import { updateUser } from "./actions/update"
import {
  userSelectionReducer,
  getUserSelection,
  groupPermissions,
  getAccessIssue,
  type UserForEdit,
  type Permission,
  type Role,
  type Worksite,
  type WorkerOption,
  type PendingInvite,
} from "./user-form.helpers"

export interface UseUserFormProps {
  editUser?: UserForEdit | null
  onClose: () => void
  allRoles: Role[]
  allPermissions: Permission[]
  allWorksites: Worksite[]
  allWorkers: WorkerOption[]
}

export interface UseUserFormReturn {
  isEdit: boolean
  state: ActionState
  formAction: (payload: FormData) => void
  pending: PendingInvite | null
  selection: {
    selectedRoles: string[]
    selectedPermissions: string[]
    selectedWsIds: string[]
    primaryWorksiteId: string
    workerId: string
  }
  groupedPermissions: ReturnType<typeof groupPermissions>
  directPermissionLabel: string
  activeModules: string[]
  accessIssue?: string
  toggleRole: (id: string) => void
  togglePermission: (id: string) => void
  toggleAllInModule: (group: { module: string; permissions: Permission[] }) => void
  toggleWorksite: (id: string) => void
  setPrimary: (id: string) => void
  setWorker: (id: string) => void
  dismissPending: () => void
  dismissPendingAndClose: () => void
  handleOpenChange: (v: boolean) => void
}

export function useUserForm({ editUser, onClose, allRoles, allPermissions, allWorkers, allWorksites: _allWorksites }: UseUserFormProps): UseUserFormReturn {
  const isEdit = !!editUser
  const highlight = useHighlightSaved()

  const action = isEdit ? updateUser : createUser
  const [state, formAction] = useActionState<ActionState, FormData>(action, INITIAL_STATE)
  const lastSeenStateRef = React.useRef<ActionState>(INITIAL_STATE)
  const [pending, setPending] = React.useState<PendingInvite | null>(null)

  const [selection, updateSelection] = useReducer(
    userSelectionReducer,
    editUser,
    getUserSelection,
  )

  useEffect(() => {
    if (state === lastSeenStateRef.current) return
    lastSeenStateRef.current = state
    if (state.ok) {
      toast.success(state.message ?? (isEdit ? "Usuario actualizado" : "Usuario creado"))
      // La instancia de alta sigue montada: el próximo usuario parte sin los
      // roles ni los permisos del anterior.
      if (!isEdit) updateSelection({ type: "reset", user: null })
      const data = state.data as { email?: string; inviteUrl?: string } | undefined
      if (!isEdit && data?.inviteUrl) {
        setPending({ email: data.email ?? "", inviteUrl: data.inviteUrl })
      } else {
        onClose()
        // «Aquí quedó»: la fila del usuario editado en la lista. El alta con invitación no navega: queda el diálogo con el enlace.
        if (isEdit) highlight(editUser?.id)
      }
    } else if (state.message && !state.ok && state.message !== "") {
      if (!state.fieldErrors) toast.error(state.message)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  useEffect(() => {
    updateSelection({ type: "reset", user: editUser })
  }, [editUser?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  function toggleRole(id: string) {
    updateSelection({ type: "toggle-role", id })
  }

  function togglePermission(id: string) {
    updateSelection({ type: "toggle-permission", id })
  }

  function toggleAllInModule(group: { module: string; permissions: Permission[] }) {
    const toggleableIds = group.permissions
      .filter((p) => !p.roleIds.some((roleId) => selection.selectedRoles.includes(roleId)))
      .map((p) => p.id)
    const allSelected = toggleableIds.every((id) => selection.selectedPermissions.includes(id))
    const next = allSelected
      ? selection.selectedPermissions.filter((id) => !toggleableIds.includes(id))
      : [...new Set([...selection.selectedPermissions, ...toggleableIds])]
    updateSelection({ type: "set-permissions", ids: next })
  }

  function toggleWorksite(id: string) {
    updateSelection({ type: "toggle-worksite", id })
  }

  function setPrimary(id: string) {
    updateSelection({ type: "set-primary", id })
  }

  function setWorker(id: string) {
    const worker = allWorkers.find((item) => item.id === id)
    updateSelection({ type: "set-worker", workerId: id, worksiteId: worker?.worksiteId })
  }

  function dismissPending() {
    setPending(null)
  }

  function dismissPendingAndClose() {
    setPending(null)
    onClose()
  }

  function handleOpenChange(v: boolean) {
    if (!v) {
      setPending(null)
      onClose()
    }
  }

  const { selectedRoles, selectedPermissions, selectedWsIds, primaryWorksiteId, workerId } = selection
  const groupped = React.useMemo(() => groupPermissions(allPermissions), [allPermissions])
  const directPermissionLabel = `${selectedPermissions.length} ${
    selectedPermissions.length === 1 ? "permiso directo" : "permisos directos"
  }`
  const activeModules = React.useMemo(() => {
    const modules = new Set<string>()
    for (const p of allPermissions) {
      const inherited = p.roleIds.some((rid) => selectedRoles.includes(rid))
      const direct = selectedPermissions.includes(p.id)
      if (inherited || direct) modules.add(p.module)
    }
    return [...modules]
  }, [allPermissions, selectedRoles, selectedPermissions])
  const accessIssue = React.useMemo(
    () => getAccessIssue(allRoles, selectedRoles, selectedWsIds),
    [allRoles, selectedRoles, selectedWsIds],
  )

  return {
    isEdit,
    state,
    formAction,
    pending,
    selection: { selectedRoles, selectedPermissions, selectedWsIds, primaryWorksiteId, workerId },
    groupedPermissions: groupped,
    directPermissionLabel,
    activeModules,
    accessIssue,
    toggleRole,
    togglePermission,
    toggleAllInModule,
    toggleWorksite,
    setPrimary,
    setWorker,
    dismissPending,
    dismissPendingAndClose,
    handleOpenChange,
  }
}
