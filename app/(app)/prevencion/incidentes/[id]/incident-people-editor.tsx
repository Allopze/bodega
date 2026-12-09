"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { MetaBadge } from "@/components/states/state-badge"
import { useOperation } from "@/lib/hooks/use-operation"
import { incidentRelationshipLabel } from "@/lib/prevention/incidents"
import { isPersonSex, PERSON_SEX_LABELS } from "@/lib/person-sex"
import { savePreventionIncidentPeopleAction } from "../people-actions"
import {
  IncidentPeopleFields,
  newPersonDraft,
  personDraftsToPayload,
  validatePersonDrafts,
  type PersonDraft,
  type RosterWorker,
  type ThirdPartyRelationship,
} from "../reportar/incident-people-fields"

export interface IncidentPersonRow {
  id: string
  workerId: string | null
  displayLabel: string
  employerName: string
  sex: string | null
  relationshipType: string
}

function toDraft(person: IncidentPersonRow): PersonDraft {
  const base = newPersonDraft(person.employerName, person.workerId ? "worker" : "third")
  return {
    ...base,
    personId: person.id,
    workerId: person.workerId ?? "",
    name: person.displayLabel,
    sex: isPersonSex(person.sex) ? person.sex : "",
    relationship: (["employee", "contractor", "subcontractor", "visitor", "third_party"].includes(person.relationshipType) ? person.relationshipType : "contractor") as ThirdPartyRelationship,
  }
}

/**
 * Personas involucradas de la ficha (INC-05): la lista con su sexo y, mientras
 * el incidente no esté cerrado, agregar o corregir personas. El sexo faltante se
 * avisa aquí y en la bandeja («Sin sexo registrado»).
 */
export function IncidentPeopleEditor({ incidentId, people, roster, defaultEmployer, canEdit }: {
  incidentId: string
  people: IncidentPersonRow[]
  roster: RosterWorker[]
  defaultEmployer: string
  /** Quien puede corregir y el incidente sigue abierto. */
  canEdit: boolean
}) {
  const router = useRouter()
  const [editing, setEditing] = React.useState(false)
  const [drafts, setDrafts] = React.useState<PersonDraft[]>([])
  const [issue, setIssue] = React.useState<string | null>(null)
  const save = useOperation({ feedback: "toast" })
  const missingSex = people.filter((person) => !isPersonSex(person.sex)).length

  function startEditing() {
    setDrafts(people.map(toDraft))
    setIssue(null)
    setEditing(true)
  }

  function submit() {
    const problem = validatePersonDrafts(drafts)
    setIssue(problem)
    if (problem) return
    save.run(() => savePreventionIncidentPeopleAction({
      incidentId,
      people: personDraftsToPayload(drafts, { lostTime: false }).map(({ personId, workerId, displayLabel, employerName, sex, relationshipType }) => ({
        personId, workerId, displayLabel, employerName, sex, relationshipType,
      })),
    }), () => {
      setEditing(false)
      router.refresh()
    })
  }

  return (
    <div className="mt-3 space-y-3">
      {missingSex > 0 && (
        <Callout tone="warning">
          {missingSex === 1 ? "Una persona no tiene el sexo registrado" : `${missingSex} personas no tienen el sexo registrado`}.
          {canEdit ? " Regístralo antes de cerrar el incidente: los registros y las estadísticas de accidentes se llevan por sexo (arts. 73 y 74 del DS 44)." : ""}
        </Callout>
      )}
      {!editing && (people.length === 0
        ? <p className="text-sm text-[var(--color-text-subtle)]">No se registraron personas en el reporte inicial.</p>
        : (
          <ul className="space-y-2">
            {people.map((person) => (
              <li key={person.id} className="rounded-lg bg-[var(--color-surface-2)] p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{person.displayLabel}</p>
                  {isPersonSex(person.sex)
                    ? <span className="text-xs text-[var(--color-text-subtle)]">{PERSON_SEX_LABELS[person.sex]}</span>
                    : <MetaBadge meta={{ label: "Sin sexo registrado", variant: "warning" }} />}
                </div>
                <p className="text-xs text-[var(--color-text-subtle)]">{[person.employerName, incidentRelationshipLabel(person.relationshipType)].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
        ))}
      {editing && (
        <div className="space-y-3">
          <IncidentPeopleFields drafts={drafts} onChange={setDrafts} roster={roster} defaultEmployer={defaultEmployer} idPrefix={`edit-${incidentId}`} error={issue ?? save.message} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(false)} disabled={save.pending}>Cancelar</Button>
            <Button type="button" onClick={submit} loading={save.pending}>Guardar personas</Button>
          </div>
        </div>
      )}
      {canEdit && !editing && (
        <Button type="button" variant="secondary" size="sm" onClick={startEditing}>
          {people.length === 0 ? "Agregar personas" : "Agregar o corregir personas"}
        </Button>
      )}
    </div>
  )
}
