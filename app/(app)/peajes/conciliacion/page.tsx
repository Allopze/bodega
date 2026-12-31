import type { Session } from "next-auth"
import Link from "next/link"
import { redirect } from "next/navigation"
import { eq, sql } from "drizzle-orm"
import { FleetGpsMap } from "@/app/(app)/flota/monitoreo/fleet-gps-map"
import { Callout } from "@/components/ui/callout"
import { ExportButton } from "@/components/ui/export-button"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { PeriodControl } from "@/components/ui/period-control"
import { SectionNav } from "@/components/ui/section-nav"
import { db } from "@/db"
import { fleetGpsDriverMappings, systemSettings, tollPassages, workers } from "@/db/schema"
import { can, requirePermission } from "@/lib/auth/can"
import { canAccessWorksite, isGlobalRole, resolveWorksiteScope, serviceWorksiteScope } from "@/lib/auth/scope"
import { monthFullLabel } from "@/lib/combustibles/control/view-helpers"
import { operators, tariffUrl } from "@/lib/fleet/tolls/catalog"
import { latestReception } from "@/lib/fleet/tolls/lots"
import { monthRange } from "@/lib/fleet/tolls/months"
import { filterSchema, report, summary } from "@/lib/fleet/tolls/report"
import { currentCatalog } from "@/lib/fleet/tolls/sync"
import { tariffProblems, tariffState } from "@/lib/fleet/tolls/watch"
import { getFleetGpsHistory } from "@/lib/services/fleet-gps"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { listVisibleWorksites } from "@/lib/services/prevention-indicadores"
import { formatDateTime, MONTH_NAMES, todayInChile } from "@/lib/utils"
import { exportTolls } from "../export-actions"
import { TollFilters, TollTable } from "./views"

export const metadata = { title: "Conciliación de peajes" }

const PATH = "/peajes/conciliacion"
/** `detalle` cubre también los enlaces guardados de antes: «pasadas» y «conciliacion» eran dos vistas de lo mismo. */
const VIEWS = [
  { key: "detalle", label: "Detalle", href: PATH },
  { key: "faenas", label: "Por faena", href: PATH + "?vista=faenas" },
  { key: "vehiculos", label: "Por vehículo", href: PATH + "?vista=vehiculos" },
  { key: "concesionarias", label: "Por concesionaria", href: PATH + "?vista=concesionarias" },
]
const GROUPS = { faenas: "site", vehiculos: "plate", concesionarias: "operator" } as const
type Grouped = keyof typeof GROUPS

export default async function TollReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await requirePermission("peajes:view").catch(() => redirect("/forbidden"))
  if (!(await isRouteOperational(PATH))) redirect("/forbidden")
  const params = await searchParams
  const read = (key: string) => (typeof params[key] === "string" ? params[key] : "")
  const latest = await latestReception()
  const month = latest.month ?? todayInChile().slice(0, 7)
  const defaults = monthRange(month)
  const result = filterSchema.safeParse({
    from: read("desde") || defaults.from,
    to: read("hasta") || defaults.to,
    faena: read("faena"),
    patente: read("patente"),
    cuenta: read("cuenta"),
    estado: read("estado"),
  })
  const filters = result.success ? result.data : { ...defaults, faena: "", patente: "", cuenta: "", estado: "" }
  const manage = can(session, "peajes:manage") && isGlobalRole(session)
  const asked = read("vista")
  const grouped = asked in GROUPS ? (asked as Grouped) : null
  const [data, sites, [processed], tariffs, showMap] = await Promise.all([
    report(serviceWorksiteScope(session), filters),
    listVisibleWorksites(resolveWorksiteScope(session)),
    db.select().from(systemSettings).where(eq(systemSettings.key, "fleet.tolls.processed")),
    tariffState(),
    !grouped && can(session, "flota:view_gps_history") && isRouteOperational("/flota/monitoreo"),
  ])
  const problems = tariffProblems(tariffs)
  const last = Number(processed?.value.split("|")[1])
  const preliminary = data.coverage.some((c) => !c.official && (!filters.cuenta || c.account === filters.cuenta))
  const pendingPrices = data.lines.filter((l) => l.provider && l.estimate === null).length
  const selected = showMap && read("cruce") ? data.lines.find((l) => l.passageId === read("cruce")) : null
  return (
    <PageContainer>
      <PageHeader
        title="Conciliación de peajes"
        breadcrumb={
          <Breadcrumbs
            items={[
              { label: "Control operacional", href: "/control-operacional" },
              { label: "Peajes", href: "/peajes" },
              { label: "Conciliación" },
            ]}
          />
        }
        description="Los cruces que vio el GPS frente a los cobros recibidos."
        actions={
          <div className="flex flex-wrap gap-2">
            <PeriodControl
              mode="range"
              from={filters.from}
              to={filters.to}
              defaultRange={{ ...defaults, label: `${MONTH_NAMES[Number(month.slice(5)) - 1]} de ${month.slice(0, 4)}` }}
            />
            {can(session, "peajes:export") && <ExportButton action={exportTolls} filters={filters} />}
          </div>
        }
      />
      <SectionNav
        ariaLabel="Vistas de la conciliación"
        items={VIEWS}
        activeKey={grouped ?? "detalle"}
        carryParams={["desde", "hasta", "faena", "cuenta", "patente", "estado"]}
      />
      <div className="space-y-4">
        {!result.success && (
          <Callout role="alert">El período no sirve o supera los 366 días. Se muestra {monthFullLabel(month)}.</Callout>
        )}
        {manage && problems.length > 0 && (
          <Callout title="Hay tarifas que no se pudieron cargar">
            {problems.join(" ")}{" "}
            {can(session, "admin:toll_settings") && <Link className="underline" href="/admin/peajes#tarifas">Revisar tarifas</Link>}
          </Callout>
        )}
        {data.expiring.length > 0 && (
          <p className="text-sm text-[var(--color-text-muted)]">
            Puntos sin tarifa dentro de 30 días: {data.expiring.join(", ")}. Las nuevas se cargan solas cuando el MOP las publique.
          </p>
        )}
        {!data.coverage.length && latest.month && latest.month < filters.from && (
          <p role="status" className="text-sm text-[var(--color-text-muted)]">
            Todavía no se reciben cobros de este período.{" "}
            <Link className="underline" href={monthHref(params, latest.month)}>
              Ver {monthFullLabel(latest.month)}, el último mes con cobros
            </Link>
          </p>
        )}
        <details className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm">
          <summary className="min-h-11 cursor-pointer py-3 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
            Cobertura parcial · {data.gates.length} puntos activos · {preliminary ? "Cobros preliminares · " : ""}
            {pendingPrices > 0 ? pendingPrices + " sin valorizar · " : ""}
            {last ? "GPS procesado el " + formatDateTime(last) : "Procesamiento GPS pendiente"}
          </summary>
          <p className="mt-2">
            La estimación por GPS es un piloto y su precisión no está certificada. Un importe ausente no equivale a $0, y
            un cruce incierto queda pendiente. La diferencia considera sólo las pasadas conciliadas.
          </p>
          <p className="text-[var(--color-text-muted)]">{data.gates.join(" · ")}</p>
          <p className="mt-3">
            Tarifarios del MOP ·{" "}
            {Object.entries(operators)
              .filter(([key]) => !filters.cuenta || key === filters.cuenta)
              .map(([key, [name]], i) => (
                <span key={key}>
                  {i > 0 && " · "}
                  <a href={tariffs.accounts[key]?.url ?? tariffUrl(key)} target="_blank" rel="noreferrer" className="underline">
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
          filtersBar={<TollFilters filters={filters} sites={sites} plates={data.plates} />}
          showMap={showMap}
          grouped={grouped}
          groups={grouped ? summary(data.lines, GROUPS[grouped]) : []}
          lines={grouped ? [] : data.lines}
        />
      </div>
    </PageContainer>
  )
}

/** Conserva la vista y los filtros; sólo cambia el período al mes pedido. */
function monthHref(params: Record<string, string | string[] | undefined>, month: string) {
  const { from, to } = monthRange(month)
  const next = new URLSearchParams({ desde: from, hasta: to })
  for (const key of ["vista", "faena", "cuenta", "patente", "estado"])
    if (typeof params[key] === "string" && params[key]) next.set(key, params[key])
  return PATH + "?" + next
}

/** `passageId` sale del informe ya acotado al alcance, nunca directo de la URL. */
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
