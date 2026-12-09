import type { ChecklistDefinition, StatusValue, ChecklistSection } from "@/lib/sst/types"
import { RESULTADO_LABELS } from "@/lib/sst/badges"
import type { SstResponse } from "@/db/schema/sst"
import type { ItemResponse } from "../checklist-section"

export type ResponseMap = Record<string, Record<string, ItemResponse>>

export function buildInitialResponseMap(responses: SstResponse[]): ResponseMap {
  const map: ResponseMap = {}
  for (const r of responses) {
    ;(map[r.seccionId] ??= {})[r.itemId] = {
      estado: r.estado as StatusValue ?? null,
      observacion: r.observacion ?? "",
      accionCorrectiva: r.accionCorrectiva ?? "",
    }
  }
  return map
}

export function getApplicableSections(
  definition: ChecklistDefinition,
  cargos: string[],
): ChecklistSection[] {
  return definition.sections.filter((sec) => {
    if (!sec.appliesWhen || sec.appliesWhen.length === 0) return true
    return cargos.some((c) => sec.appliesWhen!.includes(c))
  })
}


const EXTRA_RESULTADO_LABELS: Record<string, string> = {
  apto: "Apto",
  no_apto: "No apto",
  apto_restricciones: "Apto con restricciones",
}

/** Etiqueta legible del resultado final de un acta; nunca la clave técnica en minúscula. */
export function resultadoLabel(value: string): string {
  const known = RESULTADO_LABELS[value] ?? EXTRA_RESULTADO_LABELS[value]
  if (known) return known
  const spaced = value.replace(/[_-]+/g, " ").trim()
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : value
}
