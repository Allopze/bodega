import type { Session } from "next-auth"
import { getFleetGpsHistory } from "@/lib/services/fleet-gps"
import { FleetGpsMap } from "../monitoreo/fleet-gps-map"
import { redirect } from "next/navigation"
import { asc, desc, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  workers,
  fleetGpsDriverMappings,
  tollPassages,
  fuelVehicles,
  tollProfiles,
  systemSettings,
} from "@/db/schema"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { PeriodControl } from "@/components/ui/period-control"
import { ExportButton } from "@/components/ui/export-button"
import { can, requirePermission } from "@/lib/auth/can"
import { canAccessWorksite, resolveWorksiteScope, serviceWorksiteScope, isGlobalRole } from "@/lib/auth/scope"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { listVisibleWorksites } from "@/lib/services/prevention-indicadores"
import { todayInChile, formatDateTime } from "@/lib/utils"
import { filterSchema, report, summary } from "@/lib/fleet/tolls/report"
import { operators, tariffUrl } from "@/lib/fleet/tolls/catalog"
import { rateWatchKey } from "@/lib/fleet/tolls/watch"
import { latestReception, reception } from "@/lib/fleet/tolls/lots"
import { suggestProfiles } from "@/lib/fleet/tolls/suggestions"
import { monthFullLabel } from "@/lib/combustibles/control/view-helpers"
import { monthRange } from "@/lib/fleet/tolls/months"
import { currentCatalog } from "@/lib/fleet/tolls/sync"
import Link from "next/link"
import { missingMonths, queryBoard } from "@/lib/fleet/tolls/queries"
import { tollSettingsStatus } from "@/lib/fleet/tolls/settings"
import { exportTolls } from "./actions"
import { QueryControls, QueryTable } from "./queries"
import { ReceptionTable, YearLinks } from "./reception"
import { TollFilters, TollTable, Settings } from "./views"

export const metadata = { title: "Peajes" }
export default async function Peajes({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await requirePermission("flota:view_tolls").catch(() => redirect("/forbidden"))
  if (!(await isRouteOperational("/flota/peajes"))) redirect("/forbidden")
  const params = await searchParams
  const read = (key: string) => (typeof params[key] === "string" ? params[key] : "")
  const today = todayInChile()
  const defaults = { from: today.slice(0, 7) + "-01", to: today }
  const result = filterSchema.safeParse({
    from: read("desde") || defaults.from,
    to: read("hasta") || today,
    faena: read("faena"),
    patente: read("patente"),
    cuenta: read("cuenta"),
    estado: read("estado"),
  })
  const filters = result.success ? result.data : { ...defaults, faena: "", patente: "", cuenta: "", estado: "" }
  const manage = can(session, "flota:manage_tolls") && isGlobalRole(session)
  const mode = read("vista")
  const by = mode === "vehiculos" ? "plate" : mode === "concesionarias" ? "operator" : "site"
  const detail = mode === "pasadas" || mode === "conciliacion"
  const scope = serviceWorksiteScope(session)
  const [data, latest, sites, [marker], [watch]] = await Promise.all([
    report(scope, filters),
    latestReception(),
    listVisibleWorksites(resolveWorksiteScope(session)),
    db.select().from(systemSettings).where(eq(systemSettings.key, "fleet.tolls.processed")),
    db.select().from(systemSettings).where(eq(systemSettings.key, rateWatchKey)),
  ])
  const preliminary = data.coverage.some((c) => !c.official && (!filters.cuenta || c.account === filters.cuenta))
  const pendingPrices = data.lines.filter((l) => l.provider && l.estimate === null).length
  const config = manage && mode === "configuracion"
  const receiving = mode === "recepcion"
  const year = /^20\d\d$/.test(read("anio")) ? read("anio") : filters.from.slice(0, 4)
  const showMap =
    detail && can(session, "flota:view_gps_history") && (await isRouteOperational("/flota/monitoreo"))
  const selected = showMap && read("cruce") ? data.lines.find((l) => l.passageId === read("cruce")) : null
  const last = Number(marker?.value.split("|")[1])
  return (
    <PageContainer>
      <PageHeader
        title="Peajes"
        breadcrumb={
          <Breadcrumbs
            items={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Peajes" }]}
          />
        }
        description="Compara los cruces estimados por GPS con los cobros recibidos. La diferencia considera solo pasadas conciliadas."
        actions={
          receiving ? (
            <YearLinks year={year} current={today.slice(0, 4)} account={filters.cuenta} />
          ) : !config && (
            <div className="flex flex-wrap gap-2">
              <PeriodControl
                mode="range"
                from={filters.from}
                to={filters.to}
                defaultRange={{ ...defaults, label: "este mes" }}
              />
              {can(session, "flota:export") && <ExportButton action={exportTolls} filters={filters} />}
            </div>
          )
        }
      />
      <div className="space-y-4">
      <TollFilters filters={filters} sites={sites} plates={data.plates} manage={manage} mode={mode} />
      {!result.success && <p role="alert">Período inválido o mayor a 366 días. Se muestra el mes actual.</p>}
      {manage && watch?.value && <p role="status">{watch.value}</p>}
      {data.expiring.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Revisar vigencia de tarifas en los próximos 30 días · {data.expiring.join(", ")}
        </p>
      )}
      {!config && !receiving && !data.coverage.length && latest.month && latest.month < filters.from && (
        <p role="status" className="text-sm text-muted-foreground">
          Todavía no se reciben cobros de este período.{" "}
          <Link className="underline" href={periodHref(params, latest.month)}>
            Ver {monthFullLabel(latest.month)}, el último mes con cobros
          </Link>
        </p>
      )}
      {config ? (
        <Configuration today={today} vehicleId={read("equipo")} />
      ) : receiving ? (
        <Reception
          year={year}
          today={today}
          account={filters.cuenta}
          withTotals={scope === "all"}
          receivedAt={latest.at}
          manage={manage}
        />
      ) : (
        <>
          <details className="rounded-lg border bg-card px-4 py-3 text-sm">
            <summary className="min-h-11 cursor-pointer py-3 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
              Cobertura parcial · {data.gates.length} puntos activos ·{" "}
              {preliminary ? "Cobros preliminares · " : ""}
              {pendingPrices > 0 ? pendingPrices + " sin valorizar · " : ""}
              {last ? "GPS procesado el " + formatDateTime(last) : "Procesamiento GPS pendiente"}
            </summary>
            <p className="mt-2">
              Piloto sin precisión certificada. Los importes ausentes no equivalen a $0. Un cruce incierto queda
              pendiente.
            </p>
            <p className="text-muted-foreground">{data.gates.join(" · ")}</p>
            <p className="mt-3">
              Tarifarios del MOP ·{" "}
              {Object.entries(operators)
                .filter(([key]) => !filters.cuenta || key === filters.cuenta)
                .map(([key, [name]], i) => (
                  <span key={key}>
                    {i > 0 && " · "}
                    <a href={tariffUrl(key)} target="_blank" rel="noreferrer" className="underline">
                      {name}
                    </a>
                  </span>
                ))}
            </p>
          </details>
          {selected?.passageId && (
            <Crossing
              session={session}
              passageId={selected.passageId}
              title={[selected.plate, selected.point, selected.time].join(" · ")}
            />
          )}
          <TollTable
            showMap={showMap}
            mode={mode}
            groups={detail ? [] : summary(data.lines, by)}
            lines={detail ? data.lines.filter((l) => mode !== "pasadas" || l.provider) : []}
          />
        </>
      )}
      </div>
    </PageContainer>
  )
}
/** Conserva la vista y los filtros; sólo cambia el período al mes pedido. */
function periodHref(params: Record<string, string | string[] | undefined>, month: string) {
  const { from, to } = monthRange(month)
  const next = new URLSearchParams({ desde: from, hasta: to })
  for (const key of ["vista", "faena", "cuenta", "patente", "estado"])
    if (typeof params[key] === "string" && params[key]) next.set(key, params[key])
  return "/flota/peajes?" + next
}

async function Reception({
  year,
  today,
  account,
  withTotals,
  receivedAt,
  manage,
}: {
  year: string
  today: string
  account: string
  withTotals: boolean
  receivedAt: string | null
  manage: boolean
}) {
  const table = { year, today, account, receivedAt, cells: await reception(year, withTotals) }
  if (!manage) return <ReceptionTable {...table} />
  const [{ queries, workerAlive }, { accounts }, missing] = await Promise.all([
    queryBoard(year),
    tollSettingsStatus(),
    missingMonths(year, today),
  ])
  const shown = queries.filter((q) => !account || q.account === account)
  const busy = new Set(queries.filter((q) => q.status === "pending" || q.status === "running").map((q) => q.month + q.account))
  return (
    <div className="space-y-6">
      <ReceptionTable {...table} queries={shown} access={accounts}>
        <QueryControls
          year={year}
          missing={missing.filter((m) => !busy.has(m.month + m.account)).length}
          queries={queries}
          workerAlive={workerAlive}
        />
        {accounts.length === 0 && (
          <Link
            href="/flota/peajes?vista=configuracion"
            className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-2 sm:min-h-9"
          >
            Registrar el acceso a los portales
          </Link>
        )}
      </ReceptionTable>
      <QueryTable queries={shown} />
    </div>
  )
}

async function Configuration({ today, vehicleId }: { today: string; vehicleId: string }) {
  const vehicles = await db
    .select({ id: fuelVehicles.id, plate: fuelVehicles.plate })
    .from(fuelVehicles)
    .orderBy(asc(fuelVehicles.plate))
  const profiles = await db
    .select()
    .from(tollProfiles)
    .orderBy(desc(tollProfiles.since), desc(tollProfiles.createdAt))
  const [{ id, catalog }, suggestions, access] = await Promise.all([
    currentCatalog(),
    suggestProfiles(today),
    tollSettingsStatus(),
  ])
  return (
    <Settings
      access={access}
      suggestions={suggestions}
      today={today}
      selected={vehicleId}
      version={id}
      catalog={JSON.stringify(catalog, null, 2)}
      vehicles={vehicles.map((v) => ({
        ...v,
        profiles: profiles
          .filter((p) => p.vehicleId === v.id)
          .map((p) => ({ since: p.since, category: p.category, payment: p.payment })),
      }))}
    />
  )
}

// passageId is resolved from the scoped report above, never straight from the URL.
async function Crossing({ session, passageId, title }: { session: Session; passageId: string; title: string }) {
  const [result] = await db
    .select({ h: tollPassages, cutoff: sql<number>`extract(epoch from now())*1000 - 2592000000` })
    .from(tollPassages)
    .where(eq(tollPassages.id, passageId))
  if (!result) return null
  const { h, cutoff } = result
  const { catalog } = await currentCatalog()
  const p = catalog.points.find((g) => g.id === h.point)
  if (!p?.lon || !p.lat) return null
  const instant = Date.parse(h.instant)
  const history =
    instant < cutoff
      ? []
      : (
          await getFleetGpsHistory(
            session,
            h.vehicleId,
            new Date(instant - 120000).toISOString(),
            new Date(instant + 120000).toISOString(),
          )
        ).points
  const points = history.filter(
    (r) => r.provider === h.provider && todayInChile(r.occurredAt) === h.day && Date.parse(r.occurredAt) >= cutoff,
  )
  const ids = new Set(points.map((r) => r.driverMappingId))
  const [mappingId] = ids
  let driver = ""
  if (can(session, "flota:view_gps_driver") && ids.size === 1 && mappingId) {
    const [person] = await db
      .select({ first: workers.firstName, last: workers.lastName, site: workers.worksiteId })
      .from(fleetGpsDriverMappings)
      .innerJoin(workers, eq(workers.id, fleetGpsDriverMappings.workerId))
      .where(eq(fleetGpsDriverMappings.id, mappingId))
    if (person?.site && canAccessWorksite(session, person.site)) driver = [person.first, person.last].join(" ")
  }
  return (
    <section>
      <h2 className="mb-2 font-medium">
        {title}
        {driver && " · " + driver}
      </h2>
      <FleetGpsMap
        positions={[]}
        crossing={{ center: [p.lon, p.lat], path: points.map((r) => [r.longitude, r.latitude]) }}
      />
    </section>
  )
}
