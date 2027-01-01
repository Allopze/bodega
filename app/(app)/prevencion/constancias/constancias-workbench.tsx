"use client"

import * as React from "react"
import { useSafeShellHeader, useWorksiteFilterPresence } from "@/components/layout/header-context"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { MONTH_LABELS } from "@/lib/services/pdtp/constants"
import type { listPdtpConstanciaActivities } from "@/lib/services/prevention-pdtp"
import { PdtpDeviationForm } from "../pdtp/pdtp-deviation-form"
import { PdtpExecutionForm } from "../pdtp/pdtp-execution-form"
import { Card } from "@/components/ui/card"

type ConstanciaView = Awaited<ReturnType<typeof listPdtpConstanciaActivities>>
type Worksite = { id: string; name: string; code: string }

export function ConstanciasWorkbench({
  worksites, view, initialWorksiteId, initialActivityId, canExecute, registrableKeys,
}: {
  worksites: Worksite[]
  view: ConstanciaView
  initialWorksiteId: string
  /** `?actividad=`: la tarjeta a la que se llega desde Inicio o Mis pendientes. */
  initialActivityId?: string
  canExecute: boolean
  /**
   * PREV-I03: `faena|actividad` que esta persona puede marcar o declarar no hecha. Sin la lista
   * (Prevención) se ofrece en todas. El servidor rechaza igual.
   */
  registrableKeys?: readonly string[]
}) {
  useWorksiteFilterPresence()
  const registrable = React.useMemo(() => registrableKeys ? new Set(registrableKeys) : null, [registrableKeys])
  const { searchQuery } = useSafeShellHeader()
  const [status, setStatus] = React.useState("open")
  const [worksiteId, setWorksiteId] = React.useState(
    view && worksites.some((item) => item.id === initialWorksiteId) ? initialWorksiteId : "all",
  )
  const query = searchQuery.trim().toLocaleLowerCase("es-CL")
  const debts = React.useMemo(() => view?.debts ?? [], [view])

  const worksiteDebts = React.useMemo(
    () => worksiteId === "all" ? debts : debts.filter((row) => row.worksiteId === worksiteId),
    [debts, worksiteId],
  )
  const counts = React.useMemo(() => ({
    pending: worksiteDebts.filter((row) => row.status === "pending").length,
    overdue: worksiteDebts.filter((row) => row.status === "overdue").length,
  }), [worksiteDebts])

  const canRegister = (row: { worksiteId: string; activityId: string }) =>
    registrable === null || registrable.has(`${row.worksiteId}|${row.activityId}`)
  const rows = worksiteDebts.filter((row) => {
    if (status !== "open" && row.status !== status) return false
    if (!query) return true
    return [row.activityName, row.worksiteName, row.responsibleDisplay]
      .filter(Boolean).some((value) => String(value).toLocaleLowerCase("es-CL").includes(query))
  }).sort((a, b) => Number(canRegister(b)) - Number(canRegister(a)))

  const focusedRef = React.useRef<HTMLElement>(null)
  React.useEffect(() => {
    const card = focusedRef.current
    if (!card) return
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    card.scrollIntoView?.({ block: "center", behavior: reducedMotion ? "auto" : "smooth" })
    card.focus({ preventScroll: true })
  }, [initialActivityId])
  const firstFocused = rows.find((row) => row.activityId === initialActivityId)

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Constancias"
        description="Actividades del programa de trabajo preventivo que se cumplen dejando constancia: se hicieron o no se hicieron, con evidencia u observación."
        breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Programa de trabajo", href: "/prevencion/pdtp" }, { label: "Constancias" }]} />}
      />

      {!view ? (
        <EmptyState title="No hay un programa activo" description="Activa una versión del programa de trabajo preventivo para poder dejar constancias." />
      ) : (
        <>
          <div className="grid grid-cols-2 overflow-hidden border-y border-[var(--color-border)] sm:grid-cols-2">
            {[
              { key: "pending", label: "Pendientes", value: counts.pending, detail: "Dentro del mes en curso" },
              { key: "overdue", label: "Vencidas", value: counts.overdue, detail: "Meses anteriores sin marcar" },
            ].map((metric) => (
              <button key={metric.key} type="button" onClick={() => setStatus((current) => current === metric.key ? "open" : metric.key)} aria-pressed={status === metric.key} className="border-r border-[var(--color-border)] px-4 py-3 text-left hover:bg-[var(--color-surface-2)] aria-pressed:bg-[var(--color-primary-tint)]">
                <span className="text-eyebrow">{metric.label}</span>
                <strong className="mt-1 block font-mono text-xl tabular-nums">{metric.value}</strong>
                <span className="text-xs text-[var(--color-text-subtle)]">{metric.detail}</span>
              </button>
            ))}
          </div>

          {/* El estado se elige también en las dos cifras de arriba (doble control previo, se conserva). */}
          <ListingToolbar className="mb-0 mt-4">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-44" aria-label="Estado"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="open">Todas las deudas</SelectItem>
                <SelectItem value="pending">Pendientes</SelectItem>
                <SelectItem value="overdue">Vencidas</SelectItem>
              </SelectContent>
            </Select>
            <Select value={worksiteId} onValueChange={setWorksiteId}>
              <SelectTrigger className="w-56" aria-label="Faena"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Todas las faenas visibles</SelectItem>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
            </Select>
          </ListingToolbar>

          {debts.length === 0 ? (
            <EmptyState title="Sin deudas de constancia" description="Todas las actividades de constancia están al día en las faenas visibles." />
          ) : rows.length === 0 ? (
            <EmptyState compact title="No hay resultados con estos filtros" description="Cambia el estado, la faena o el texto del filtro superior." action={<Button type="button" variant="secondary" onClick={() => { setStatus("open"); setWorksiteId("all") }}>Limpiar filtros</Button>} />
          ) : (
            <Card className="mt-4 divide-y divide-[var(--color-border)] overflow-hidden">
              {rows.map((row) => (
                <article
                  key={`${row.programYear}:${row.activityId}:${row.worksiteId}`}
                  ref={row === firstFocused ? focusedRef : undefined}
                  tabIndex={row === firstFocused ? -1 : undefined}
                  aria-current={row.activityId === initialActivityId ? "true" : undefined}
                  className="grid gap-3 px-4 py-4 aria-[current=true]:bg-[var(--color-primary-tint)] lg:grid-cols-[minmax(0,1fr)_14rem_auto] lg:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <MetaBadge meta={{ label: `${row.status === "overdue" ? "Vencida" : "Pendiente"}`, variant: row.status === "overdue" ? "danger" : "warning" }} dot />
                      <span className="font-mono text-xs text-[var(--color-text-subtle)]">Actividad {row.n}</span>
                      <span className="text-xs text-[var(--color-text-subtle)]">{row.worksiteName}</span>
                      {/* PREV-C03.7: una deuda del año que se está cerrando se rotula
                          con su año; se marca contra el programa de ese año. */}
                      {view.closingYear === row.programYear && (
                        <MetaBadge meta={{ label: `PDTP ${row.programYear} · cierre pendiente`, variant: "outline" }} />
                      )}
                    </div>
                    <h2 className="mt-2 text-sm font-semibold text-[var(--color-text)]">{row.activityName}</h2>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                      Responsable: {row.responsibleDisplay}
                      {row.evidenceRequirement ? ` · Evidencia: ${row.evidenceRequirement}` : ""}
                    </p>
                  </div>
                  <div>
                    <p className="text-eyebrow">Mes que corresponde marcar</p>
                    <p className={row.status === "overdue" ? "mt-1 text-sm font-semibold text-[var(--color-danger)]" : "mt-1 text-sm text-[var(--color-text)]"}>
                      {row.overdueMonths > 1
                        ? `${row.overdueMonths} meses sin cumplir, desde ${MONTH_LABELS[row.dueMonth - 1]} ${row.programYear}`
                        : `${MONTH_LABELS[row.dueMonth - 1]} ${row.programYear}`}
                    </p>
                    {row.inReviewMonths.length > 0 && (
                      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                        {row.inReviewMonths.map((month) => MONTH_LABELS[month - 1]).join(", ")}: {row.inReviewMonths.length === 1 ? "enviada, espera aprobación" : "enviadas, esperan aprobación"}
                      </p>
                    )}
                    {row.rejected.map((item) => (
                      <p key={item.month} className="mt-1 text-xs text-[var(--color-danger)]">
                        {MONTH_LABELS[item.month - 1]}: rechazada.{item.reason ? ` Motivo: ${item.reason}` : ""}
                      </p>
                    ))}
                  </div>
                  {/* Marcarla o declarar que no se hizo es de quien responde por ella. */}
                  {canExecute && canRegister(row) && (
                    <div className="flex flex-wrap justify-end gap-2">
                      <PdtpExecutionForm
                        activityId={row.activityId}
                        activityN={row.n}
                        activityName={row.activityName}
                        worksiteId={row.worksiteId}
                        year={row.programYear}
                        defaultMonth={row.dueMonth}
                        defaultWeek={row.dueWeek}
                        effectiveFrom={row.effectiveFrom}
                        evidenceRequirement={row.evidenceRequirement}
                        manualEvidencePolicy={row.manualEvidencePolicy}
                        // Este workbench sólo lista actividades `mechanism:
                        // 'constancia'` (ver `listPdtpConstanciaActivities`
                        // en lib/services/pdtp/constancias.ts) — no viene en
                        // `PdtpConstanciaDebt` porque acá siempre es ese valor.
                        mechanism="constancia"
                      />
                      <PdtpDeviationForm
                        activityId={row.activityId}
                        activityN={row.n}
                        activityName={row.activityName}
                        worksiteId={row.worksiteId}
                        year={row.programYear}
                        defaultMonth={row.dueMonth}
                        defaultWeek={row.dueWeek}
                        canDeclareNotPerformed={canExecute}
                        canDeclareNotApplicable={canExecute}
                      />
                    </div>
                  )}
                </article>
              ))}
            </Card>
          )}
        </>
      )}
    </PageContainer>
  )
}
