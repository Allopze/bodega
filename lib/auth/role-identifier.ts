/**
 * Identificador de un rol (el `name` de la tabla `roles`, que la plataforma lee
 * como texto) y la regla D4 de la revisión de Administración (2026-12-19): un
 * identificador en uso queda de sólo lectura.
 *
 * Es un módulo sin base de datos para que lo usen a la vez el servicio que hace
 * cumplir la regla y el formulario que la explica. El conteo de usuarios y la
 * condición «rol de la plataforma» se calculan en el servidor y se pasan acá.
 */
import { countOf } from "@/lib/utils"

/** Identificador derivado de un nombre: minúsculas, sin tildes, con guion bajo («Jefe de bodega» → `jefe_de_bodega`). */
export function roleSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
}

export interface RoleIdentifierUsage {
  /** El rol viene de `SYSTEM_ROLES`: el código lo busca por su identificador y cada deploy lo repone. */
  isSystem: boolean
  /** Personas que hoy tienen el rol asignado. */
  userCount: number
}

/**
 * Por qué no se puede cambiar el identificador, o `null` si todavía es libre.
 *
 * Con usuarios asignados, las sesiones, los permisos y varias reglas del
 * sistema leen el rol por este texto; un rol de la plataforma, además, lo busca
 * el código por su nombre y `ensureSystemRbac` lo repone en cada despliegue.
 */
export function roleIdentifierLockReason({ isSystem, userCount }: RoleIdentifierUsage): string | null {
  if (userCount > 0) return `${userCount === 1 ? "Lo usa" : "Lo usan"} ${countOf(userCount, "usuario")}.`
  if (isSystem) return "Es un rol de la plataforma: el sistema lo reconoce por este identificador."
  return null
}
