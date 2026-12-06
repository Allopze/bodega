/**
 * UIUX-67 — Qué cambia en los permisos de un rol.
 *
 * Guardar la hoja de un rol cambia el acceso de **todas** las personas que lo
 * tienen, en el acto. Antes se enviaba a ciegas: sin conteo de afectados y sin
 * el delta, la única forma de saber qué se estaba dando o quitando era recordar
 * la lista anterior. Este módulo calcula ese delta a partir de lo que el rol
 * tenía al abrir la hoja y lo que quedó marcado.
 */

export interface PermissionDiff {
  added: string[]
  removed: string[]
}

/** Delta entre los permisos originales del rol y la selección actual. */
export function diffPermissions(initialIds: readonly string[], selectedIds: Iterable<string>): PermissionDiff {
  const before = new Set(initialIds)
  const after = new Set(selectedIds)
  const added = [...after].filter((id) => !before.has(id))
  const removed = [...before].filter((id) => !after.has(id))
  return { added, removed }
}

/** «N usuarios tienen este rol · +3 permisos, −1 permiso» (UIUX-67). */
export function summarizePermissionDiff(userCount: number, diff: PermissionDiff): string {
  const people = userCount === 1
    ? "1 usuario tiene este rol"
    : `${userCount} usuarios tienen este rol`
  const changes: string[] = []
  if (diff.added.length > 0) changes.push(`+${diff.added.length} ${diff.added.length === 1 ? "permiso" : "permisos"}`)
  if (diff.removed.length > 0) changes.push(`−${diff.removed.length} ${diff.removed.length === 1 ? "permiso" : "permisos"}`)
  return [people, ...changes].join(" · ")
}

/**
 * Un cambio de permisos de rol pide confirmación cuando quita acceso o cuando
 * concede administración: son los dos casos en que el efecto sobre las personas
 * no se deshace de un vistazo. Un alta de permisos comunes no interrumpe.
 */
export function permissionDiffNeedsConfirmation(diff: PermissionDiff, namesById: Record<string, string>): boolean {
  if (diff.removed.length > 0) return true
  return diff.added.some((id) => (namesById[id] ?? "").startsWith("admin:"))
}
