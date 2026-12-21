import { Callout } from "@/components/ui/callout"
import type { AccreditationChangeSet } from "@/lib/prevention/pdtp/accreditation-preview"

/**
 * Vista previa en lenguaje natural de lo que la actividad hará: cuándo se
 * genera, cómo se acredita y cómo se mide. Al editar suma «Qué cambiará» (de
 * qué a qué) cuando cambia la forma de acreditar, de medir o la meta.
 *
 * No es una región viva: se reescribe con cada tecla y anunciarla sería ruido.
 */
export function ActivityPreview({
  schedule,
  accreditation,
  measurement,
  changes,
}: {
  schedule: string
  accreditation: string
  measurement: string
  changes?: AccreditationChangeSet
}) {
  const hasChanges = Boolean(changes && (changes.changes.length > 0 || changes.notes.length > 0))
  return (
    <div className="space-y-3">
      <Callout tone="info" role="none" title="Vista previa">
        <ul className="list-disc space-y-1 pl-4">
          <li>{schedule}</li>
          <li>{accreditation}</li>
          <li>{measurement}</li>
        </ul>
      </Callout>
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
