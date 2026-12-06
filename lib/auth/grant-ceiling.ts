/**
 * Techo de concesión de roles y permisos de /admin/usuarios.
 *
 * UIUX-04 (auditoría UI/UX 2026-12-03): `admin:users` lo tienen también
 * `secretaria` y `prevencionista`, y la única restricción era el rol
 * `administrador` más cinco llaves nombradas (`isSensitiveGrant`). Cualquiera de
 * ellos podía darse el rol `jefa_chome` —aprobar propuestas, confirmar y
 * revertir pagos, aceptar excepciones de factura— aunque el manifiesto de
 * Facturación declara que no le corresponde, o concederse llaves de gobierno que
 * no están en esa lista de cinco.
 *
 * Quien no tiene `admin:manage_admins` sólo concede lo que ya ejerce. El techo
 * es su conjunto efectivo de permisos: el mismo que viaja en la sesión y que ya
 * consultan las guardas de servidor.
 *
 * Un permiso y un rol no se miden igual, porque no son la misma clase de acto:
 *
 * - **Permiso suelto.** Es un acto individual sobre una persona: hay que
 *   poseerlo y, además, no puede ser de gobierno. El veto de `isSensitiveGrant`
 *   (módulo `admin` y las cinco llaves nombradas) ya existía y no se relaja.
 *
 * - **Rol global.** Quien lo asigna entrega el paquete entero y sus permisos
 *   alcanzan todas las faenas a la vez, así que se exige que quepa completo.
 *   `jefa_chome` cae aquí y por eso deja de ser concedible.
 *
 * - **Rol de faena** (`WORKSITE_SCOPED_ROLE_NAMES`). Su alcance no lo fija el rol
 *   sino la asignación de faena, que el servidor valida contra el alcance del
 *   actor (`validateWorksiteAssignmentScope`) y exige que exista: el
 *   destinatario no alcanza más faenas que quien se lo concedió. Ahí sólo se
 *   exige el techo sobre la dimensión de gobierno, que es la única que la faena
 *   no acota.
 *
 *     No es una concesión de conveniencia. Aplicarles el subconjunto estricto
 *     dejaría a Secretaría sin poder dar de alta un `solicitante_faena` (su rol
 *     incluye `warehouse:receive_guide` y `combustibles:view`, que Secretaría no
 *     tiene), y su única alternativa sería entregar **su propio rol**, que
 *     incluye `admin:users`. El efecto sería el contrario al buscado: para crear
 *     un operario se repartiría la capacidad de administrar usuarios, y quien la
 *     recibiera podría repetir la entrega. Un rol de faena no abre esa cadena
 *     porque no contiene `admin:users`.
 *
 * Los predicados viven acá y no en `page.tsx` para que la UI y la acción no
 * puedan divergir: la pantalla filtra con las mismas funciones que el servidor
 * rechaza.
 */
import { isSensitiveGrant } from "./sensitive-permissions"
import { requiresWorksiteAssignment } from "./role-scope"

export interface PermissionLike {
  name: string
  module: string
}

export interface RoleLike {
  name: string
  permissions: readonly PermissionLike[]
}

export interface GrantCeiling {
  canManageAdmins: boolean
  permissionNames: ReadonlySet<string>
}

export interface CeilingActor {
  user: { permissions?: readonly string[] }
}

export function grantCeilingFor(session: CeilingActor | null): GrantCeiling {
  const permissionNames = new Set(session?.user?.permissions ?? [])
  return {
    canManageAdmins: permissionNames.has("admin:manage_admins"),
    permissionNames,
  }
}

export function canGrantPermission(permission: PermissionLike, ceiling: GrantCeiling): boolean {
  if (ceiling.canManageAdmins) return true
  if (isSensitiveGrant(permission)) return false
  return ceiling.permissionNames.has(permission.name)
}

/**
 * Qué impide conceder este rol. Vacío significa que sí se puede. Nombra sólo lo
 * que al actor le falta, así que sirve tal cual para el mensaje de error.
 */
export function rolePermissionsBeyondCeiling(role: RoleLike, ceiling: GrantCeiling): string[] {
  if (ceiling.canManageAdmins) return []
  const missing = role.permissions.filter((permission) => !ceiling.permissionNames.has(permission.name))
  const fueraDelTecho = requiresWorksiteAssignment(role.name)
    ? missing.filter(isSensitiveGrant)
    : missing
  return fueraDelTecho.map((permission) => permission.name)
}

export function canGrantRole(role: RoleLike, ceiling: GrantCeiling): boolean {
  if (ceiling.canManageAdmins) return true
  if (role.name === "administrador") return false
  return rolePermissionsBeyondCeiling(role, ceiling).length === 0
}
