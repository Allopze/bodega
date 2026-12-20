/**
 * Etiquetas de los roles de plataforma por su identificador (`jefa_chome` → «Jefatura»), que arma el servidor
 * (`systemRoleLabels`): el cliente no carga el registro de módulos sólo para rotular un rol.
 */
export type RoleLabels = Readonly<Record<string, string>>

/** La etiqueta del rol; si no es uno del sistema, su identificador. */
export function roleLabel(labels: RoleLabels | undefined, slug: string): string {
  return labels?.[slug] ?? slug
}
