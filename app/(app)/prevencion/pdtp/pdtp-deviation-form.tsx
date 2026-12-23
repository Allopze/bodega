"use client"

import * as React from "react"
import { WarningCircle } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  PDTP_DEVIATION_KIND_HINTS,
  PDTP_DEVIATION_KIND_LABELS,
  PDTP_OCCURRENCE_OUTCOME_HINTS,
  PDTP_OCCURRENCE_OUTCOME_LABELS,
  pdtpDeviationStatusLabel,
  pdtpOccurrenceOutcomeName,
  type PdtpDeviationKindValue,
} from "@/lib/prevention/pdtp"
import { MetaBadge } from "@/components/states/state-badge"
import { submitWithoutReset, useFormAction, type FormActionState } from "@/lib/hooks/use-form-action"
import { listPdtpEffectiveWeeks } from "@/lib/services/pdtp/retirement"
import type { PdtpOccurrenceOutcome } from "@/lib/services/pdtp/scheduled-outcome-options"
import { formatDate, MONTH_LABELS } from "@/lib/utils"
import { recordPdtpDeviationAction, recordPdtpScheduledInstanceOutcomeAction } from "./actions"
import {
  pdtpOutcomeDateFor,
  pdtpOutcomeDatesFor,
  PdtpOutcomeDateField,
  PdtpOutcomeWithdrawButton,
  usePdtpOutcomeDates,
} from "./pdtp-occurrence-outcome"

type PdtpDeviationFormProps = {
  activityId: string
  activityN: number
  activityName: string
  worksiteId: string
  year: number
  defaultMonth: number
  defaultWeek: number
  /** `prevention:pdtp:execute` (o, en celdas `mechanism = 'constancia'`,
   *  `prevention:constancias:execute`): habilita declarar "no realizada". */
  canDeclareNotPerformed?: boolean
  /** `prevention:pdtp:override:manage`: habilita "reprogramar" (mueve lo
   *  planificado a otro período — sigue siendo exclusivo de quien administra
   *  metas por faena) y, salvo que `canDeclareNotApplicable` ya la habilite,
   *  también "no aplica". */
  canManagePlanning?: boolean
  /** `prevention:constancias:execute` sobre una celda `mechanism =
   *  'constancia'` (Task 9, M2.1): habilita "no aplica" SIN habilitar
   *  "reprogramar" — Constancias declara hechos sobre su propia celda, no
   *  reprograma planificación, que sigue siendo de quien administra metas
   *  (`canManagePlanning`). Es aditivo a `canManagePlanning`, no lo reemplaza. */
  canDeclareNotApplicable?: boolean
  /**
   * Sólo en una actividad con fechas propias: «No aplica» y «Cancelar la fecha»
   * se piden sobre una fecha y no sobre una semana de la grilla, que ahí no
   * existe. Reemplaza a `canManagePlanning` y `canDeclareNotApplicable`.
   */
  occurrence?: PdtpOccurrencePermissions
  /** Fecha desde la que rige el retiro de la actividad: sólo se ofrecen las semanas anteriores (F125). */
  retiredFrom?: string | null
}

export type PdtpOccurrencePermissions = {
  /** `prevention:pdtp:override:manage`. */
  canDeclareNotApplicable: boolean
  /** `prevention:pdtp:obligation:cancel`. */
  canCancel: boolean
}

type DeviationOption = PdtpDeviationKindValue | "cancelled"

/**
 * Declara un desvío sobre una celda (actividad × faena × mes/semana): "no
 * realizada" con motivo, "no aplica" o "reprogramada".
 *
 * Los tres tipos no son intercambiables y la diferencia importa más que el
 * formulario: "no realizada" deja el planificado en pie (la semana se sigue
 * exigiendo y sigue contando en cero, sólo queda el motivo registrado), "no
 * aplica" saca la celda del cálculo y "reprogramada" la traslada. Por eso cada
 * opción lleva su consecuencia escrita al lado, en vez de tres etiquetas que
 * se leen igual de inocuas.
 *
 * Con fechas propias (`occurrence`) las opciones son otras: "no aplica" y
 * "cancelar la fecha" van sobre una fecha programada y siempre quedan en
 * revisión (PREV-C07). Es el mismo botón a propósito: quien quiere sacar algo
 * de lo exigido no tiene por qué saber cómo se planificó la actividad.
 *
 * El selector de tipo es un grupo de radios, no un `Select`: cambiarlo cambia
 * el formulario (aparece el destino) y las tres opciones tienen que poder
 * compararse a la vista, no de a una detrás de un desplegable.
 */
export function PdtpDeviationForm({
  activityId,
  activityN,
  activityName,
  worksiteId,
  year,
  defaultMonth,
  defaultWeek,
  canDeclareNotPerformed = false,
  canManagePlanning = false,
  canDeclareNotApplicable = false,
  occurrence,
  retiredFrom,
}: PdtpDeviationFormProps) {
  const weeks = listPdtpEffectiveWeeks({ status: retiredFrom ? "retired" : "active", retiredEffectiveFrom: retiredFrom ?? null }, year)
  const months = [...new Set(weeks.map((cell) => cell.month))]
  const weeksOf = (value: string) => weeks.filter((cell) => cell.month === Number(value)).map((cell) => cell.week)
  /** La semana pedida o, si ese mes no la tiene vigente, la última que sí. */
  const weekIn = (value: string, wanted: number) => String(weeksOf(value).includes(wanted) ? wanted : weeksOf(value).at(-1) ?? wanted)
  const initialMonth = String(months.includes(defaultMonth) ? defaultMonth : months.at(-1) ?? defaultMonth)
  const initialWeek = weekIn(initialMonth, defaultWeek)
  /** El destino que se propone: la semana siguiente; en la última del año, la anterior. */
  const nextCell = (fromMonth: string, fromWeek: string) => {
    const index = weeks.findIndex((cell) => cell.month === Number(fromMonth) && cell.week === Number(fromWeek))
    const cell = weeks[index + 1] ?? weeks[index - 1]
    return { month: String(cell?.month ?? fromMonth), week: String(cell?.week ?? fromWeek) }
  }
  const availableKinds: DeviationOption[] = [
    ...(canDeclareNotPerformed ? (["not_performed"] as const) : []),
    ...(occurrence
      ? [
          ...(occurrence.canDeclareNotApplicable ? (["not_applicable"] as const) : []),
          ...(occurrence.canCancel ? (["cancelled"] as const) : []),
        ]
      : [
          ...(canManagePlanning || canDeclareNotApplicable ? (["not_applicable"] as const) : []),
          ...(canManagePlanning ? (["reprogrammed"] as const) : []),
        ]),
  ]
  const [open, setOpen] = React.useState(false)
  const [kind, setKind] = React.useState<DeviationOption>(availableKinds[0] ?? "not_performed")
  const [chosenDate, setChosenDate] = React.useState<string | null>(null)
  // El resultado que se pide sobre una fecha; `null` si se declara sobre una semana.
  const outcome = occurrence && (kind === "not_applicable" || kind === "cancelled") ? kind : null
  const { dates, error: datesError } = usePdtpOutcomeDates({
    enabled: open && Boolean(occurrence?.canDeclareNotApplicable || occurrence?.canCancel),
    activityId,
    worksiteId,
  })
  const outcomeDates = outcome && dates ? pdtpOutcomeDatesFor(outcome, dates) : null
  const instanceId = outcomeDates ? pdtpOutcomeDateFor(outcomeDates, chosenDate, { month: defaultMonth, week: defaultWeek }) : ""
  const [month, setMonth] = React.useState(initialMonth)
  const [week, setWeek] = React.useState(initialWeek)
  // `null`: sigue al origen. Cambiarlo a mano lo fija.
  const [chosenTarget, setChosenTarget] = React.useState<{ month: string; week: string } | null>(null)
  const { month: targetMonth, week: targetWeek } = chosenTarget ?? nextCell(month, week)

  /** El diálogo sigue montado: cada apertura parte de la semana pendiente de ahora. */
  const reset = () => {
    setKind(availableKinds[0] ?? "not_performed")
    setChosenDate(null)
    setMonth(initialMonth)
    setWeek(initialWeek)
    setChosenTarget(null)
  }

  const [state, formAction, pending, fieldError] = useFormAction<FormActionState>(
    async (_prev, formData) => {
      const { toast } = await import("@/lib/toast")
      const result = outcome
        ? await recordPdtpScheduledInstanceOutcomeAction({
            instanceId,
            action: outcome === "cancelled" ? "cancel" : "not_applicable",
            reason: String(formData.get("reason") ?? ""),
          })
        : await recordPdtpDeviationAction(formData)
      if (!result.ok) {
        toast.error(result.message ?? "No se pudo registrar el desvío.")
      } else {
        // PREV-C07: el "No aplica" queda en revisión; decir "registrado" a
        // secas hacía creer que el cumplimiento ya había cambiado.
        toast.success(kind === "not_applicable"
          ? "\"No aplica\" enviado a revisión. El cumplimiento no cambia hasta que otra persona lo apruebe."
          : kind === "cancelled"
            ? "Cancelación enviada a revisión. El cumplimiento no cambia hasta que otra persona la apruebe."
            : "Desvío registrado.")
        setOpen(false)
      }
      return result
    },
  )

  if (availableKinds.length === 0) return null

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next) reset(); setOpen(next) }}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="ghost" aria-label={`Declarar desvío en la actividad N°${activityN}`}>
          <WarningCircle size={13} className="mr-1" />
          Declarar desvío
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Declarar desvío · N°{activityN}</DialogTitle>
          <DialogDescription>{activityName}</DialogDescription>
        </DialogHeader>
        <form
          // Sin reinicio al rechazar: el motivo se borraba y el tipo volvía al
          // primero de la lista, así que el reintento declaraba otra cosa.
          onSubmit={submitWithoutReset(formAction)}
          className="flex flex-col gap-4"
        >
          <input type="hidden" name="activityId" value={activityId} />
          <input type="hidden" name="worksiteId" value={worksiteId} />
          <input type="hidden" name="year" value={year} />
          <input type="hidden" name="month" value={month} />
          <input type="hidden" name="week" value={week} />
          {kind === "reprogrammed" && (
            <>
              <input type="hidden" name="targetMonth" value={targetMonth} />
              <input type="hidden" name="targetWeek" value={targetWeek} />
            </>
          )}

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-medium text-[var(--color-text-muted)]">Tipo de desvío</legend>
            {availableKinds.map((option) => (
              <label
                key={option}
                htmlFor={`deviation-kind-${option}`}
                className="flex cursor-pointer items-start gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm"
              >
                <input
                  id={`deviation-kind-${option}`}
                  type="radio"
                  name="kind"
                  value={option}
                  checked={kind === option}
                  onChange={() => setKind(option)}
                  // El nombre accesible es el tipo a secas; la consecuencia va
                  // en el texto visible. Sin esto, el lector de pantalla (y
                  // `getByLabelText`) reciben la etiqueta y la explicación
                  // pegadas en una sola frase.
                  aria-label={optionCopy(option, Boolean(occurrence)).label}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium text-[var(--color-text)]">{optionCopy(option, Boolean(occurrence)).label}</span>
                  <span className="block text-2xs text-[var(--color-text-muted)]">{optionCopy(option, Boolean(occurrence)).hint}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {outcome ? (
            <PdtpOutcomeDateField
              outcome={outcome}
              dates={outcomeDates}
              error={datesError}
              value={instanceId}
              onChange={setChosenDate}
              canCancel={Boolean(occurrence?.canCancel)}
            />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mes" htmlFor="deviation-month" error={fieldError("month")}>
                <Select value={month} onValueChange={(value) => { setMonth(value); setWeek(weekIn(value, Number(week))); setChosenTarget(null) }}>
                  <SelectTrigger id="deviation-month" className="h-9 text-sm" aria-label="Mes">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {months.map((value) => (
                      <SelectItem key={value} value={String(value)}>{MONTH_LABELS[value - 1]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Semana" htmlFor="deviation-week" error={fieldError("week")}>
                <Select value={week} onValueChange={(value) => { setWeek(value); setChosenTarget(null) }}>
                  <SelectTrigger id="deviation-week" className="h-9 text-sm" aria-label="Semana">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {weeksOf(month).map((value) => (
                      <SelectItem key={value} value={String(value)}>{value}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          )}

          {kind === "reprogrammed" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mes de destino" htmlFor="deviation-target-month" error={fieldError("targetMonth")}>
                <Select value={targetMonth} onValueChange={(value) => setChosenTarget({ month: value, week: weekIn(value, Number(targetWeek)) })}>
                  <SelectTrigger id="deviation-target-month" className="h-9 text-sm" aria-label="Mes de destino">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {months.map((value) => (
                      <SelectItem key={value} value={String(value)}>{MONTH_LABELS[value - 1]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Semana de destino" htmlFor="deviation-target-week" error={fieldError("targetWeek")}>
                <Select value={targetWeek} onValueChange={(value) => setChosenTarget({ month: targetMonth, week: value })}>
                  <SelectTrigger id="deviation-target-week" className="h-9 text-sm" aria-label="Semana de destino">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {weeksOf(targetMonth).map((value) => (
                      <SelectItem key={value} value={String(value)}>{value}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          )}

          <Field label="Motivo" htmlFor="deviation-reason" error={fieldError("reason")}>
            <Textarea
              id="deviation-reason"
              name="reason"
              required
              minLength={10}
              maxLength={1000}
              rows={3}
              placeholder={outcome ? "Explica por qué esa fecha no corresponde" : "Explica por qué la actividad no se ejecutó, no aplica o se traslada"}
              aria-label="Motivo"
              className="min-h-0"
            />
          </Field>

          {!state.ok && state.message && (
            <p role="alert" className="text-xs text-[var(--color-danger)]">{state.message}</p>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={pending || (outcome !== null && !instanceId)}>
              {outcome ? (pending ? "Enviando…" : "Enviar a revisión") : (pending ? "Registrando…" : "Registrar desvío")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function optionCopy(option: DeviationOption, onDates: boolean): { label: string; hint: string } {
  if (option === "cancelled" || (onDates && option === "not_applicable")) {
    return { label: PDTP_OCCURRENCE_OUTCOME_LABELS[option], hint: PDTP_OCCURRENCE_OUTCOME_HINTS[option] }
  }
  return { label: PDTP_DEVIATION_KIND_LABELS[option], hint: PDTP_DEVIATION_KIND_HINTS[option] }
}

type PdtpDeviationListProps = {
  deviations: Array<{
    id: string
    month: number
    week: number
    kind: string
    reason: string
    targetMonth: number | null
    targetWeek: number | null
    /** PREV-C07: `pending_review` para un "No aplica" que espera revisión. */
    status?: string
  }>
  /** Sólo se ofrece "Retirar" a quien puede declarar algún desvío. */
  canWithdraw?: boolean
  /** Los que declaró esta persona. Sin la lista (quien administra el programa), todos. */
  withdrawableIds?: ReadonlySet<string> | null
  /** Lo pedido sobre fechas propias. Lo retira sólo quien lo pidió, y mientras siga en revisión. */
  occurrences?: PdtpOccurrenceOutcome[]
}

const NO_OCCURRENCES: PdtpOccurrenceOutcome[] = []

/**
 * Desvíos vigentes de una actividad, con la opción de retirarlos. Retirar
 * exige su propio motivo: el desvío cambió el cálculo mientras estuvo activo y
 * deshacerlo también es una decisión que alguien tiene que firmar.
 */
export function PdtpDeviationList({ deviations, canWithdraw = false, withdrawableIds = null, occurrences = NO_OCCURRENCES }: PdtpDeviationListProps) {
  if (deviations.length === 0 && occurrences.length === 0) return null
  return (
    <ul className="mt-2 space-y-1.5">
      {occurrences.map((occurrence) => (
        <li
          key={occurrence.requestId}
          className="rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2 py-1.5 text-2xs"
        >
          <div className="flex flex-wrap items-center gap-1.5 text-[var(--color-text-subtle)]">
            <span className="font-medium text-[var(--color-text)]">{pdtpOccurrenceOutcomeName(occurrence.outcome)}</span>
            <span className="font-mono">{formatDate(occurrence.scheduledFor)}</span>
            {occurrence.status === "pending_review" && (
              <MetaBadge meta={{ label: pdtpDeviationStatusLabel(occurrence.status), variant: "warning" }} />
            )}
          </div>
          <p className="mt-0.5 text-[var(--color-text-muted)]">{occurrence.reason}</p>
          {occurrence.isOwn && occurrence.status === "pending_review" && (
            <PdtpOutcomeWithdrawButton requestId={occurrence.requestId} scheduledFor={occurrence.scheduledFor} />
          )}
        </li>
      ))}
      {deviations.map((deviation) => (
        <li
          key={deviation.id}
          className="rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2 py-1.5 text-2xs"
        >
          <div className="flex flex-wrap items-center gap-1.5 text-[var(--color-text-subtle)]">
            <span className="font-medium text-[var(--color-text)]">
              {PDTP_DEVIATION_KIND_LABELS[deviation.kind as PdtpDeviationKindValue] ?? deviation.kind}
            </span>
            <span className="font-mono">
              {MONTH_LABELS[deviation.month - 1]} · Sem {deviation.week}
            </span>
            {deviation.targetMonth !== null && deviation.targetWeek !== null && (
              <span className="font-mono">
                → {MONTH_LABELS[deviation.targetMonth - 1]} · Sem {deviation.targetWeek}
              </span>
            )}
            {deviation.status === "pending_review" && (
              <MetaBadge meta={{ label: pdtpDeviationStatusLabel(deviation.status), variant: "warning" }} />
            )}
          </div>
          <p className="mt-0.5 text-[var(--color-text-muted)]">{deviation.reason}</p>
          {canWithdraw && (withdrawableIds === null || withdrawableIds.has(deviation.id)) && <PdtpDeviationWithdrawButton deviationId={deviation.id} />}
        </li>
      ))}
    </ul>
  )
}

function PdtpDeviationWithdrawButton({ deviationId }: { deviationId: string }) {
  const [open, setOpen] = React.useState(false)
  const [state, formAction, pending] = useFormAction<FormActionState>(
    async (_prev, formData) => {
      const { toast } = await import("@/lib/toast")
      const { withdrawPdtpDeviationAction } = await import("./actions")
      const result = await withdrawPdtpDeviationAction(formData)
      if (!result.ok) {
        toast.error(result.message ?? "No se pudo retirar el desvío.")
      } else {
        toast.success("Desvío retirado.")
        setOpen(false)
      }
      return result
    },
  )

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className="mt-1 h-6 px-1.5 text-2xs pointer-coarse:h-11">
          Retirar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Retirar desvío</DialogTitle>
          <DialogDescription>
            La celda vuelve a comportarse como si el desvío nunca se hubiera declarado, y el retiro queda en el
            control de cambios del programa.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-4">
          <input type="hidden" name="deviationId" value={deviationId} />
          <Field label="Motivo del retiro" htmlFor={`withdraw-reason-${deviationId}`}>
            <Textarea
              id={`withdraw-reason-${deviationId}`}
              name="reason"
              required
              minLength={10}
              maxLength={1000}
              rows={3}
              placeholder="Explica por qué el desvío deja de aplicar"
              aria-label="Motivo del retiro"
              className="min-h-0"
            />
          </Field>
          {!state.ok && state.message && (
            <p role="alert" className="text-xs text-[var(--color-danger)]">{state.message}</p>
          )}
          <DialogFooter>
            <Button type="submit" size="sm" variant="secondary" disabled={pending}>
              {pending ? "Retirando…" : "Retirar desvío"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
