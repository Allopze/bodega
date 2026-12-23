import { Callout } from "@/components/ui/callout"
import type { AccreditationChangeSet } from "@/lib/prevention/pdtp/accreditation-preview"

/**
 * La actividad en una frase y lo que falta contestar, junto a «Guardar»: en el
 * diálogo queda siempre a la vista. No es una región viva: se reescribe con cada
 * tecla y anunciarla sería ruido.
 */
export function ActivitySummary({ summary, missing }: { summary: string; missing: string[] }) {
  return (
    <div className="min-w-0 flex-1 basis-64 text-xs">
      <p className="font-medium text-[var(--color-text)]">{summary}</p>
      {missing.map((line) => <p key={line} className="text-[var(--color-text-muted)]">{line}</p>)}
    </div>
  )
}

/**
 * Las consecuencias de lo elegido, en palabras. Al editar suma «Qué cambiará»
 * (de qué a qué) cuando cambia la forma de acreditar, de medir o la meta.
 */
export function ActivityPreview({
  explanations,
  changes,
}: {
  explanations: string[]
  changes?: AccreditationChangeSet
}) {
  const hasChanges = Boolean(changes && (changes.changes.length > 0 || changes.notes.length > 0))
  if (explanations.length === 0 && !hasChanges) return null
  return (
    <div className="space-y-3">
      {explanations.length > 0 && (
        <Callout tone="info" role="none" title="Cómo va a funcionar">
          <ul className="list-disc space-y-1 pl-4 text-xs">
            {explanations.map((line) => <li key={line}>{line}</li>)}
          </ul>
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
