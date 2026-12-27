"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { ChoiceCardGroup } from "@/components/ui/choice-card-group"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { LEGAL_KIND_RULES, isStatutoryKind } from "@/lib/hr/catalog"
import { countAbsenceDays } from "@/lib/hr/days"
import { absenceLength, daysText } from "@/lib/hr/format"
import type { RequestAbsenceInput } from "@/lib/hr/schemas"
import { HR_TEXT_MAX } from "@/lib/hr/text"
import type { AbsencePreview, VacationBalance } from "@/lib/hr/types"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { addDaysToPlainDate, cn, formatDate } from "@/lib/utils"
import { previewAbsenceAction, requestAbsenceAction } from "../actions"
import { MI_BUTTON, MI_PAIR, MiCard } from "./mi-screen"
import {
  buildRequest, EMPTY_DRAFT, fieldErrorsOf, isFreeKind, isHalfDayKind, latestOnly, legalKindHint, previewInput, SELECTABLE_KINDS,
  type DayMode, type RequestDraft,
} from "./request-input"

/** Pausa antes de calcular, para no preguntar mientras la persona todavía elige. */
const PREVIEW_DELAY_MS = 400
/** Los permisos de ley se avisan a menudo después de tomados. */
const STATUTORY_BACK_DAYS = 30

type PreviewState = { key: string; preview?: AbsencePreview; error?: string }

export function AbsenceRequestForm({ today, balance }: { today: string; balance: VacationBalance | null }) {
  const [draft, setDraft] = React.useState<RequestDraft>(EMPTY_DRAFT)
  const [state, formAction, pending] = useFormAction(requestAbsenceAction)
  const [result, setResult] = React.useState<PreviewState>({ key: "" })
  const [attempt, setAttempt] = React.useState(0)
  const [gate] = React.useState(latestOnly)

  const set = (changes: Partial<RequestDraft>) => setDraft((current) => ({ ...current, ...changes }))

  const kind = draft.what === "permiso" ? draft.legalKind : null
  const statutory = isStatutoryKind(kind)
  const free = isFreeKind(kind)
  const halfDayKind = isHalfDayKind(kind)
  const splittable = !!kind && !!LEGAL_KIND_RULES[kind].splittable
  const picksRange = draft.what === "vacaciones" || free || (splittable && draft.splitDays)
  const startLabel = picksRange ? "Primer día" : halfDayKind ? "Qué día" : "Qué día parte"
  const single = !!draft.startsOn && draft.startsOn === draft.endsOn
  const showDayMode = halfDayKind ? !!draft.startsOn : !statutory && single
  const showTimes = showDayMode && free && draft.dayMode === "horas"
  const hasProgressive = (balance?.progressive.available ?? 0) > 0

  const built = buildRequest(draft)
  const payload = built.ok ? JSON.stringify(built.input) : ""
  const errors = built.ok ? fieldErrorsOf(built.input) : {}
  const asked = previewInput(draft)
  const key = asked && Object.keys(fieldErrorsOf(asked)).length === 0 ? JSON.stringify(asked) : ""

  React.useEffect(() => {
    const isLatest = gate.take()
    if (!key) return
    const timer = setTimeout(async () => {
      let next: PreviewState
      try {
        const answer = await previewAbsenceAction(JSON.parse(key) as RequestAbsenceInput)
        next = answer.ok ? { key, preview: answer.preview } : { key, error: answer.message }
      } catch {
        next = { key, error: "No pudimos calcular los días. Revisa la señal." }
      }
      if (isLatest()) setResult(next)
    }, PREVIEW_DELAY_MS)
    return () => clearTimeout(timer)
  }, [key, attempt, gate])

  const shown = key && result.key === key ? result : null
  const preview = shown?.preview
  const blocked = !built.ok
    ? built.missing
    : Object.keys(errors).length > 0 ? "Revisa lo marcado"
      : shown?.error ? "Falta calcular los días"
        : !preview ? "Calculando los días…"
          : preview.errors.length > 0 ? "No se puede enviar: revisa las fechas"
            : null

  /** Un trámite o una hora médica suelen ser un solo día, y ahí se ofrece medio día u horas. En lo demás el último día se elige. */
  function pickStart(iso: string) {
    set({ startsOn: iso, endsOn: draft.endsOn >= iso ? draft.endsOn : free ? iso : "" })
  }

  const min = statutory ? addDaysToPlainDate(today, -STATUTORY_BACK_DAYS) : today
  const fieldError = (name: string) => (built.ok ? errors[name] : undefined) ?? state.fieldErrors?.[name]?.[0]

  const dayModes: Array<{ value: DayMode; title: string }> = [
    ...(halfDayKind ? [] : [{ value: "completo" as const, title: "Día completo" }]),
    { value: "manana", title: "Sólo la mañana" },
    { value: "tarde", title: "Sólo la tarde" },
    ...(free ? [{ value: "horas" as const, title: "Unas horas" }] : []),
  ]

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-4">
      <input type="hidden" name="payload" value={payload} />

      <MiCard title="Qué vas a pedir">
        <ChoiceCardGroup
          label="Qué vas a pedir"
          options={[{ value: "vacaciones", title: "Vacaciones" }, { value: "permiso", title: "Permiso" }]}
          value={draft.what}
          // Cambiar de tipo parte de cero: las fechas de uno no sirven para el otro.
          onChange={(what) => setDraft({ ...EMPTY_DRAFT, what })}
          className={MI_PAIR}
        />
        {draft.what === "permiso" && (
          <div className="mt-4">
            {/* Los grupos de tarjetas no van en `Field`: con un solo hijo los envuelve en un `<label>` y un toque al aire elegiría la primera. */}
            <p id="motivo" className="mb-2 text-sm font-medium text-(--color-text)">Motivo</p>
            <ChoiceCardGroup
              aria-labelledby="motivo"
              options={SELECTABLE_KINDS.map((value) => ({ value, title: LEGAL_KIND_RULES[value].label, description: legalKindHint(value) }))}
              value={draft.legalKind}
              onChange={(legalKind) => set({ legalKind, dayMode: "completo", splitDays: false, paid: null })}
              className="sm:grid-cols-1"
            />
          </div>
        )}
        {free && (
          <div className="mt-4 flex flex-col gap-4">
            <div>
              <p id="goce" className="mb-2 text-sm font-medium text-(--color-text)">¿Con o sin goce de sueldo?</p>
              <ChoiceCardGroup
                aria-labelledby="goce"
                options={[{ value: "con", title: "Con goce", description: "Te pagan ese tiempo" }, { value: "sin", title: "Sin goce", description: "No te lo pagan" }]}
                value={draft.paid}
                onChange={(paid) => set({ paid })}
                className={MI_PAIR}
              />
            </div>
            {kind === "otro" && (
              <Field label="¿Para qué es?" htmlFor="comment" helper="Lo lee quien lo aprueba. Si es por salud, elige «Motivo de salud»." error={fieldError("comment")}>
                <Textarea id="comment" value={draft.comment} maxLength={HR_TEXT_MAX} rows={2} onChange={(event) => set({ comment: event.target.value })} />
              </Field>
            )}
          </div>
        )}
      </MiCard>

      {draft.what && (draft.what === "vacaciones" || kind) && (
        <MiCard title="Cuándo">
          <div className="flex flex-col gap-4">
            <div className={picksRange ? "grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-3" : undefined}>
              <Field label={startLabel} htmlFor="startsOn" error={fieldError("startsOn")}>
                <DatePicker id="startsOn" ariaLabel={startLabel} value={draft.startsOn} onChange={pickStart} min={min} placeholder="Elegir" />
              </Field>
              {picksRange && (
                <Field label="Último día" htmlFor="endsOn" error={fieldError("endsOn")}>
                  <DatePicker id="endsOn" ariaLabel="Último día" value={draft.endsOn} onChange={(endsOn) => set({ endsOn })} min={draft.startsOn || min} placeholder="Elegir" />
                </Field>
              )}
            </div>

            {splittable && (
              <Checkbox label="Quiero tomar sólo algunos días ahora" checked={draft.splitDays} onChange={(event) => set({ splitDays: event.target.checked, endsOn: "" })} />
            )}

            {statutory && !halfDayKind && !picksRange && built.ok && kind && (
              <Callout tone="info">{fixedPeriodText(kind, built.input.startsOn, built.input.endsOn)}</Callout>
            )}

            {showDayMode && (
              <ChoiceCardGroup
                label="Qué parte del día"
                options={dayModes}
                value={draft.dayMode}
                onChange={(dayMode) => set({ dayMode })}
                className={MI_PAIR}
              />
            )}

            {showTimes && (
              <div className={cn("grid gap-3", MI_PAIR)}>
                <Field label="Desde" htmlFor="startTime" error={fieldError("startTime")}>
                  <Input id="startTime" type="time" value={draft.startTime} onChange={(event) => set({ startTime: event.target.value })} />
                </Field>
                <Field label="Hasta" htmlFor="endTime" error={fieldError("endTime")}>
                  <Input id="endTime" type="time" value={draft.endTime} onChange={(event) => set({ endTime: event.target.value })} />
                </Field>
              </div>
            )}

            {draft.what === "vacaciones" && hasProgressive && balance && (
              <ChoiceCardGroup
                label="De qué saldo"
                options={[
                  { value: "normal", title: "Días normales", description: `Tienes ${daysText(balance.normal.available)}` },
                  { value: "progresivo", title: "Días progresivos", description: `Tienes ${daysText(balance.progressive.available)}` },
                ]}
                value={draft.bucket}
                onChange={(bucket) => set({ bucket })}
                className={MI_PAIR}
              />
            )}

            {preview && preview.errors.length > 0 && (
              <Callout tone="danger" role="alert">
                {preview.errors.map((error) => <p key={error}>{error}</p>)}
              </Callout>
            )}
          </div>
        </MiCard>
      )}

      {shown?.error && (
        <Callout tone="danger" role="alert">
          <p>{shown.error}</p>
          <Button type="button" variant="secondary" size="lg" className={cn(MI_BUTTON, "mt-2")} onClick={() => { setResult({ key: "" }); setAttempt((n) => n + 1) }}>
            Volver a calcular
          </Button>
        </Callout>
      )}

      {preview && preview.errors.length === 0 && asked && <PreviewSummary preview={preview} input={asked} />}

      {state.message && !state.ok && <Callout tone="danger" role="alert">{state.message}</Callout>}

      <div className="flex flex-col gap-2">
        <p role="status" className="text-center text-sm font-medium text-(--color-text)">{blocked}</p>
        <Button type="submit" size="lg" loading={pending} disabled={!!blocked} className={cn(MI_BUTTON, "min-h-14 pointer-coarse:min-h-14")}>
          Enviar solicitud
        </Button>
      </div>
    </form>
  )
}

/** «Son 5 días hábiles: hasta el 12-01-2027.» */
function fixedPeriodText(kind: NonNullable<RequestDraft["legalKind"]>, startsOn: string, endsOn: string): string {
  const length = LEGAL_KIND_RULES[kind].length
  const days = countAbsenceDays({ startsOn, endsOn, unit: "dias" })
  const count = length?.counting === "corridos" ? `${daysText(days.calendarDays)} corridos` : `${daysText(days.businessDays)} hábiles`
  return `Son ${count}: hasta el ${formatDate(endsOn)}. Lo fija la ley.`
}

function PreviewSummary({ preview, input }: { preview: AbsencePreview; input: RequestAbsenceInput }) {
  const unit = input.unit ?? "dias"
  return (
    <div role="status" className="rounded-2xl border border-(--color-primary-line) bg-(--color-primary-tint) p-4 text-(--color-primary-ink)">
      <p className="text-lg font-semibold">{absenceLength({ ...preview, unit, type: input.type, legalKind: input.legalKind })}</p>
      <dl className="mt-2 flex flex-col gap-1 text-sm">
        {unit === "dias" && <Row term="Vuelves el" value={formatDate(preview.returnsOn)} />}
        {preview.balanceAfter !== null && <Row term="Saldo después" value={daysText(preview.balanceAfter)} />}
        <Row term="Lo resuelve" value={preview.approver.name} />
      </dl>
      {preview.notices.map((notice) => <p key={notice} className="mt-2 text-sm font-medium">{notice}</p>)}
    </div>
  )
}

function Row({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{term}</dt>
      <dd className="text-right font-semibold">{value}</dd>
    </div>
  )
}
