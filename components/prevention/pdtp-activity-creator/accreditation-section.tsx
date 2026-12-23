"use client"

import * as React from "react"
import { Callout } from "@/components/ui/callout"
import { ChoiceCardGroup } from "@/components/ui/choice-card-group"
import { Field } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PdtpActivityLinksPanel } from "@/components/prevention/pdtp-links/activity-links-panel"
import { PdtpInstrumentPicker } from "@/components/prevention/pdtp-links/instrument-picker"
import {
  instrumentCreateLink,
  instrumentNoun,
  withDefiniteArticle,
} from "@/lib/prevention/pdtp/accreditation-preview"
import { ACCREDITATION_CHOICE_TITLES } from "@/lib/prevention/pdtp/creator-copy"
import type { AccreditationDetailsProps, AccreditationSectionProps } from "./types"

export type { AccreditationValue } from "./types"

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
 * Si lo que demuestra la actividad ya existe (el curso, la plantilla, el plan…)
 * o, en un destino sin nada que elegir, cómo queda registrado. Las opciones
 * salen de lo que el submódulo destino declara; la constancia siempre está. El
 * alcance por faena va en `AccreditationDetails`.
 */
export function AccreditationSection({
  editing,
  connector,
  options,
  value,
  onChange,
  worksites,
  notices,
  errors,
  returnTo,
  programYear,
  activityId,
  savedConnector,
  savedWasInstrument,
  onLinksChanged,
  sectionRef,
}: AccreditationSectionProps) {
  const headingId = React.useId()
  const kinds = connector.instrumentKinds ?? []
  const noun = instrumentNoun(kinds)
  const create = instrumentCreateLink(connector.key, returnTo, programYear)
  const onlyOption = options.length === 1 ? options[0]! : null
  // Con clases de instrumento mezcladas no hay un sustantivo único: se pregunta lo general.
  const question = !editing && kinds.length > 0 && noun !== "instrumento"
    ? `¿Ya existe ${withDefiniteArticle(noun)}?`
    : "¿Cómo queda registrado?"
  const capitalizedNoun = `${noun.charAt(0).toLocaleUpperCase("es-CL")}${noun.slice(1)}`

  return (
    <section ref={sectionRef} aria-labelledby={headingId} className="space-y-3">
      <h4 id={headingId} className="text-sm font-medium text-[var(--color-text)]">{question}</h4>

      {notices.length > 0 && (
        <Callout tone="warning" className="space-y-1 text-xs">
          {notices.map((notice) => <p key={notice}>{notice}</p>)}
        </Callout>
      )}

      {onlyOption ? (
        <p className="text-sm text-[var(--color-text)]">
          En {connector.label} no hay nada que elegir: quien la realiza deja constancia con su evidencia.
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
            label={capitalizedNoun}
            required
            error={errors.instrument}
            helper={`Si todavía no existe, marca «${ACCREDITATION_CHOICE_TITLES.link_later}».`}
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
        </div>
      )}

      {value.choice === "native_event" && (
        <Field
          label="¿Qué la marca como cumplida?"
          htmlFor="creator-completion-event"
          required
          error={errors.event}
          helper={`Cuando esto queda registrado en ${connector.label}, la actividad se marca cumplida sola.`}
        >
          <Select value={value.eventKey} onValueChange={(eventKey) => onChange({ eventKey })}>
            <SelectTrigger id="creator-completion-event" className="pointer-coarse:min-h-11"><SelectValue placeholder="Elige qué la marca" /></SelectTrigger>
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
                ? `Ahora se registra en ${connector.label}, pero lo elegido hoy es de ${savedConnector.label}: usa «Desvincular» antes de guardar el cambio.`
                : `Ahora se registra en ${connector.label}. Guarda la actividad para poder elegir ${kinds.length > 0 && noun !== "instrumento" ? withDefiniteArticle(noun) : "lo que la demuestra"}.`}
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

/** «¿En qué faenas vale?»: sólo al elegir ahora y con más de una faena. */
export function AccreditationDetails({ value, onChange, worksites, canLinkAllWorksites }: AccreditationDetailsProps) {
  if (value.choice !== "link_now" || worksites.length <= 1) return null
  return (
    <Field
      label="¿En qué faenas vale?"
      htmlFor="creator-link-scope"
      helper={canLinkAllWorksites ? "Lo elegido cuenta en todas las faenas del programa o sólo en una." : "Tu cuenta sólo puede elegirlo para una faena a la vez."}
    >
      <Select value={value.linkScope || ALL_WORKSITES} onValueChange={(next) => onChange({ linkScope: next === ALL_WORKSITES ? "" : next })}>
        <SelectTrigger id="creator-link-scope" className="pointer-coarse:min-h-11"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_WORKSITES} disabled={!canLinkAllWorksites}>Todas las faenas</SelectItem>
          {worksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  )
}
