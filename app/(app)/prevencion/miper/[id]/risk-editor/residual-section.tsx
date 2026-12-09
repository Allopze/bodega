"use client"

import { useState } from "react"
import { RiskClassificationBadge } from "@/components/prevention/risk-classification-badge"
import { Button } from "@/components/ui/button"
import { ChoiceCardGroup } from "@/components/ui/choice-card-group"
import { requiresResidual, residualOf, type MiperEntryView } from "@/lib/prevention/miper/entry-extras"
import { CONSEQUENCE_LEVELS, isScaleValue, MIPER_METHODOLOGY_CITATION, PROBABILITY_LEVELS, type MiperScaleValue } from "@/lib/prevention/miper/methodology"
import type { MiperEntryValues } from "@/lib/validation/prevention-module/miper"
import type { StepProps } from "./types"

const probabilityOptions = PROBABILITY_LEVELS.map((level) => ({ value: level.value, title: `${level.value} · ${level.label}` }))
const consequenceOptions = CONSEQUENCE_LEVELS.map((level) => ({ value: level.value, title: `${level.value} · ${level.label}` }))

/**
 * Riesgo residual (RIE-04, arts. 9 y 12 DS 44): la probabilidad y la consecuencia que
 * quedan DESPUÉS de las medidas, con la misma metodología que el riesgo inicial. Obligatorio
 * para Importante e Intolerable (la completitud lo exige al enviar a revisión).
 *
 * Las dos escalas se guardan juntas: mientras falta una, lo elegido queda en el formulario
 * y no viaja al servidor (un residual a medias no se guarda).
 */
export function ResidualSection({ entry: snapshotEntry, editable, autosave, issues }: StepProps) {
  const entry = snapshotEntry as MiperEntryView
  const [local, setLocal] = useState<{ p?: MiperScaleValue | null; c?: MiperScaleValue | null }>({})
  const saved = { p: isScaleValue(entry.residualProbability) ? entry.residualProbability : null, c: isScaleValue(entry.residualConsequence) ? entry.residualConsequence : null }
  const p = local.p !== undefined ? local.p : saved.p
  const c = local.c !== undefined ? local.c : saved.c
  const result = residualOf(p, c)
  const required = requiresResidual(entry.classification)
  const messages = [...new Set(issues.filter((issue) => issue.field === "residual").map((issue) => issue.message))]
  const error = autosave.fieldError(entry.id, "residualProbability") ?? autosave.fieldError(entry.id, "residualConsequence")

  const send = async (nextP: MiperScaleValue | null, nextC: MiperScaleValue | null) => {
    const ok = await autosave.commit(entry, { residualProbability: nextP, residualConsequence: nextC } as MiperEntryValues)
    // Si el servidor lo rechazó, el editor ya revirtió la fila: lo elegido aquí no debe seguir a la vista.
    if (!ok) setLocal({})
  }
  const choose = (patch: { p?: MiperScaleValue; c?: MiperScaleValue }) => {
    const nextP = patch.p ?? p
    const nextC = patch.c ?? c
    setLocal({ p: nextP, c: nextC })
    if (nextP !== null && nextC !== null) void send(nextP, nextC)
  }
  const clear = () => { setLocal({ p: null, c: null }); void send(null, null) }

  if (!editable && !result) {
    return (
      <section aria-labelledby={`${entry.id}-h-residual`} className="space-y-2">
        <h3 id={`${entry.id}-h-residual`} className="text-sm font-semibold">Riesgo residual</h3>
        <p className="text-sm text-[var(--color-text-subtle)]">Aún no se registra el efecto de las medidas sobre este riesgo.</p>
      </section>
    )
  }
  return (
    <section aria-labelledby={`${entry.id}-h-residual`} className="space-y-3">
      <div className="space-y-1">
        <h3 id={`${entry.id}-h-residual`} className="text-sm font-semibold">Riesgo residual{required ? " (obligatorio)" : ""}</h3>
        <p className="text-sm text-[var(--color-text-subtle)]">
          Probabilidad y consecuencia que quedan después de aplicar las medidas. {MIPER_METHODOLOGY_CITATION}.
          {required ? " Un riesgo Importante o Intolerable lo exige para enviarse a revisión." : " En un riesgo Tolerable o Moderado es opcional."}
        </p>
      </div>
      {messages.length > 0 && <ul className="space-y-1 rounded-lg bg-[var(--color-warning-tint)] p-3 text-sm text-[var(--color-warning-ink)]">{messages.map((message) => <li key={message}>{message}</li>)}</ul>}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-sm font-medium">Probabilidad residual</p>
          <ChoiceCardGroup label="Probabilidad residual" options={probabilityOptions} value={p} disabled={!editable} onChange={(value) => choose({ p: value })} />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Consecuencia residual</p>
          <ChoiceCardGroup label="Consecuencia residual" options={consequenceOptions} value={c} disabled={!editable} onChange={(value) => choose({ c: value })} />
        </div>
      </div>
      <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-[var(--color-text-subtle)]">Riesgo residual:</span>
        {result ? <RiskClassificationBadge classification={result.classification} magnitude={result.magnitude} /> : <span>{p !== null || c !== null ? "Elige también la otra escala para calcularlo." : "Sin registrar."}</span>}
        {editable && (saved.p !== null || p !== null || c !== null) && <Button size="sm" variant="ghost" onClick={clear}>Quitar riesgo residual</Button>}
      </div>
      {error && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{error}</p>}
    </section>
  )
}
