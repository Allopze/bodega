"use client"

import { Plus, Trash } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PERSON_SEX_VALUES, PERSON_SEX_LABELS, isPersonSex, type PersonSex } from "@/lib/person-sex"
import { cn } from "@/lib/utils"
import type { QueuedPerson } from "./offline-incident-queue"

/** Persona del padrón tal como la ofrece el selector (viene de `listIncidentRoster`). */
export interface RosterWorker {
  id: string
  worksiteId: string
  name: string
  rut: string | null
  sex: string | null
  position: string | null
}

export type ThirdPartyRelationship = "employee" | "contractor" | "subcontractor" | "visitor" | "third_party"

const THIRD_PARTY_LABELS: Record<ThirdPartyRelationship, string> = {
  employee: "Persona trabajadora propia, sin vínculo al padrón",
  contractor: "Contratista",
  subcontractor: "Subcontratista",
  visitor: "Visita",
  third_party: "Otro tercero",
}

/** Una persona en edición: del padrón (`mode: "worker"`) o un tercero. */
export interface PersonDraft {
  key: string
  /** Sólo al corregir una persona ya registrada en la ficha. */
  personId?: string
  mode: "worker" | "third"
  workerId: string
  name: string
  employer: string
  sex: PersonSex | ""
  relationship: ThirdPartyRelationship
}

let draftCounter = 0

export function newPersonDraft(employer = "", mode: PersonDraft["mode"] = "worker"): PersonDraft {
  draftCounter += 1
  return { key: `person-${draftCounter}`, mode, workerId: "", name: "", employer, sex: "", relationship: "contractor" }
}

/**
 * Qué falta en cada persona. El sexo es obligatorio al reportar (F75): el registro de accidentes lo exige
 * (art. 73 DS 44) y el cierre del caso lo comprueba, así que pedirlo recién al final dejaba el caso bloqueado
 * sin que quien reportó lo supiera. Quien viene del padrón lo trae copiado; si el padrón no lo tiene, o es un
 * tercero, se declara aquí. El servidor no lo exige (los datos anteriores siguen válidos).
 */
export function validatePersonDrafts(drafts: PersonDraft[]): string | null {
  for (const [index, draft] of drafts.entries()) {
    const label = `Persona ${index + 1}`
    if (draft.mode === "worker" && !draft.workerId) return `${label}: elige a la persona del padrón o cámbiala a «Tercero».`
    if (draft.name.trim().length < 2) return `${label}: indica el nombre.`
    if (draft.employer.trim().length < 2) return `${label}: indica la empresa.`
    // Una persona ya registrada puede seguir sin sexo (datos anteriores a INC-05): no bloquea corregir a las demás.
    if (!draft.sex && !draft.personId) return `${label}: indica el sexo (registro de accidentes, art. 73 DS 44).`
  }
  return null
}

/** Lo que entiende el servidor (y la cola sin conexión). */
export function personDraftsToPayload(drafts: PersonDraft[], opts: { lostTime: boolean }): QueuedPerson[] {
  return drafts.map((draft) => ({
    ...(draft.personId ? { personId: draft.personId } : {}),
    ...(draft.workerId && draft.mode === "worker" ? { workerId: draft.workerId } : {}),
    displayLabel: draft.name.trim(),
    employerName: draft.employer.trim(),
    ...(draft.sex ? { sex: draft.sex } : {}),
    relationshipType: draft.mode === "worker" ? "employee" : draft.relationship,
    absenceAtLeastNormalShift: opts.lostTime,
    absenceDays: 0,
    chargeDays: 0,
  }))
}

const NONE = "none"

interface Props {
  drafts: PersonDraft[]
  onChange: (next: PersonDraft[]) => void
  /** Dotación de la faena del incidente. */
  roster: RosterWorker[]
  /** Empresa que se propone al elegir a alguien del padrón. */
  defaultEmployer: string
  idPrefix: string
  /** Mensaje de validación del envío, si lo hay. */
  error?: string | null
}

/**
 * Personas involucradas de un incidente (INC-05): una tarjeta por persona, del
 * padrón de la faena (copia nombre, sexo y cargo) o un tercero (nombre, empresa
 * y sexo obligatorio). Sirve al reporte, a la cola sin conexión, a la
 * conversión del buzón y a la ficha.
 */
export function IncidentPeopleFields({ drafts, onChange, roster, defaultEmployer, idPrefix, error }: Props) {
  const rosterById = new Map(roster.map((worker) => [worker.id, worker]))
  const options = roster.map((worker) => ({
    value: worker.id,
    label: worker.name,
    hint: [worker.rut, worker.position].filter(Boolean).join(" · ") || undefined,
  }))

  function update(key: string, patch: Partial<PersonDraft>) {
    onChange(drafts.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)))
  }

  function pickWorker(key: string, workerId: string) {
    const worker = rosterById.get(workerId)
    if (!worker) return update(key, { workerId: "", name: "", sex: "" })
    update(key, {
      workerId,
      name: worker.name,
      sex: isPersonSex(worker.sex) ? worker.sex : "",
      employer: drafts.find((draft) => draft.key === key)?.employer || defaultEmployer,
    })
  }

  return (
    <div className="space-y-3">
      {drafts.length === 0 && <p className="text-sm text-[var(--color-text-subtle)]">Sin personas registradas. Agrega a quien resultó involucrada o involucrado.</p>}
      {drafts.map((draft, index) => {
        const id = `${idPrefix}-${draft.key}`
        const worker = draft.workerId ? rosterById.get(draft.workerId) : undefined
        const rawSex = worker?.sex
        const padronSex = isPersonSex(rawSex) ? rawSex : null
        return (
          <fieldset key={draft.key} className="rounded-lg border border-[var(--color-border)] p-3">
            <legend className="px-1 text-sm font-medium">Persona {index + 1}</legend>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Origen" htmlFor={`${id}-mode`}>
                <Select
                  value={draft.mode}
                  onValueChange={(value) => update(draft.key, value === "worker"
                    ? { mode: "worker", workerId: "", name: "", sex: "" }
                    : { mode: "third", workerId: "", name: "", sex: "" })}
                >
                  <SelectTrigger id={`${id}-mode`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="worker">Persona del padrón de la faena</SelectItem>
                    <SelectItem value="third">Tercero (contratista, visita u otro)</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {draft.mode === "worker" ? (
                <Field label="Persona del padrón" htmlFor={`${id}-worker`} required helper={worker ? [worker.rut, worker.position].filter(Boolean).join(" · ") || undefined : "Busca por nombre, RUT o cargo."}>
                  <Combobox id={`${id}-worker`} options={options} value={draft.workerId} onChange={(value) => pickWorker(draft.key, value)} placeholder="Buscar en la dotación" aria-label={`Persona ${index + 1} del padrón`} />
                </Field>
              ) : (
                <Field label="Nombre" htmlFor={`${id}-name`} required>
                  <Input id={`${id}-name`} value={draft.name} onChange={(event) => update(draft.key, { name: event.target.value })} maxLength={120} placeholder="Nombre o referencia" />
                </Field>
              )}
              <Field label="Empresa" htmlFor={`${id}-employer`} required>
                <Input id={`${id}-employer`} value={draft.employer} onChange={(event) => update(draft.key, { employer: event.target.value })} maxLength={300} />
              </Field>
              {draft.mode === "third" && (
                <Field label="Relación" htmlFor={`${id}-relationship`}>
                  <Select value={draft.relationship} onValueChange={(value) => update(draft.key, { relationship: value as ThirdPartyRelationship })}>
                    <SelectTrigger id={`${id}-relationship`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(Object.keys(THIRD_PARTY_LABELS) as ThirdPartyRelationship[]).map((value) => <SelectItem key={value} value={value}>{THIRD_PARTY_LABELS[value]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              <Field
                label="Sexo"
                htmlFor={`${id}-sex`}
                required={!draft.personId && !padronSex}
                helper={padronSex ? "Copiado del padrón." : draft.mode === "worker" && draft.workerId ? "El padrón no lo tiene: elígelo aquí. El registro de accidentes (art. 73 DS 44) lo exige para cerrar el caso." : undefined}
              >
                {padronSex ? (
                  <Input id={`${id}-sex`} value={PERSON_SEX_LABELS[padronSex]} readOnly />
                ) : (
                  <Select value={draft.sex || NONE} onValueChange={(value) => update(draft.key, { sex: value === NONE ? "" : (value as PersonSex) })}>
                    <SelectTrigger id={`${id}-sex`}><SelectValue placeholder={draft.personId ? "Sin registrar" : "Selecciona el sexo"} /></SelectTrigger>
                    <SelectContent>
                      {/* Una persona ya registrada sin sexo (datos anteriores) puede seguir así; una nueva lo declara. */}
                      <SelectItem value={NONE} disabled={!draft.personId}>{draft.personId ? "Sin registrar" : "Selecciona el sexo"}</SelectItem>
                      {PERSON_SEX_VALUES.map((value) => <SelectItem key={value} value={value}>{PERSON_SEX_LABELS[value]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            </div>
            <div className={cn("mt-3 flex justify-end")}>
              <Button type="button" variant="ghost-danger" size="sm" onClick={() => onChange(drafts.filter((item) => item.key !== draft.key))}>
                <Trash className="size-4" aria-hidden /> Quitar a la persona {index + 1}
              </Button>
            </div>
          </fieldset>
        )
      })}
      {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
      <Button type="button" variant="secondary" size="sm" onClick={() => onChange([...drafts, newPersonDraft(defaultEmployer, roster.length > 0 ? "worker" : "third")])}>
        <Plus className="size-4" aria-hidden /> Agregar persona
      </Button>
    </div>
  )
}
