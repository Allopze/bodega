import type { ReactNode } from "react"
import Link from "next/link"
import { redirect } from "next/navigation"
import { SlidersHorizontal } from "@phosphor-icons/react/dist/ssr"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { can, requirePermission } from "@/lib/auth/can"
import { isGlobalRole, serviceWorksiteScope } from "@/lib/auth/scope"
import { lastLogins, queryDetail, recentQueries, workerState, yearQueries } from "@/lib/fleet/tolls/board"
import { lastMonths, latestReception, reception } from "@/lib/fleet/tolls/lots"
import { operators } from "@/lib/fleet/tolls/options"
import { missingMonths } from "@/lib/fleet/tolls/queries"
import { tollSettingsStatus } from "@/lib/fleet/tolls/settings"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { addDaysToPlainDate, formatDateTime, todayInChile } from "@/lib/utils"
import { AccountsTable } from "./accounts"
import { ClearQueueButton, LiveRefresh, StopButton } from "./controls"
import { HistoryTable, QuerySheet } from "./history"
import { ImportButton } from "./import-dialog"
import { isActive, operatorName, queryTarget } from "./query-label"
import { ReceptionTable, YearLinks } from "./reception"
import { RunButton, type RunOptions } from "./run-dialog"

export const metadata = { title: "Consultas a los portales" }

const HISTORY = 40
/** Meses que se ofrecen al pedir una consulta: los portales no guardan mucho más. */
const OFFERED = 24

export default async function TollPortalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission("peajes:view").catch(() => redirect("/forbidden"))
  if (!(await isRouteOperational("/peajes/portales"))) redirect("/forbidden")
  const { anio, consulta } = await searchParams
  const today = todayInChile()
  const thisYear = today.slice(0, 4)
  const year = typeof anio === "string" && /^20\d\d$/.test(anio) && anio <= thisYear ? anio : thisYear
  const manage = can(session, "peajes:manage") && isGlobalRole(session)
  const canConfigure = can(session, "admin:toll_settings")
  const [cells, latest] = await Promise.all([reception(year, serviceWorksiteScope(session) === "all"), latestReception()])
  const received = latest.at ? `Últimos cobros recibidos el ${formatDateTime(latest.at)}.` : "Todavía no se reciben cobros."
  const header = (actions?: ReactNode) => (
    <PageHeader
      title="Consultas a los portales"
      breadcrumb={
        <Breadcrumbs
          items={[
            { label: "Control operacional", href: "/control-operacional" },
            { label: "Peajes", href: "/peajes" },
            { label: "Portales" },
          ]}
        />
      }
      description="Lo que se ha leído de cada concesionaria y lo que falta."
      actions={
        canConfigure ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary"><Link href="/admin/peajes"><SlidersHorizontal size={16} aria-hidden />Configurar portales</Link></Button>
            {actions}
          </div>
        ) : actions
      }
    />
  )
  if (!manage)
    return (
      <PageContainer>
        {header()}
        <Section title="Meses recibidos" detail={received} aside={<YearLinks year={year} current={thisYear} />}>
          <ReceptionTable year={year} today={today} cells={cells} />
        </Section>
      </PageContainer>
    )

  const [queries, history, logins, months, worker, settings, missing, detail] = await Promise.all([
    yearQueries(year),
    recentQueries(HISTORY),
    lastLogins(),
    lastMonths(),
    workerState(),
    tollSettingsStatus(),
    missingMonths(year, today),
    typeof consulta === "string" ? queryDetail(consulta) : null,
  ])
  const running = history.find((q) => q.status === "running")
  const waiting = history.filter((q) => q.status === "pending").length
  const offered: string[] = []
  for (let month = today.slice(0, 7); offered.length < OFFERED; month = addDaysToPlainDate(month + "-01", -1).slice(0, 7)) offered.push(month)
  const spent = history.flatMap((q) => (q.status === "done" && q.month && q.minutes ? [q.minutes] : [])).sort((a, b) => a - b)
  const busy = new Set(queries.filter(isActive).map((q) => q.month + q.account))
  const run: RunOptions = {
    year,
    missing: missing.filter((m) => !busy.has(m.month + m.account)).length,
    accounts: settings.accounts.map((key) => ({ key, name: operatorName(key), paused: settings.paused.includes(key) })),
    months: offered,
    lastMonth: offered[1]!,
    minutes: spent.length ? spent[Math.floor(spent.length / 2)]! : null,
  }
  const accounts = Object.entries(operators).map(([key, [name]]) => ({
    key,
    name,
    hasAccess: settings.accounts.includes(key),
    paused: settings.paused.includes(key),
    login: logins.get(key) ?? null,
    lastMonth: months.get(key) ?? null,
  }))
  return (
    <PageContainer>
      {header(<RunButton {...run} />)}
      {(running || waiting > 0) && <LiveRefresh seconds={detail && isActive(detail.row) ? 5 : 15} />}
      <div className="space-y-8">
        <div className="space-y-3">
          {!worker.alive && (
            <Callout tone={running || waiting ? "danger" : "warning"} title="El servicio que consulta los portales no responde">
              {worker.seenAt ? `Su última señal fue el ${formatDateTime(worker.seenAt)}. ` : "Nunca ha dado señales en este servidor. "}
              Lo que pidas queda en la cola y se atiende solo cuando vuelva.
            </Callout>
          )}
          <dl className="grid gap-px overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-border)] md:grid-cols-3">
            <Fact label="Consultando ahora" value={running ? `${operatorName(running.account)}, ${queryTarget(running).toLowerCase()}` : "Nada"}
              detail={running ? (running.stopping ? "Deteniendo la consulta" : (running.lastStep ?? "Abriendo el portal")) : worker.alive ? "El servicio está en marcha." : "El servicio no responde."}
              action={running && !running.stopping && <StopButton id={running.id} />} />
            <Fact label="En la cola" value={waiting === 0 ? "Vacía" : waiting === 1 ? "1 consulta" : `${waiting >= HISTORY - 1 ? "Más de " : ""}${waiting} consultas`}
              detail={waiting ? "Se atienden de a una." : run.missing ? `${run.missing === 1 ? "Falta 1 mes" : `Faltan ${run.missing} meses`} de ${year} por completar.` : `No falta nada de ${year}.`}
              action={waiting > 0 && <ClearQueueButton />} />
            <Fact label="Consulta mensual" value={settings.auto ? `Desde el día ${settings.day}, a las ${settings.hour}:00` : "Apagada"}
              detail={settings.auto ? "Pide el mes anterior y reintenta a diario hasta completarlo." : "Los meses se piden a mano."}
              action={canConfigure && <Link href="/admin/peajes#consulta-mensual" className="text-sm font-medium text-[var(--color-primary)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">{settings.auto ? "Cambiar" : "Programar"}</Link>} />
          </dl>
        </div>
        <Section title="Concesionarias">
          <AccountsTable rows={accounts} run={run} canConfigure={canConfigure} />
        </Section>
        <Section title="Meses recibidos" detail={received} aside={<div className="flex flex-wrap items-center gap-x-4 gap-y-2"><ImportButton /><YearLinks year={year} current={thisYear} /></div>}>
          <ReceptionTable year={year} today={today} cells={cells} queries={queries} access={settings.accounts} />
        </Section>
        <Section title="Historial de consultas" detail={history.length === HISTORY ? `Las ${HISTORY} más recientes.` : undefined}>
          <HistoryTable rows={history} />
        </Section>
      </div>
      <QuerySheet detail={detail} />
    </PageContainer>
  )
}

function Section({ title, detail, aside, children }: { title: string; detail?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="text-h2">{title}</h2>
          {detail && <p className="text-sm text-[var(--color-text-muted)]">{detail}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Fact({ label, value, detail, action }: { label: string; value: string; detail: string; action?: ReactNode }) {
  return (
    <div className="bg-[var(--color-surface)] px-4 py-3">
      <dt className="text-sm text-[var(--color-text-muted)]">{label}</dt>
      <dd className="mt-0.5">
        <span className="block text-base font-semibold text-[var(--color-text)]">{value}</span>
        <span className="block text-sm break-words text-[var(--color-text-muted)]">{detail}</span>
        {action && <span className="mt-1 block">{action}</span>}
      </dd>
    </div>
  )
}
