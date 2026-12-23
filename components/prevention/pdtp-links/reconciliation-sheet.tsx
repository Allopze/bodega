"use client"

import * as React from "react"
import {
  applyPdtpLinkReconciliationAction,
  previewPdtpLinkReconciliationAction,
} from "@/app/(app)/prevencion/pdtp/actions/link-reconciliation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { PanelCloseButton } from "./panel-close-button"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { addDaysToPlainDate, countOf, formatDate, pluralize } from "@/lib/utils"
import { isValidReason, REASON_MAX_LENGTH, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import type {
  PdtpLinkReconciliationPreview,
  PdtpLinkReconciliationResult,
  PdtpReconciliationCounts,
  PdtpReconciliationSampleRow,
  PdtpReconciliationStatus,
} from "@/lib/services/pdtp/link-reconciliation"
import {
  RECONCILIATION_STATUS_HINTS,
  RECONCILIATION_STATUS_LABELS,
  RECONCILIATION_STATUS_ORDER,
} from "./labels"
import { useActionData } from "./use-action-data"
import { useLinkOperation } from "./use-link-operation"

const STATUS_VARIANT: Record<PdtpReconciliationStatus, "success" | "info" | "warning" | "neutral"> = {
  eligible: "success",
  already_counted: "info",
  closed_period: "warning",
  other_version: "neutral",
  out_of_scope: "neutral",
}

export type PdtpReconciliationSheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  linkId: string
  /** «Inducción de seguridad en N°24 Capacitar a conductores»: de qué vínculo se trata. */
  targetLabel: string
  /** Se llama cuando se contaron registros: quien llama recarga lo que muestra. */
  onApplied?: (result: PdtpLinkReconciliationResult) => void
}

/**
 * «Registros anteriores» de un vínculo: los hechos que el instrumento ya tenía registrados dentro
 * de la vigencia del vínculo y que todavía no cuentan para la actividad.
 *
 * Pasa cuando Prevención vincula DESPUÉS de haber usado el instrumento (una plantilla ya
 * ejecutada, un curso ya dictado): esos registros existen, sólo que cuando ocurrieron el vínculo
 * no estaba. La hoja los muestra sin escribir nada y, con permiso y motivo, los cuenta. Nunca
 * toca un mes con informe cerrado ni inventa registros; el servidor es quien decide qué
 * corresponde y quién puede aplicar (la hoja sólo ofrece el botón cuando `canApply`).
 *
 * Nunca nombra personas: de lo que queda fuera del alcance de quien mira sólo hay un conteo.
 */
export function PdtpReconciliationSheet(props: PdtpReconciliationSheetProps) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent stableHeight className="sm:max-w-xl">
        {/* El encabezado no depende de la carga: el panel nunca queda sin título ni descripción. */}
        <SheetHeader>
          <div className="min-w-0">
            <SheetTitle>Registros anteriores</SheetTitle>
            <SheetDescription>{props.targetLabel}</SheetDescription>
          </div>
          <PanelCloseButton />
        </SheetHeader>
        {props.open && <ReconciliationBody {...props} />}
      </SheetContent>
    </Sheet>
  )
}

function sumCounts(...parts: PdtpReconciliationCounts[]): PdtpReconciliationCounts {
  const total: PdtpReconciliationCounts = { eligible: 0, closed_period: 0, already_counted: 0, other_version: 0, out_of_scope: 0 }
  for (const part of parts) for (const status of RECONCILIATION_STATUS_ORDER) total[status] += part[status]
  return total
}

/** «Del 01-03-2026 al 28-03-2026» (el fin del servidor es exclusivo; a la persona se le dice el último día) o «Desde …». */
function rangeText(range: { from: string; to: string | null }): string {
  if (!range.to) return `Desde ${formatDate(range.from)}`
  return `Del ${formatDate(range.from)} al ${formatDate(addDaysToPlainDate(range.to, -1))}`
}

/**
 * Qué concluye la revisión, en una frase. Distingue lo que el vacío ocultaba: que el instrumento no
 * tenga registros en el período no es lo mismo que tenerlos todos ya contados.
 */
function outcomeText(counts: PdtpReconciliationCounts, total: number): string {
  if (total === 0) return "No hay registros de este instrumento en el período revisado."
  if (counts.eligible > 0) return `${countOf(counts.eligible, "registro se puede contar", "registros se pueden contar")} para esta actividad.`
  if (counts.already_counted === total) return `Todos los registros del período ya cuentan (${total}).`
  return "Ningún registro se puede contar ahora: cada resultado dice por qué."
}

function ReconciliationBody({ onOpenChange, linkId, onApplied }: PdtpReconciliationSheetProps) {
  const preview = useActionData<PdtpLinkReconciliationPreview>(
    () => previewPdtpLinkReconciliationAction(linkId),
    [linkId],
  )
  const operation = useLinkOperation()
  const [reason, setReason] = React.useState("")
  const [result, setResult] = React.useState<PdtpLinkReconciliationResult | null>(null)
  const reasonId = React.useId()
  const data = preview.data

  function apply() {
    if (!data || data.eligibleTotal === 0) return
    operation.run(
      () => applyPdtpLinkReconciliationAction({
        linkId,
        eventIds: data.ledger.eligibleEventIds,
        nativeFactKeys: data.native.eligibleFactKeys,
        reason: reason.trim(),
      }),
      (outcome) => {
        setResult(outcome)
        setReason("")
        // Lo contado deja de ser elegible: la vista se refresca para decirlo.
        preview.reload()
        onApplied?.(outcome)
      },
    )
  }

  return (
    <>
      <SheetBody className="space-y-5" aria-busy={preview.status === "loading"}>
        <p className="text-sm text-[var(--color-text-muted)]">
          Busca hechos ya registrados de este instrumento dentro de la vigencia del vínculo que todavía no cuentan para esta
          actividad. Nunca toca meses cerrados ni crea registros que no existan.
        </p>

        {preview.status === "error" && (
          <div role="alert" className="rounded-[var(--radius-lg)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-3 text-sm text-[var(--color-danger-ink)]">
            <p>{preview.message}</p>
            <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={preview.reload}>Reintentar</Button>
          </div>
        )}

        {!data && preview.status !== "error" && (
          <div role="status" aria-busy="true" className="space-y-3">
            <span className="sr-only">Revisando los registros anteriores…</span>
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        )}

        {result && <ResultReport result={result} />}

        {data && (
          <PreviewView
            data={data}
            reason={reason}
            onReasonChange={setReason}
            reasonId={reasonId}
            pending={operation.pending}
            message={operation.message}
            onApply={apply}
          />
        )}
      </SheetBody>

      <SheetFooter>
        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={operation.pending}>
          Cerrar
        </Button>
      </SheetFooter>
    </>
  )
}

function PreviewView({
  data,
  reason,
  onReasonChange,
  reasonId,
  pending,
  message,
  onApply,
}: {
  data: PdtpLinkReconciliationPreview
  reason: string
  onReasonChange: (value: string) => void
  reasonId: string
  pending: boolean
  message: string
  onApply: () => void
}) {
  const counts = sumCounts(data.ledger.counts, data.native.counts)
  const total = RECONCILIATION_STATUS_ORDER.reduce((sum, status) => sum + counts[status], 0)
  const sample: PdtpReconciliationSampleRow[] = [...data.ledger.sample, ...data.native.sample]
    .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.key.localeCompare(b.key))
  const canCount = data.canApply && data.eligibleTotal > 0

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--color-text)]">
        <span className="text-[var(--color-text-muted)]">Se revisó: </span>
        {rangeText(data.range)}
        {" · "}
        {data.worksiteName ?? "todas las faenas"}
      </p>

      {/* Los conteos van siempre, también en cero: «0 se pueden contar» y «1 ya cuenta» dicen cosas distintas. */}
      <dl aria-label="Registros por resultado" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {RECONCILIATION_STATUS_ORDER
          .filter((status) => counts[status] > 0 || status === "eligible" || status === "already_counted")
          .map((status) => (
            <div key={status} className="rounded-[var(--radius-md)] bg-[var(--color-surface-2)] px-3 py-2">
              <dt className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                <MetaBadge meta={{ label: RECONCILIATION_STATUS_LABELS[status], variant: STATUS_VARIANT[status] }} size="sm" dot />
              </dt>
              <dd className="mt-1">
                <span className="text-base font-semibold tabular-nums text-[var(--color-text)]">{counts[status]}</span>
                <span className="block text-xs text-[var(--color-text-subtle)]">{RECONCILIATION_STATUS_HINTS[status]}</span>
              </dd>
            </div>
          ))}
      </dl>

      <p role="note" className="text-sm text-[var(--color-text)]">{outcomeText(counts, total)}</p>

      {!data.native.available && (
        <p className="text-xs text-[var(--color-text-muted)]">
          De este instrumento sólo se revisa el libro de cumplimiento: sus registros propios no se pueden listar todavía.
        </p>
      )}

      {data.truncated && (
        <p role="note" className="text-sm text-[var(--color-warning-ink)]">
          Había más registros de los que se revisan por vez. Cuenta los de ahora y vuelve a revisar para traer el resto.
        </p>
      )}

      {sample.length > 0 && (
        <section aria-labelledby={`${reasonId}-sample`} className="space-y-1.5">
          <h3 id={`${reasonId}-sample`} className="text-sm font-semibold text-[var(--color-text)]">Muestra</h3>
          <ul className="divide-y divide-[var(--color-border)] rounded-[var(--radius-lg)] border border-[var(--color-border)]">
            {sample.map((row) => (
              <li key={`${row.kind}:${row.key}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm text-[var(--color-text)]">{formatDate(row.occurredOn)} · {row.origin}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">{row.worksiteName ?? "Sin faena"}</p>
                </div>
                <MetaBadge meta={{ label: RECONCILIATION_STATUS_LABELS[row.status], variant: STATUS_VARIANT[row.status] }} size="sm" dot />
              </li>
            ))}
          </ul>
          {total > sample.length && (
            <p className="text-xs text-[var(--color-text-subtle)]">Muestra de {sample.length} de {total} registros.</p>
          )}
        </section>
      )}

      {!data.canApply && (
        <p role="note" className="rounded-[var(--radius-md)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text-muted)]">
          {data.denial ?? "No puedes contar estos registros."}
        </p>
      )}

      {canCount && (
        <div className="space-y-3 border-t border-[var(--color-border)] pt-4">
          <Field
            label="Motivo"
            htmlFor={reasonId}
            required
            hint={`Queda en el historial de la actividad. Mínimo ${REASON_MIN_LENGTH} caracteres.`}
          >
            <Textarea
              id={reasonId}
              rows={2}
              value={reason}
              maxLength={REASON_MAX_LENGTH}
              disabled={pending}
              onChange={(event) => onReasonChange(event.target.value)}
            />
          </Field>
          {message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{message}</p>}
          <Button type="button" onClick={onApply} loading={pending} disabled={!isValidReason(reason)}>
            Contar {countOf(data.eligibleTotal, "registro", "registros")}
          </Button>
        </div>
      )}
    </div>
  )
}

/** Lo que pasó al contar: aplicados (del libro y de los registros propios), los que ya contaban y los omitidos con su motivo. */
function ResultReport({ result }: { result: PdtpLinkReconciliationResult }) {
  const applied = result.applied.ledger + result.applied.native
  return (
    <section aria-label="Resultado" role="status" className="space-y-1.5 rounded-[var(--radius-lg)] border border-[var(--color-success-line)] bg-[var(--color-success-tint)] p-3 text-sm text-[var(--color-text)]">
      <p className="font-medium">
        {applied === 0
          ? "No se contó ningún registro nuevo."
          : `Se ${pluralize(applied, "contó", "contaron")} ${countOf(applied, "registro", "registros")}.`}
      </p>
      {applied > 0 && (
        <p className="text-[var(--color-text-muted)]">
          {result.applied.ledger} del libro de cumplimiento y {result.applied.native} de los registros del propio instrumento.
        </p>
      )}
      {result.alreadyCounted > 0 && (
        <p className="text-[var(--color-text-muted)]">
          {result.alreadyCounted} {pluralize(result.alreadyCounted, "ya contaba", "ya contaban")}: no se duplicó nada.
        </p>
      )}
      <p className="text-[var(--color-text-muted)]">
        Las ejecuciones de la actividad pasaron de {result.before.executions} a {result.after.executions}.
      </p>
      {result.skipped.length > 0 && (
        <div>
          <p className="font-medium">{countOf(result.skipped.length, "registro omitido", "registros omitidos")}</p>
          <ul className="list-disc pl-5 text-[var(--color-text-muted)]">
            {result.skipped.map((skip, index) => (
              <li key={`${skip.kind}:${skip.key}:${index}`}>{skip.reason}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
