import { MODULE_LABELS } from "@/lib/module-labels"

/**
 * Nombre visible de un módulo de permisos.
 *
 * UIUX-66: el editor de roles y el de usuarios mantenían **dos** mapas locales
 * incompletos (12 y 7 de las 21 claves de `permissions.module`), así que el
 * mismo módulo se leía `mantencion_equipos` en una hoja y «Mantención» en la
 * otra. Ahora hay uno solo, el del registry (`lib/module-labels.ts`), que ya
 * nombra cada módulo en el resto de la plataforma.
 *
 * Sin etiqueta —una clave técnica nueva sin nombre— no se imprime el slug: se
 * dice «Módulo sin nombre» y la clave queda en el `title`
 * (`components/admin/permission-module-labels.test.ts` falla si un módulo del
 * registry no tiene etiqueta, así que el hueco se corrige en el mapa).
 */
export function permissionModuleLabel(moduleId: string): string {
  return MODULE_LABELS[moduleId] ?? "Módulo sin nombre"
}

/** La clave técnica, para el `title` de la etiqueta legible. */
export function permissionModuleTitle(moduleId: string): string {
  return `Módulo: ${moduleId}`
}
