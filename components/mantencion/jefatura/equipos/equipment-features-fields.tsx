import * as React from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { MANT_EQUIPMENT_FEATURE_GROUPS, MANT_EQUIPMENT_FEATURE_LABELS, type MantEquipmentFeature } from "@/lib/mantencion/features"

/**
 * Casillas de las características en formularios de mantención (matrices de pautas, 2026-12), agrupadas como el catálogo. Lo usan la
 * ficha del equipo («Editar plan de mantención») y la condición de un punto en el editor de pautas: cada una pone su `legend` y su
 * `help`. Sólo muestra las que usa alguna condición (`shown`); las demás se conservan tal como están en `checked`. Las casillas
 * llevan el nombre `features`.
 */
export function EquipmentFeatureFields({ shown, checked, onToggle, error, legend = "Características del equipo", help }: {
  shown: readonly MantEquipmentFeature[]
  checked: readonly MantEquipmentFeature[]
  onToggle: (feature: MantEquipmentFeature, on: boolean) => void
  error?: string
  /** Título del grupo de casillas. */
  legend?: string
  /** Texto de ayuda bajo el título. */
  help?: string
}) {
  const legendId = React.useId()
  const helpId = React.useId()
  const groups = MANT_EQUIPMENT_FEATURE_GROUPS
    .map((group) => ({ ...group, features: group.features.filter((feature) => shown.includes(feature)) }))
    .filter((group) => group.features.length > 0)
  return (
    <fieldset aria-describedby={helpId} className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--color-border)] p-4">
      <legend id={legendId} className="px-1 text-sm font-medium text-[var(--color-text)]">{legend}</legend>
      <p id={helpId} className="text-sm text-[var(--color-text-muted)]">
        {help ?? "Solo aparecen las que usa la pauta de este equipo. Marca las que tiene: un punto que pide alguna de ellas aplica al equipo."}
      </p>
      {groups.map((group) => {
        const headingId = `${legendId}-${group.name.replace(/\s+/g, "-").toLowerCase()}`
        return (
          <div key={group.name} role="group" aria-labelledby={headingId} className="flex flex-col gap-2">
            <span id={headingId} className="text-eyebrow">{group.name}</span>
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {group.features.map((feature) => (
                <Checkbox
                  key={feature}
                  name="features"
                  value={feature}
                  label={MANT_EQUIPMENT_FEATURE_LABELS[feature]}
                  checked={checked.includes(feature)}
                  onChange={(event) => onToggle(feature, event.target.checked)}
                />
              ))}
            </div>
          </div>
        )
      })}
      {error ? <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{error}</p> : null}
    </fieldset>
  )
}
