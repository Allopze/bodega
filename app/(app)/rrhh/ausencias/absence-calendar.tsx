import Link from "next/link"
import { CalendarCheck, CaretLeft, CaretRight, FirstAid, Hourglass, Stack, Sun, UserMinus } from "@phosphor-icons/react/dist/ssr"
import { ComplianceCalendar, type ComplianceStatusMeta } from "@/components/charts/compliance-calendar"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { absencePeriod } from "@/lib/hr/format"
import type { AbsenceCalendarRow } from "@/lib/services/hr/absences"
import { absenceDayStatus, buildAbsenceMonth, monthTitle, shiftMonth, type AbsenceDayStatus } from "./calendar-month"

const STATUSES: Record<AbsenceDayStatus, ComplianceStatusMeta> = {
  vacaciones: { label: "Vacaciones", icon: Sun, className: "bg-[var(--color-info-tint)] text-[var(--color-info-ink)]" },
  permiso: { label: "Permiso", icon: CalendarCheck, className: "bg-[var(--color-success-tint)] text-[var(--color-success-ink)]" },
  licencia: { label: "Licencia", icon: FirstAid, className: "bg-[var(--color-accent-tint)] text-[var(--color-accent-ink)]" },
  ausente: { label: "Ausente", icon: UserMinus, className: "bg-[var(--color-surface-2)] text-[var(--color-text-muted)] ring-1 ring-inset ring-[var(--color-border-control)]" },
  por_resolver: { label: "Por resolver", icon: Hourglass, className: "bg-[var(--color-signal-tint)] text-[var(--color-signal-ink)] ring-1 ring-inset ring-[var(--color-signal)]" },
  varias: { label: "Más de una el mismo día", icon: Stack, className: "bg-[var(--color-warning-tint)] text-[var(--color-warning-ink)]" },
  libre: { label: "Sin ausencia", icon: null, className: "" },
}

const LEGEND = (Object.keys(STATUSES) as AbsenceDayStatus[]).filter((status) => status !== "libre")

export function AbsenceCalendar({ month, rows, holidays, hrefForMonth, today, emptyDescription }: {
  month: string
  rows: AbsenceCalendarRow[]
  holidays: string[]
  hrefForMonth: (month: string) => string
  today: string
  emptyDescription: string
}) {
  const grid = buildAbsenceMonth(month, rows, holidays, today)
  const currentMonth = today.slice(0, 7)
  const title = monthTitle(month)

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="icon-sm">
          <Link href={hrefForMonth(shiftMonth(month, -1))} replace scroll={false} aria-label="Mes anterior"><CaretLeft aria-hidden /></Link>
        </Button>
        <h2 className="min-w-36 text-center text-sm font-semibold text-[var(--color-text)]">{title}</h2>
        <Button asChild variant="secondary" size="icon-sm">
          <Link href={hrefForMonth(shiftMonth(month, 1))} replace scroll={false} aria-label="Mes siguiente"><CaretRight aria-hidden /></Link>
        </Button>
        {month !== currentMonth && (
          <Button asChild variant="ghost" size="sm" className="min-h-11 sm:min-h-0">
            <Link href={hrefForMonth(currentMonth)} replace scroll={false}>Este mes</Link>
          </Button>
        )}
      </div>

      {grid.rows.length === 0 ? (
        <EmptyState compact title={`Sin ausencias en ${title.toLowerCase()}`} description={emptyDescription} />
      ) : (
        <>
          <div className="hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 xl:block">
            <ComplianceCalendar<AbsenceDayStatus>
              caption={`Ausencias por persona y día, ${title}`}
              rowHeader="Persona"
              columns={grid.columns}
              rows={grid.rows.map((row) => ({ id: row.id, label: row.name, labelText: `${row.name}, ${row.hint}`, cells: row.cells }))}
              statuses={STATUSES}
              legend={LEGEND.filter((status) => grid.present.has(status))}
              legendCounts={false}
              legendPlacement="top"
              fluid
            />
          </div>
          {/* Bajo 1280 px no caben 31 columnas: la misma información como lista. */}
          <ul className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:hidden">
            {grid.rows.map((row) => (
              <li key={row.id} className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                <p className="text-sm font-semibold text-[var(--color-text)]">{row.name}</p>
                <p className="text-xs text-[var(--color-text-subtle)]">{row.hint}</p>
                <ul className="mt-2 divide-y divide-[var(--color-border)]">
                  {row.absences.map((absence) => {
                    const meta = STATUSES[absenceDayStatus(absence)]
                    const Icon = meta.icon
                    return (
                      <li key={absence.id}>
                        <Link href={`/rrhh/ausencias/${absence.id}`} className="flex min-h-11 items-center gap-2 py-2 text-sm">
                          <span className={`flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] ${meta.className}`}>
                            {Icon ? <Icon className="size-3.5" weight="bold" aria-hidden /> : null}
                          </span>
                          <span className="min-w-0">
                            {absence.label}{absence.status === "solicitada" ? ", por resolver" : ""}
                            {/* Sin corte: el navegador parte las fechas en el guión («30-» / «12-2026»). */}
                            <span className="block whitespace-nowrap text-xs text-[var(--color-text-muted)]">{absencePeriod(absence)}</span>
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
