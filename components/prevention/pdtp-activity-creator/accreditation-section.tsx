"use client"

import * as React from "react"
import { Callout } from "@/components/ui/callout"
import { ChoiceCardGroup } from "@/components/ui/choice-card-group"
import { Field } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PdtpActivityLinksPanel } from "@/components/prevention/pdtp-links/activity-links-panel"
import { PdtpInstrumentPicker } from "@/components/prevention/pdtp-links/instrument-picker"
import type { PdtpInstrumentSummary } from "@/lib/services/pdtp/instrument-links-contract"
import {
  instrumentCreateLink,
  instrumentNoun,
  type AccreditationChoiceOption,
  type AccreditationErrors,
  type PdtpAccreditationChoice,
} from "@/lib/prevention/pdtp/accreditation-preview"
import type { CreatorConnectorOption, CreatorWorksiteOption } from "./types"

export type AccreditationValue = {
  choice: PdtpAccreditationChoice
  /** Clave del evento propio del destino (sin el conector). */
  eventKey: string
  instrument: PdtpInstrumentSummary | null
  /** `""` = todas las faenas. */
  linkScope: string
}

const ALL_WORKSITES = "all"

type InstrumentPickerProps = React.ComponentProps<typeof PdtpInstrumentPicker>

/**
 * El selector de instrumentos es un conjunto de botones y no recibe
 * `aria-invalid` ni `aria-describedby`. `Field` se los inyecta al control único
 * que envuelve (ayuda y mensaje de error enlazados); este envoltorio los
 * traslada al botón que abre la lista (`id`), que es el control que la persona
 * debe encontrar y corregir.
 */
function InstrumentPickerControl({
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  // `Field` también inyecta `aria-labelledby`: la etiqueta no debe renombrar el botón.
  "aria-labelledby": _labelledBy,
  ...picker
}: InstrumentPickerProps & { "aria-describedby"?: string; "aria-invalid"?: boolean | "true" | "false"; "aria-labelledby"?: string }) {
  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const { id } = picker
  const isInvalid = invalid === true || invalid === "true"
  React.useEffect(() => {
    // El botón se vuelve a montar al elegir o quitar el instrumento: se reaplica en cada render.
    const control = id ? wrapperRef.current?.querySelector<HTMLElement>(`[id="${id}"]`) : null
    if (!control) return
    if (isInvalid) control.setAttribute("aria-invalid", "true")
    else control.removeAttribute("aria-invalid")
    if (describedBy) control.setAttribute("aria-describedby", describedBy)
    else control.removeAttribute("aria-describedby")
  })
  return (
    <div ref={wrapperRef}>
      <PdtpInstrumentPicker {...picker} />
    </div>
  )
}

/**
 * «¿Cómo se acredita?»: qué hecho del sistema demuestra que la actividad se
 * cumplió. Las opciones salen de lo que el submódulo destino declara
 * (instrumentos y eventos propios); la constancia siempre está. Muestra sólo lo
 * imprescindible: el alcance del vínculo va en «Más opciones».
 */
export function AccreditationSection({
  editing,
  connector,
  options,
  value,
  onChange,
  worksites,
  canLinkAllWorksites,
  notices,
  errors,
  returnTo,
  activityId,
  savedConnector,
  savedWasInstrument,
  onLinksChanged,
  sectionRef,
}: {
  editing: boolean
  connector: CreatorConnectorOption
  options: AccreditationChoiceOption[]
  value: AccreditationValue
  onChange: (patch: Partial<AccreditationValue>) => void
  worksites: CreatorWorksiteOption[]
  canLinkAllWorksites: boolean
  notices: string[]
  errors: AccreditationErrors
  /** Ruta a la que vuelve quien crea el instrumento en otro submódulo. */
  returnTo: string | null
  /** Al editar: la actividad cuyos vínculos se administran en el panel. */
  activityId?: string
  /** Al editar: el destino ya guardado; los vínculos de la actividad pertenecen a él. */
  savedConnector?: CreatorConnectorOption
  /** Al editar: la actividad ya se acredita con instrumentos (puede tener vínculos). */
  savedWasInstrument?: boolean
  onLinksChanged: () => void
  sectionRef?: React.Ref<HTMLElement>
}) {
  const headingId = React.useId()
  const kinds = connector.instrumentKinds ?? []
  const noun = instrumentNoun(kinds)
  const create = instrumentCreateLink(connector.key, returnTo)
  const scopeWorksite = worksites.find((worksite) => worksite.id === value.linkScope)
  const scopeSummary = scopeWorksite ? scopeWorksite.name : "Todas las faenas"
  const onlyOption = options.length === 1 ? options[0]! : null
  const showScope = value.choice === "link_now" && worksites.length > 1

  return (
    <section ref={sectionRef} aria-labelledby={headingId} className="space-y-4 rounded-lg border border-[var(--color-border)] p-3">
      <div>
        <h4 id={headingId} className="text-sm font-semibold text-[var(--color-text)]">¿Cómo se acredita?</h4>
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">Qué hecho del sistema demuestra que la actividad se cumplió.</p>
      </div>

      {notices.length > 0 && (
        <Callout tone="warning" className="space-y-1 text-xs">
          {notices.map((notice) => <p key={notice}>{notice}</p>)}
        </Callout>
      )}

      {onlyOption ? (
        <p className="text-sm text-[var(--color-text)]">
          En {connector.label} la actividad se acredita con una constancia: quien ejecuta registra lo realizado y su evidencia.
        </p>
      ) : (
        <ChoiceCardGroup
          aria-labelledby={headingId}
          options={options.map((option) => ({ value: option.value, title: option.title, description: option.description }))}
          value={value.choice}
          onChange={(choice) => onChange({ choice })}
          className="sm:grid-cols-2"
        />
      )}

      {value.choice === "link_now" && (
        <div className="space-y-3">
          {/* Sin `htmlFor`: el selector es un conjunto de botones (Elegir, Cambiar, Quitar) y la etiqueta no debe renombrar a ninguno. */}
          <Field
            label={`${noun.charAt(0).toLocaleUpperCase("es-CL")}${noun.slice(1)}`}
            required
            error={errors.instrument}
            helper="Si todavía no existe, déjalo para después con «Vincular más adelante»."
          >
            <InstrumentPickerControl
              id="creator-instrument"
              connectorKey={connector.key}
              kinds={kinds}
              value={value.instrument}
              onChange={(instrument) => onChange({ instrument })}
              worksiteId={value.linkScope || null}
              createHref={create?.href ?? null}
              createLabel={create?.label}
            />
          </Field>
          {showScope && (
            <details className="rounded-lg border border-[var(--color-border)] px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium text-[var(--color-text)]">
                Más opciones
                <span className="ml-2 text-xs font-normal text-[var(--color-text-muted)]">Alcance: {scopeSummary}</span>
              </summary>
              <div className="mt-3">
                <Field
                  label="Alcance del vínculo"
                  htmlFor="creator-link-scope"
                  helper={canLinkAllWorksites ? "El instrumento acredita en todas las faenas del programa o sólo en una." : "Tu cuenta sólo puede vincular faenas puntuales."}
                >
                  <Select value={value.linkScope || ALL_WORKSITES} onValueChange={(next) => onChange({ linkScope: next === ALL_WORKSITES ? "" : next })}>
                    <SelectTrigger id="creator-link-scope"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_WORKSITES} disabled={!canLinkAllWorksites}>Todas las faenas</SelectItem>
                      {worksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </details>
          )}
        </div>
      )}

      {value.choice === "native_event" && (
        <Field
          label="Evento"
          htmlFor="creator-completion-event"
          required
          error={errors.event}
          helper={`Cuando ocurre en ${connector.label}, la actividad queda acreditada sin elegir un instrumento.`}
        >
          <Select value={value.eventKey} onValueChange={(eventKey) => onChange({ eventKey })}>
            <SelectTrigger id="creator-completion-event"><SelectValue placeholder="Elige el evento" /></SelectTrigger>
            <SelectContent>
              {(connector.completionEvents ?? connector.supportedEvents).map((event) => <SelectItem key={event.key} value={event.key}>{event.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      )}

      {editing && value.choice === "instrument" && activityId && savedConnector && (
        <div className="space-y-3">
          {connector.key !== savedConnector.key && (
            <Callout tone={savedWasInstrument ? "warning" : "info"} className="text-xs">
              {savedWasInstrument
                ? `Cambiaste el submódulo a ${connector.label}. Los instrumentos vinculados hoy son de ${savedConnector.label}: desvincúlalos antes de guardar el cambio.`
                : `Cambiaste el submódulo a ${connector.label}. Guarda la actividad para vincular sus instrumentos.`}
            </Callout>
          )}
          {(connector.key === savedConnector.key || savedWasInstrument) && (
            <PdtpActivityLinksPanel
              activityId={activityId}
              connectorKey={savedConnector.key}
              kinds={savedConnector.instrumentKinds ?? []}
              programWorksites={worksites}
              canManage={savedConnector.canConfigure !== false}
              manageHint={savedConnector.canConfigure !== false ? null : `Pídeselo a quien administra ${savedConnector.label}.`}
              onChanged={onLinksChanged}
            />
          )}
        </div>
      )}
    </section>
  )
}
