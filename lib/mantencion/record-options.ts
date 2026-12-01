import type { MantRecordKind } from "./types"

export type RecordOption = { kind: MantRecordKind; disabled: boolean }

/**
 * Qué registros ofrece la OT: correctiva si pide reparación, preventiva si pide
 * mantención (las dos si no dice). La preventiva exige pauta; si es lo único que
 * pide y el equipo no la tiene, igual se ofrece la correctiva.
 *
 * Es la misma regla para la ficha web de la OT y para la app del mecánico: vive
 * aquí, sin dependencias de UI, para que las dos la compartan.
 */
export function recordOptions(input: { repair: boolean; maintenance: boolean; hasSchedule: boolean }): RecordOption[] {
  const kinds: MantRecordKind[] = []
  if (input.repair || !input.maintenance) kinds.push("C")
  if (input.maintenance || !input.repair) kinds.push("P")
  const options = kinds.map((kind) => ({ kind, disabled: kind === "P" && !input.hasSchedule }))
  return options.every((option) => option.disabled) ? [{ kind: "C", disabled: false }, ...options] : options
}
