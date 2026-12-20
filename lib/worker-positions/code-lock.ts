/**
 * Regla D4 de la revisión de Administración (2026-12-19) para el catálogo de
 * cargos y capacidades: un código en uso queda de sólo lectura al editar.
 *
 * Es un módulo sin base de datos para que lo usen a la vez el servicio que hace
 * cumplir la regla y el formulario que la explica. Los conteos se calculan en
 * el servidor y se pasan acá.
 *
 * Qué cuenta como «en uso»:
 *  - **Cargo**: tiene trabajadores asignados. Todo lo demás (historial de
 *    cargos, matriz EPP, traslados) referencia el cargo por id, así que cambiar
 *    el código no rompe esas filas; el código es la llave con la que se
 *    importa y se busca el cargo desde fuera (`resolveWorkerPosition`). La
 *    excepción es la MIPER, que asocia un puesto por `normalized_key` (sale del
 *    NOMBRE, no del código): el servicio la arrastra al renombrar o fusionar.
 *  - **Capacidad**: la usa algún cargo o alguna excepción individual, la
 *    selecciona por su código una actividad del PDTP (`pdtp_activities.subject_capability_codes`,
 *    texto sin llave foránea: renombrarla la dejaría apuntando a nada) o es uno
 *    de los códigos que la plataforma lee (`drives_vehicle`, `operates_equipment`).
 */
import { countOf } from "@/lib/utils"

/** «Lo usa 1 trabajador.» / «Lo usan 4 trabajadores.»; `null` si nadie lo usa. */
export function positionCodeLockReason(workerCount: number): string | null {
  if (workerCount <= 0) return null
  return `${workerCount === 1 ? "Lo usa" : "Lo usan"} ${countOf(workerCount, "trabajador")}.`
}

export interface CapabilityCodeUsage {
  /** Cargos que heredan la capacidad. */
  positions: number
  /** Excepciones individuales (incluir o excluir) sobre la capacidad. */
  overrides: number
  /** Actividades del PDTP que la nombran por su código. */
  pdtpActivities: number
  /** El código lo lee la plataforma (licencia de conducir, conductores). */
  readByPlatform: boolean
}

function joinList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? ""
  return `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}`
}

/** Por qué el código de una capacidad no se puede cambiar, o `null` si todavía es libre. */
export function capabilityCodeLockReason(usage: CapabilityCodeUsage): string | null {
  const parts: string[] = []
  if (usage.positions > 0) parts.push(countOf(usage.positions, "cargo"))
  if (usage.overrides > 0) parts.push(countOf(usage.overrides, "excepción", "excepciones"))
  if (usage.pdtpActivities > 0) parts.push(countOf(usage.pdtpActivities, "actividad del PDTP", "actividades del PDTP"))
  if (parts.length > 0) {
    const total = usage.positions + usage.overrides + usage.pdtpActivities
    return `${total === 1 ? "La usa" : "La usan"} ${joinList(parts)}.`
  }
  if (usage.readByPlatform) return "La plataforma lee este código para saber quién conduce u opera equipos."
  return null
}
