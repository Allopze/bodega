import type { Session } from "next-auth"
import type { Permission } from "@/modules/permissions"

/**
 * Mecánico de campo (M10, decisión D25): quien trabaja con la app del teléfono y no con el escritorio. Se decide por
 * permisos, no por el nombre del rol: tiene `mant:app:use` y `mant:ot:execute` y NINGÚN otro permiso de Mantención
 * fuera de los que su propia app usa. Cualquier permiso de jefatura o supervisión (ver, observar, revisar, anular,
 * administrar equipos o pautas, resolver notas, gestionar OT…) lo saca de aquí: esa persona usa el escritorio.
 *
 * La lista es de lo permitido, no de lo prohibido, a propósito: un permiso nuevo de Mantención nace «de jefatura» y la
 * persona sigue entrando al escritorio hasta que alguien decida lo contrario aquí; el error inverso mandaría a una
 * jefatura a una app que no le sirve.
 *
 * Sólo mira permisos de Mantención: el mecánico trae además permisos de otros módulos (`operations:view_work`, el
 * reporte de casos reservados…) que no cambian dónde trabaja.
 *
 * Quien decide a dónde ir es `app/page.tsx` (con sesión) y el ingreso sin `callbackUrl`, que pasa por `/`. No se
 * redirige desde `/dashboard`: el enlace «Ir a la plataforma» de la app abre ese tablero y no debe rebotar de vuelta.
 */
const MECHANIC_APP_PERMISSIONS: ReadonlySet<string> = new Set<Permission>([
  "mant:app:use",
  "mant:ot:execute",
  "mant:records:view_own",
  "mant:np:create",
  "mant:np:view_own",
])

export function isFieldMechanic(session: Session | null): boolean {
  const permissions = session?.user?.permissions
  if (!permissions?.includes("mant:app:use") || !permissions.includes("mant:ot:execute")) return false
  return permissions.every((permission) => !permission.startsWith("mant:") || MECHANIC_APP_PERMISSIONS.has(permission))
}

/**
 * Quien sólo usa `/mi` (rol `trabajador`): su único permiso es `rrhh:self:use`, que tienen todos los roles. Un permiso
 * más, de cualquier módulo, significa que hace algo en la plataforma y entra al tablero.
 */
export function isSelfServiceOnly(session: Session | null): boolean {
  const permissions = session?.user?.permissions
  if (!permissions?.length) return false
  const selfService: Permission = "rrhh:self:use"
  return permissions.every((permission) => permission === selfService)
}
