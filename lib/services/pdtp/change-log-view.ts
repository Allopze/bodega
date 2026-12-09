/**
 * Vista del control de cambios del programa (PRG-26).
 *
 * El registro mezclaba dos cosas: las **modificaciones del programa** (art. 8
 * DS 44: versiones, aprobaciones, actividades, objetivos, cierres) y los
 * **eventos operativos** que el trabajo diario va dejando («Trabajo reportado»,
 * «Obligación preventiva generada…»), que en un programa activo son cientos y
 * esconden lo primero. Aquí se separan y se agrupan los consecutivos iguales.
 *
 * Puro: sin BD.
 */

/** Prefijos de `pdtp_change_log.section` que son operación diaria, no cambios del programa. */
const OPERATIONAL_SECTION_PREFIXES = new Set([
  "execution",
  "obligation",
  "scheduled_instance",
  "deviation",
])

export function isPdtpOperationalChangeSection(section: string): boolean {
  return OPERATIONAL_SECTION_PREFIXES.has(section.split(":", 1)[0] ?? "")
}

export type PdtpChangeLogViewEntry = {
  id: string
  section: string
  note: string | null
  changedAt: string
}

export type PdtpChangeLogGroup<T extends PdtpChangeLogViewEntry = PdtpChangeLogViewEntry> = {
  /** La entrada más reciente del grupo (el registro llega de más nueva a más antigua). */
  entry: T
  /** Cuántas entradas consecutivas iguales se agruparon (1 = ninguna). */
  count: number
  /** Fecha de la más antigua del grupo, para decir «entre X y Y». */
  oldestChangedAt: string
}

/**
 * Agrupa entradas CONSECUTIVAS con la misma categoría y el mismo texto. Dos
 * entradas iguales separadas por otra distinta no se funden: el orden cuenta.
 */
export function groupConsecutiveChangeLog<T extends PdtpChangeLogViewEntry>(entries: readonly T[]): PdtpChangeLogGroup<T>[] {
  const groups: PdtpChangeLogGroup<T>[] = []
  for (const entry of entries) {
    const last = groups[groups.length - 1]
    const sameKind = last
      && (last.entry.section.split(":", 1)[0] ?? "") === (entry.section.split(":", 1)[0] ?? "")
      && (last.entry.note ?? "") === (entry.note ?? "")
    if (last && sameKind) {
      last.count += 1
      last.oldestChangedAt = entry.changedAt
    } else {
      groups.push({ entry, count: 1, oldestChangedAt: entry.changedAt })
    }
  }
  return groups
}

/** Aplica el filtro «Ver también eventos operativos» y agrupa. */
export function buildPdtpChangeLogView<T extends PdtpChangeLogViewEntry>(
  entries: readonly T[],
  options: { includeOperational: boolean },
): { groups: PdtpChangeLogGroup<T>[]; hiddenOperational: number } {
  const operational = entries.filter((entry) => isPdtpOperationalChangeSection(entry.section))
  const visible = options.includeOperational ? entries : entries.filter((entry) => !isPdtpOperationalChangeSection(entry.section))
  return { groups: groupConsecutiveChangeLog(visible), hiddenOperational: options.includeOperational ? 0 : operational.length }
}
