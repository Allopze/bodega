import { MANT_EQUIPMENT_FEATURES, type MantEquipmentFeature } from "@/lib/mantencion/features"
import type { MantScheduleSnapshot } from "@/lib/mantencion/types"

/**
 * Las características que usa alguna condición de la pauta publicada (matrices de pautas, 2026-12), en el orden del catálogo.
 * La ficha sólo ofrece esas casillas: una característica que ninguna condición mira no cambia qué puntos aplican.
 * Es un módulo sin «use client» a propósito: lo llama la página del servidor y también el formulario.
 */
export function featuresUsedBy(snapshot: Pick<MantScheduleSnapshot, "groups">): MantEquipmentFeature[] {
  const used = new Set<string>()
  for (const group of snapshot.groups) {
    for (const item of group.items) for (const feature of item.requires ?? []) used.add(feature)
  }
  return MANT_EQUIPMENT_FEATURES.filter((feature) => used.has(feature))
}
