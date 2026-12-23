"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Field } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useOperation } from "@/lib/hooks/use-operation"
import type { PdtpOccurrenceOutcomeValue } from "@/lib/prevention/pdtp"
import { pdtpPeriodFromChileDate } from "@/lib/services/pdtp/period"
import type { PdtpOutcomeDate } from "@/lib/services/pdtp/scheduled-outcome-options"
import { formatDate } from "@/lib/utils"
import { listPdtpScheduledOutcomeDatesAction, withdrawPdtpScheduledInstanceOutcomeAction } from "./actions"

type OutcomeDates = { dates: PdtpOutcomeDate[] | null; error: string | null }

/**
 * Las fechas que admiten «No aplica» o cancelación. Se piden al abrir el
 * diálogo y de nuevo cada vez que se abre: una solicitud recién enviada saca su
 * fecha de la lista.
 */
export function usePdtpOutcomeDates({ enabled, activityId, worksiteId }: { enabled: boolean; activityId: string; worksiteId: string }): OutcomeDates {
  const [loaded, setLoaded] = React.useState<OutcomeDates>({ dates: null, error: null })
  React.useEffect(() => {
    if (!enabled) return
    let cancelled = false
    setLoaded({ dates: null, error: null })
    listPdtpScheduledOutcomeDatesAction(activityId, worksiteId).then(
      (result) => {
        if (!cancelled) setLoaded(result.ok ? { dates: result.dates, error: null } : { dates: null, error: result.message })
      },
      () => {
        if (!cancelled) setLoaded({ dates: null, error: "No se pudieron cargar las fechas. Revisa la señal y vuelve a abrir esta ventana." })
      },
    )
    return () => { cancelled = true }
  }, [enabled, activityId, worksiteId])
  return loaded
}

/**
 * La fecha que queda elegida: la que tocó la persona; si no, la única que hay o
 * la de la semana que está mirando. Con varias y ninguna de esa semana no se
 * elige por ella.
 */
export function pdtpOutcomeDateFor(
  dates: readonly PdtpOutcomeDate[],
  chosen: string | null,
  viewed: { month: number; week: number },
): string {
  if (chosen && dates.some((date) => date.instanceId === chosen)) return chosen
  if (dates.length === 1) return dates[0]!.instanceId
  return dates.find((date) => {
    const period = pdtpPeriodFromChileDate(date.scheduledFor)
    return period?.month === viewed.month && period.week === viewed.week
  })?.instanceId ?? ""
}

/** «No aplica» no se declara sobre una fecha que todavía no llega; cancelar sí. */
export function pdtpOutcomeDatesFor(outcome: PdtpOccurrenceOutcomeValue, dates: readonly PdtpOutcomeDate[]): PdtpOutcomeDate[] {
  return dates.filter((date) => outcome === "cancelled" || !date.isFuture)
}

export function PdtpOutcomeDateField({ outcome, dates, error, value, onChange, canCancel }: {
  outcome: PdtpOccurrenceOutcomeValue
  /** Las del resultado elegido; `null` mientras cargan. */
  dates: PdtpOutcomeDate[] | null
  error: string | null
  value: string
  onChange: (instanceId: string) => void
  canCancel: boolean
}) {
  if (error) return <p role="alert" className="text-xs text-[var(--color-danger)]">{error}</p>
  if (!dates) return <p role="status" className="text-xs text-[var(--color-text-muted)]">Cargando fechas…</p>
  if (dates.length === 0) {
    return (
      <p role="status" className="text-xs text-[var(--color-text-muted)]">
        {outcome === "not_applicable"
          ? `Ninguna fecha que ya haya llegado está por hacer.${canCancel ? " Si sobra una futura, elige «Cancelar la fecha»." : ""}`
          : "No quedan fechas por quitar: están cumplidas, en revisión o en un mes cerrado."}
      </p>
    )
  }
  return (
    <Field label="Fecha" htmlFor="deviation-date">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="deviation-date" className="h-9 text-sm" aria-label="Fecha">
          <SelectValue placeholder="Elige la fecha" />
        </SelectTrigger>
        <SelectContent>
          {dates.map((date) => (
            <SelectItem key={date.instanceId} value={date.instanceId}>{formatDate(date.scheduledFor)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

/** Quien pidió el «No aplica» o la cancelación lo retira mientras sigue en revisión. */
export function PdtpOutcomeWithdrawButton({ requestId, scheduledFor }: { requestId: string; scheduledFor: string }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation({ feedback: "toast" })
  const date = formatDate(scheduledFor)
  const withdraw = () => {
    const formData = new FormData()
    formData.set("requestId", requestId)
    operation.run(async () => {
      const result = await withdrawPdtpScheduledInstanceOutcomeAction(formData)
      return result.ok ? { ok: true, message: "Solicitud retirada." } : result
    }, () => setOpen(false))
  }
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="mt-1 h-6 px-1.5 text-2xs"
        aria-label={`Retirar la solicitud del ${date}`}
        onClick={() => setOpen(true)}
      >
        Retirar
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Retirar solicitud"
        description={`La solicitud deja de esperar revisión y la fecha del ${date} se sigue exigiendo.`}
        confirmLabel="Retirar solicitud"
        variant="warning"
        loading={operation.pending}
        onConfirm={withdraw}
      />
    </>
  )
}
