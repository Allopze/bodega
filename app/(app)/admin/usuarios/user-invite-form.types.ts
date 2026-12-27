import type { Role, WorkerOption, Worksite } from "./user-form.helpers"

export type { Role, WorkerOption, Worksite }

export interface PendingInvite {
  email:    string
  inviteUrl: string
}

export interface UserInviteFormProps {
  open: boolean
  onClose: () => void
  allRoles: Role[]
  allWorksites: Worksite[]
  allWorkers: WorkerOption[]
  /** Por qué esta sesión no puede asociar una cuenta a un trabajador; nulo si puede. */
  workerLinkBlock?: string | null
}
