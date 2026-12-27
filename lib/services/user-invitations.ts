/**
 * Invitar personas a la plataforma. Dueña: línea 5.
 *
 * `createUserInvitation` es el núcleo que comparten Administración › Usuarios y la invitación por faena de RR. HH.
 * La segunda fija el rol en `trabajador` en el servidor: quien la usa no elige permisos.
 */
import type { HrActor } from "@/lib/hr/types"

const pending = (): never => { throw new Error("Pendiente: línea 5") }

export type InvitableState = "lista" | "sin_correo" | "correo_empresa" | "correo_repetido" | "ya_invitada" | "ya_tiene_cuenta"

export interface InvitableWorker {
  workerId: string
  name: string
  positionName: string | null
  email: string | null
  state: InvitableState
}

export async function listInvitableWorkers(_actor: HrActor, _worksiteId: string): Promise<InvitableWorker[]> { return pending() }
export async function inviteWorkers(
  _actor: HrActor, _input: { worksiteId: string; workerIds: string[] },
): Promise<{ invited: number; skipped: Array<{ workerId: string; name: string; reason: string }> }> { return pending() }
