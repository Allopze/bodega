import { eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { permissions, rolePermissions, roles } from "@/db/schema"
import type { NavItem } from "@/modules/manifest-types"
import { registry } from "@/modules/registry"

/**
 * AR-5: lo que `/forbidden` puede decir además de «sin permisos»: qué roles gestionan la pantalla
 * a la que se quiso entrar. La pantalla se reconoce por el prefijo más largo de la ruta entre los
 * ítems del menú (`modules/registry.ts`); los permisos que pide ese ítem son los de su `permissions`.
 */
type NavEntry = { href: string; permissions: readonly string[] }

const NAV_ENTRIES: NavEntry[] = registry.flatMap((module) =>
  (module.nav ?? []).flatMap((section) =>
    section.items.flatMap((item: NavItem): NavEntry[] => [
      { href: item.href, permissions: item.permissions ?? [] },
      ...(item.children ?? []).map((child) => ({ href: child.href, permissions: child.permissions ?? [] })),
    ]),
  ),
).filter((entry) => entry.permissions.length > 0)

/** Los permisos (basta uno) que exige la pantalla de `path`, o `null` si el menú no la conoce. */
export function permissionsForPath(path: string | null): readonly string[] | null {
  if (!path) return null
  const clean = path.split(/[?#]/)[0]!.replace(/\/+$/, "") || "/"
  let best: NavEntry | null = null
  for (const entry of NAV_ENTRIES) {
    const href = entry.href.replace(/\/+$/, "")
    if (clean !== href && !clean.startsWith(`${href}/`)) continue
    if (!best || href.length > best.href.length) best = entry
  }
  return best?.permissions ?? null
}

/** `false` sólo cuando la pantalla es conocida y la persona no tiene ninguno de sus permisos. */
export function canOpenPath(path: string | null, userPermissions: readonly string[]): boolean {
  const required = permissionsForPath(path)
  return !required || required.some((permission) => userPermissions.includes(permission))
}

/** Etiquetas de los roles que tienen alguno de los permisos (los administradores no se nombran: lo pueden todo). */
export async function roleLabelsWithAnyPermission(names: readonly string[]): Promise<string[]> {
  if (names.length === 0) return []
  const rows = await db.selectDistinct({ name: roles.name, label: roles.label })
    .from(rolePermissions)
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .innerJoin(roles, eq(roles.id, rolePermissions.roleId))
    .where(inArray(permissions.name, [...names]))
  return rows.filter((row) => row.name !== "administrador").map((row) => row.label).sort((a, b) => a.localeCompare(b, "es"))
}

/** Los roles que gestionan la pantalla de `path`; vacío si no se sabe cuál es o nadie la tiene. */
export async function forbiddenHintRoles(path: string | null): Promise<string[]> {
  const required = permissionsForPath(path)
  return required ? roleLabelsWithAnyPermission(required) : []
}
