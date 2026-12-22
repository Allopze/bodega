import { Callout } from "@/components/ui/callout"
import type { AccreditationChangeSet } from "@/lib/prevention/pdtp/accreditation-preview"

/**
 * El resumen al pie, junto a los botones: la actividad en una frase, lo que
 * falta contestar y las consecuencias de lo elegido. Al editar suma «Qué
 * cambiará» (de qué a qué) cuando cambia la forma de acreditar, de medir o la
 * meta.
 *
 * No es una región viva: se reescribe con cada tecla y anunciarla sería ruido.
 */
export function ActivityPreview({
  summary,
  missing,
  explanations,
  changes,
}: {
  summary: string
  missing: string[]
  explanations: string[]
  changes?: AccreditationChangeSet
}) {
  const hasChanges = Boolean(changes && (changes.changes.length > 0 || changes.notes.length > 0))
  return (
    <div className="space-y-3">
      {(summary || missing.length > 0 || explanations.length > 0) && (
        <Callout tone="info" role="none" title="Resumen">
          {summary && <p className="font-medium">{summary}</p>}
          {missing.map((line) => <p key={line} className="mt-1">{line}</p>)}
          {explanations.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
              {explanations.map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}
        </Callout>
      )}
      {hasChanges && changes && (
        <Callout tone="warning" role="none" title="Qué cambiará al guardar">
          {changes.changes.length > 0 && (
            <ul className="list-disc space-y-1 pl-4">
              {changes.changes.map((change) => (
                <li key={change.label}>
                  <span className="font-medium">{change.label}:</span> de {change.before} a {change.after}.
                </li>
              ))}
            </ul>
          )}
          {changes.notes.map((note) => <p key={note} className="mt-2">{note}</p>)}
          <p className="mt-2 text-xs">Las ejecuciones ya registradas no se modifican.</p>
        </Callout>
      )}
    </div>
  )
}
