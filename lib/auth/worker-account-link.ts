/**
 * Quién puede decir de quién es una cuenta, en /admin/usuarios.
 *
 * La cuenta asociada a una ficha ve los saldos, los documentos y los datos de esa persona, y resuelve las ausencias de
 * su equipo. Asociarla, quitarle la ficha o cambiar el correo con que recupera la contraseña equivale a entrar como
 * ella, y `admin:users` no alcanza para eso: lo tienen también Secretaría y Prevención.
 *
 * Los predicados viven acá por lo mismo que en `grant-ceiling.ts`: la pantalla bloquea el campo con la misma regla con
 * que el servidor rechaza.
 */
import type { CeilingActor } from "./grant-ceiling"

/** Permisos que abren datos laborales de otras personas. `rrhh:self:use` sólo abre los propios. */
const PEOPLE_DATA_PERMISSIONS: ReadonlySet<string> = new Set([
  "rrhh:absences:manage",
  "rrhh:health:view",
  "rrhh:people:manage",
  "rrhh:documents:view",
  "rrhh:transfer:manage",
])

export const WORKER_LINK_BLOCK =
  "Sólo un administrador asocia una cuenta a un trabajador: con ella se ven sus datos de Recursos Humanos."

const holds = (actor: CeilingActor | null, permission: string) => actor?.user.permissions?.includes(permission) ?? false

/** Recursos Humanos ya decide a qué correo va la invitación de cada persona. */
export function canLinkWorkerAccount(actor: CeilingActor | null): boolean {
  return holds(actor, "admin:manage_admins") || holds(actor, "rrhh:people:manage")
}

/**
 * Por qué esta sesión no puede cambiar el correo de la cuenta; nulo si puede. Las demás cuentas las sigue corrigiendo
 * quien administra usuarios (UIUX-04).
 */
export function accountEmailBlock(
  actor: CeilingActor | null,
  account: { workerId: string | null; permissionNames: Iterable<string> },
): string | null {
  if (holds(actor, "admin:manage_admins")) return null
  if ([...account.permissionNames].some((permission) => PEOPLE_DATA_PERMISSIONS.has(permission))) {
    return "Esta cuenta ve los datos laborales de otras personas: su correo lo cambia un administrador."
  }
  return account.workerId && !canLinkWorkerAccount(actor)
    ? "Esta cuenta es de un trabajador: su correo lo cambia un administrador."
    : null
}
