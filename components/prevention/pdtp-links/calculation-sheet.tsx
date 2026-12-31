"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowRight } from "@phosphor-icons/react"
import { explainPdtpActivityCalculationAction } from "@/app/(app)/prevencion/pdtp/actions/calculation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { PanelCloseButton } from "./panel-close-button"
import { Skeleton } from "@/components/ui/skeleton"
import { MONTH_NAMES, formatDate, formatPercent, formatQty } from "@/lib/utils"
import {
  PDTP_CALCULATION_RECORD_LABELS,
  type PdtpActivityCalculation,
  type PdtpCalculationEmptyReason,
  type PdtpCalculationRecord,
  type PdtpCalculationRecordStatus,
} from "@/lib/services/pdtp/instrument-links-contract"
import { useActionData } from "./use-action-data"

const DEFAULT_PERIOD = "_default"
/** Cuántos registros se pintan de una vez: un cálculo de cobertura puede traer cientos. */
const RECORDS_PAGE = 50

const RECORD_VARIANT: Record<PdtpCalculationRecordStatus, "success" | "danger" | "neutral" | "warning"> = {
  accepted: "success",
  rejected: "danger",
  duplicate: "neutral",
  pending: "warning",
  revoked: "neutral",
}

const RECORD_ORDER: readonly PdtpCalculationRecordStatus[] = ["accepted", "pending", "rejected", "duplicate", "revoked"]

const EMPTY_COPY: Record<PdtpCalculationEmptyReason, { title: string; description: string; tone: "neutral" | "warning" | "danger" }> = {
  no_cases: {
    title: "Sin casos en este período",
    description: "No hubo hechos ni obligaciones que medir: la actividad no tiene nada pendiente ni cumplido todavía.",
    tone: "neutral",
  },
  not_applicable: {
    title: "No aplica en esta faena",
    description: "La actividad no corresponde a esta faena o se marcó como «no aplica». No cuenta ni a favor ni en contra.",
    tone: "neutral",
  },
  // La causa concreta (sin conductores en N faenas, nadie con la capacidad, sin padrón) la dice el
  // titular: aquí sólo la clase, sin repetirlo ni pedir «declarar personas» cuando la población es por capacidad.
  missing_data: {
    title: "No hay a quién medir",
    description: "La población de esta actividad está vacía o no identifica personas.",
    tone: "warning",
  },
  overdue: {
    title: "Venció sin registros",
    description: "Pasó el plazo y ningún hecho acreditó la actividad. Registra lo que falte o déjalo justificado.",
    tone: "danger",
  },
}

type Props = {
  activityId: string
  worksiteId?: string | null
  year: number
  /** El control que abre el cálculo. Por defecto, un botón «Ver cálculo». */
  trigger?: React.ReactNode
  /**
   * Apertura controlada, para abrirlo desde un ítem de menú (que no puede ser un `SheetTrigger`).
   * Con `open` definido no se pinta el botón por defecto.
   */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

/**
 * «Ver cálculo»: por qué una actividad marca lo que marca. Responde, sin tener que abrir el
 * programa ni una planilla, a las tres preguntas que se hace quien ve «18 de 20»:
 *
 * - ¿Cómo se llegó a esa cifra? (numerador, población, meta y el mínimo que exige la meta);
 * - ¿Qué registros cuentan y cuáles no, y por qué? (cada uno con su motivo y su enlace);
 * - ¿Quién falta? (sólo con nombre si quien mira puede ver a las personas).
 *
 * Separa la cobertura real del aporte formal al PDTP: el programa registra si la meta se
 * cumplió o no, no el porcentaje, y mezclar las dos cifras hacía que el 90 % real y el «1 de 1»
 * formal parecieran contradecirse.
 */
export function PdtpCalculationSheet({ activityId, worksiteId = null, year, trigger, open: controlledOpen, onOpenChange }: Props) {
  const [innerOpen, setInnerOpen] = React.useState(false)
  const controlled = controlledOpen !== undefined
  const open = controlled ? controlledOpen : innerOpen
  const setOpen = (next: boolean) => {
    if (!controlled) setInnerOpen(next)
    onOpenChange?.(next)
  }
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {(trigger || !controlled) && (
        <SheetTrigger asChild>
          {trigger ?? <Button type="button" size="sm" variant="ghost">Ver cálculo</Button>}
        </SheetTrigger>
      )}
      <SheetContent stableHeight className="sm:max-w-2xl">
        <SheetHeader>
          <div>
            <SheetTitle>Cálculo de la actividad</SheetTitle>
            <SheetDescription>Cómo se llegó a la cifra, qué registros cuentan y por qué.</SheetDescription>
          </div>
          <PanelCloseButton />
        </SheetHeader>
        <SheetBody>
          {open && <CalculationBody activityId={activityId} worksiteId={worksiteId} year={year} />}
        </SheetBody>
      </SheetContent>
    </Sheet>
  )
}

function CalculationBody({ activityId, worksiteId, year }: { activityId: string; worksiteId: string | null; year: number }) {
  const [period, setPeriod] = React.useState(DEFAULT_PERIOD)
  const month = period === DEFAULT_PERIOD ? undefined : Number(period)
  const state = useActionData<PdtpActivityCalculation>(
    () => explainPdtpActivityCalculationAction({ activityId, worksiteId, year, month }),
    [activityId, worksiteId, year, month],
  )
  const data = state.data

  return (
    <div className="space-y-5" aria-busy={state.status === "loading"}>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger className="w-48" aria-label="Hasta qué mes se calcula"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT_PERIOD}>Acumulado a la fecha</SelectItem>
            {MONTH_NAMES.map((name, index) => (
              <SelectItem key={name} value={String(index + 1)}>Acumulado hasta {name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {data && (
          <p className="text-xs text-[var(--color-text-muted)]">
            Del {formatDate(data.periodStart)} al {formatDate(data.periodEnd)}
          </p>
        )}
      </div>

      {state.status === "error" && (
        <div role="alert" className="rounded-[var(--radius-lg)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-4 text-sm text-[var(--color-danger-ink)]">
          <p>{state.message}</p>
          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={state.reload}>Reintentar</Button>
        </div>
      )}

      {!data && state.status !== "error" && (
        <div role="status" aria-busy="true" className="space-y-3">
          <span className="sr-only">Calculando…</span>
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      )}

      {data && <CalculationView data={data} />}
    </div>
  )
}

function Metric({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-[var(--radius-md)] bg-[var(--color-surface-2)] px-3 py-2">
      <dt className="text-xs text-[var(--color-text-muted)]">{label}</dt>
      <dd className="text-base font-semibold tabular-nums text-[var(--color-text)]">{value}</dd>
      {hint && <p className="text-xs text-[var(--color-text-subtle)]">{hint}</p>}
    </div>
  )
}

/**
 * El primer recuadro dice lo mismo que el titular. Por personas, quiénes cumplen.
 * Sin nada contra qué medir (sin plan, sin casos con plazo, sin población), el
 * titular cuenta los registros que valen, y el recuadro también: el numerador del
 * modo sería 0. Con algo contra qué medir, el avance con el nombre de su modo.
 */
export function pdtpCountedMetric(data: Pick<PdtpActivityCalculation, "counting" | "indicatorMode" | "numerator" | "denominator" | "records">): { label: string; value: number } {
  if (data.counting === "distinct_subjects") return { label: "Personas que cumplen", value: data.numerator }
  if (data.denominator === null) {
    return { label: "Registros que cuentan", value: data.records.filter((record) => record.status === "accepted").length }
  }
  if (data.indicatorMode === "closed_on_time") return { label: "Cerrados a tiempo", value: data.numerator }
  if (data.indicatorMode === "coverage") return { label: "Registros del mes", value: data.numerator }
  return { label: "Realizadas", value: data.numerator }
}

function CalculationView({ data }: { data: PdtpActivityCalculation }) {
  const empty = data.emptyReason ? EMPTY_COPY[data.emptyReason] : null
  const nominal = data.counting === "distinct_subjects"
  const unit = nominal ? "personas" : "unidades"
  const counted = pdtpCountedMetric(data)

  return (
    <div className="space-y-5">
      {/* El titular es el `summary` del servicio, tal cual: ya explica el caso (programa no activo, sin registros, sin población). */}
      <div>
        <p className="text-base font-medium text-[var(--color-text)]">{data.summary}</p>
        {data.met !== null && (
          <MetaBadge
            className="mt-1.5"
            dot
            meta={data.met
              ? { label: "Meta alcanzada", variant: "success" }
              : { label: "Meta no alcanzada", variant: "warning" }}
          />
        )}
      </div>

      {empty && (
        <EmptyState compact align="start" tone={empty.tone} title={empty.title} description={empty.description} />
      )}

      {!empty && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Metric label={counted.label} value={formatQty(counted.value)} />
          <Metric label={nominal ? "Personas del padrón" : "Programado"} value={data.denominator === null ? "—" : formatQty(data.denominator)} />
          <Metric label="Meta" value={data.targetPercent === null ? "—" : formatPercent(data.targetPercent)} />
          <Metric
            label="Mínimo para cumplir"
            value={data.threshold === null ? "—" : `${formatQty(data.threshold)} ${unit}`}
            hint={data.targetPercent !== null && data.denominator !== null ? "Población por meta, redondeado hacia arriba." : undefined}
          />
          <Metric label="Cobertura real" value={data.realPercent === null ? "—" : formatPercent(data.realPercent)} />
          {data.formal && (
            <Metric
              label="Aporte formal al PDTP"
              value={`${formatQty(data.formal.executed)} de ${formatQty(data.formal.planned)}`}
              hint="El programa registra si la meta se cumple, no el porcentaje."
            />
          )}
        </dl>
      )}

      <PendingSubjects data={data} />
      <RecordsList records={data.records} />
    </div>
  )
}

function PendingSubjects({ data }: { data: PdtpActivityCalculation }) {
  const count = data.pendingSubjects?.length ?? data.pendingSubjectCount
  if (!count) return null
  return (
    <section aria-labelledby="calc-pending-title">
      <h3 id="calc-pending-title" className="mb-1 text-sm font-semibold text-[var(--color-text)]">
        Pendientes ({count})
      </h3>
      {data.pendingSubjects ? (
        <ul className="grid gap-x-4 gap-y-0.5 text-sm text-[var(--color-text)] sm:grid-cols-2">
          {data.pendingSubjects.map((subject) => <li key={subject.subjectKey}>{subject.label}</li>)}
        </ul>
      ) : (
        <p className="text-sm text-[var(--color-text-muted)]">
          Faltan {count} {count === 1 ? "persona" : "personas"}. Tu perfil no permite ver sus nombres.
        </p>
      )}
    </section>
  )
}

function RecordsList({ records }: { records: PdtpCalculationRecord[] }) {
  const [filter, setFilter] = React.useState<PdtpCalculationRecordStatus | "all">("all")
  const [shown, setShown] = React.useState(RECORDS_PAGE)

  const counts = React.useMemo(() => {
    const result: Record<PdtpCalculationRecordStatus, number> = { accepted: 0, rejected: 0, duplicate: 0, pending: 0, revoked: 0 }
    for (const record of records) result[record.status] += 1
    return result
  }, [records])

  if (records.length === 0) return null

  const visible = filter === "all" ? records : records.filter((record) => record.status === filter)
  const present = RECORD_ORDER.filter((status) => counts[status] > 0)

  return (
    <section aria-labelledby="calc-records-title" className="space-y-2">
      <h3 id="calc-records-title" className="text-sm font-semibold text-[var(--color-text)]">Registros ({records.length})</h3>
      {present.length > 1 && (
        <ListingToolbar
          views={
            <ListingViews
              ariaLabel="Filtrar registros por resultado"
              onSelect={(key) => { setFilter(key as PdtpCalculationRecordStatus | "all"); setShown(RECORDS_PAGE) }}
              views={[
                { key: "all", label: "Todos", count: records.length, active: filter === "all" },
                ...present.map((status) => ({ key: status, label: PDTP_CALCULATION_RECORD_LABELS[status], count: counts[status], active: filter === status })),
              ]}
            />
          }
        />
      )}
      <ul className="divide-y divide-[var(--color-border)] rounded-[var(--radius-lg)] border border-[var(--color-border)]">
        {visible.slice(0, shown).map((record) => (
          <li key={record.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-[var(--color-text)]">{record.label}</p>
              {(record.occurredOn || record.subjectLabel) && (
                <p className="text-xs text-[var(--color-text-muted)]">
                  {[record.occurredOn ? formatDate(record.occurredOn) : null, record.subjectLabel].filter(Boolean).join(" · ")}
                </p>
              )}
              {record.reason && <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{record.reason}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <MetaBadge meta={{ label: PDTP_CALCULATION_RECORD_LABELS[record.status], variant: RECORD_VARIANT[record.status] }} size="sm" dot />
              {record.href && (
                <Button asChild size="sm" variant="ghost">
                  <Link href={record.href} aria-label={`Abrir el registro ${record.label}`}>
                    Abrir <ArrowRight size={14} aria-hidden />
                  </Link>
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {visible.length > shown && (
        <div className="flex justify-center">
          <Button type="button" size="sm" variant="secondary" onClick={() => setShown((value) => value + RECORDS_PAGE)}>
            Mostrar más ({visible.length - shown})
          </Button>
        </div>
      )}
    </section>
  )
}
