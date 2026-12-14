"use client"

import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { buildJsaStepsFromRisks } from "@/lib/prevention/permits"

/** Un peligro de la MIPER vigente de la faena, tal como lo entrega `listPermitRiskOptionsAction`. */
export interface RiskLinkOption {
  id: string
  rowNumber: number | null
  hazard: string
  risk: string | null
  level: string | null
  levelLabel: string | null
  controls: readonly string[]
}

function levelVariant(level: string | null): "danger" | "warning" | "default" {
  if (level === "intolerable" || level === "critical") return "danger"
  if (level === "important" || level === "high") return "warning"
  return "default"
}

/**
 * Selector con búsqueda de los peligros de la MIPER vigente de la faena (CTL-14).
 * Es multiselección: el primero que se marca es el peligro principal del permiso.
 *
 * No reutiliza `SubjectSelectField` de inspecciones: ése elige UN sujeto del
 * inventario en un `Select`, y aquí se eligen varios peligros de una lista larga
 * que hay que buscar. Sigue su mismo patrón (etiqueta, ayuda y aviso por faena
 * sin datos), con la lista con casillas del selector de cuadrilla del alta.
 */
export function RiskLinkPicker({ options, selected, onChange, loading, error, required }: {
  options: readonly RiskLinkOption[]
  /** Ids elegidos, en el orden en que se marcaron: el primero es el principal. */
  selected: readonly string[]
  onChange: (next: string[]) => void
  loading: boolean
  error: string | null
  required: boolean
}) {
  const [query, setQuery] = React.useState("")
  const needle = query.trim().toLocaleLowerCase("es-CL")
  const shown = needle
    ? options.filter((option) => `${option.hazard} ${option.risk ?? ""}`.toLocaleLowerCase("es-CL").includes(needle))
    : options

  function toggle(id: string, checked: boolean) {
    onChange(checked ? [...selected, id] : selected.filter((item) => item !== id))
  }

  return (
    <div className="space-y-2" role="group" aria-labelledby="risk-link-label">
      <div className="flex items-center justify-between">
        <span id="risk-link-label" className="text-sm font-medium">
          Peligros de la MIPER vigente{required && <span aria-hidden="true"> *</span>}
        </span>
        <span className="text-xs text-[var(--color-text-subtle)]">{selected.length} elegido(s)</span>
      </div>
      <p className="text-xs text-[var(--color-text-subtle)]">
        {required
          ? "Este tipo de permiso exige al menos un peligro. "
          : "Opcional para este tipo. "}
        El primero que marques es el peligro principal. El AST se precarga con un paso por cada peligro que tenga controles en la matriz; los demás los escribes tú en la ficha.
      </p>
      {loading ? (
        <p role="status" className="text-xs text-[var(--color-text-subtle)]">Cargando los peligros de la matriz…</p>
      ) : error ? (
        <p role="alert" className="text-xs text-[var(--color-danger-ink)]">{error}</p>
      ) : options.length === 0 ? (
        <p className="text-xs text-[var(--color-text-subtle)]">
          Esta faena no tiene una matriz MIPER vigente. Publícala en Prevención › Matriz de riesgos para poder vincular peligros.
        </p>
      ) : (
        <>
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar peligro o riesgo"
            aria-label="Buscar peligro de la MIPER"
          />
          <div className="max-h-56 overflow-y-auto rounded-md border border-[var(--color-border)]">
            {shown.length === 0 && <p className="px-3 py-2 text-xs text-[var(--color-text-subtle)]">Ningún peligro coincide con la búsqueda.</p>}
            {shown.map((option) => {
              const position = selected.indexOf(option.id)
              const preloads = buildJsaStepsFromRisks([option]).length > 0
              return (
                <div key={option.id} className="flex items-start gap-2 border-b border-[var(--color-border)] px-3 py-2 text-sm last:border-b-0">
                  <Checkbox
                    labelHidden
                    label={`Vincular el peligro ${option.hazard}`}
                    checked={position >= 0}
                    onChange={(event) => toggle(option.id, event.target.checked)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block">{option.hazard}</span>
                    {option.risk && <span className="block text-xs text-[var(--color-text-subtle)]">{option.risk}</span>}
                  </span>
                  {position === 0 && <MetaBadge meta={{ label: "Principal", variant: "info" }} />}
                  <MetaBadge meta={preloads ? { label: "Precarga el AST", variant: "success" } : { label: "Sin controles: AST a mano", variant: "warning" }} />
                  {option.levelLabel && <MetaBadge meta={{ label: option.levelLabel, variant: levelVariant(option.level) }} />}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
