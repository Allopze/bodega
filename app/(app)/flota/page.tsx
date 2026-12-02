import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { Callout } from "@/components/ui/callout"
import { CoverageNotice } from "@/components/charts/coverage-notice"
import { Button } from "@/components/ui/button"
import { ServerPagination } from "@/components/ui/server-pagination"
import { can, requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { fuelSourcesHref } from "@/lib/combustibles/coverage-notice"
import { FLEET_OVERVIEW_LOOKBACK_MONTHS, getFleetOverviewPage } from "@/lib/services/fleet"
import { listFleetWorksiteOptions } from "@/lib/services/fleet-worksite-options"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { addDaysToPlainDate, countOf, formatCLP, todayInChile, formatQty } from "@/lib/utils"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { TransferButton } from "@/components/fleet/transfer/transfer-button"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { FleetFilters } from "./fleet-filters"
import { FleetTable } from "./fleet-table"
import { FleetExportButton } from "./fleet-export-button"
import { fleetProviderGapSubject } from "./fleet-provider-gap"

export const metadata: Metadata = { title: "Vehículos" }

const formatNumber = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 1 })
const FLEET_PAGE_SIZE = 25

export default async function FlotaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  let session
  try { session = await requirePermission("flota:view") }
  catch { redirect("/forbidden") }
  const canViewCosts = can(session, "combustibles:view_costs")
  const canViewFuel = can(session, "combustibles:view")
  // «Trasladar equipos» está apagado de fábrica (lo enciende un administrador): sin el interruptor no hay botón.
  const canTransfer = can(session, "flota:transfer") && await isRouteOperational("/flota/traslados")

  const fleetSettings = await getFleetAdminSettings()
  const sp = await searchParams
  const filterEstado = typeof sp.estado === "string" ? sp.estado : undefined
  const filterResponsable = typeof sp.responsable === "string" ? sp.responsable : undefined
  const filterVencimiento = typeof sp.vencimiento === "string" ? sp.vencimiento : undefined
  const filterRevision = sp.revision === "estado" ? "estado" as const : undefined
  const filterUbicacion = sp.ubicacion === "confirmar" ? "confirmar" as const : undefined
  // Una faena que no está en el selector (fuera del alcance o inventada en la URL) se ignora.
  const worksiteOptions = await listFleetWorksiteOptions(resolveWorksiteScope(session))
  const filterFaena = typeof sp.faena === "string" && worksiteOptions.some((site) => site.id === sp.faena) ? sp.faena : undefined
  const q = typeof sp.q === "string" ? sp.q.slice(0, 160) : undefined
  const requestedPage = typeof sp.page === "string" && /^\d+$/.test(sp.page) ? Math.max(1, Number(sp.page)) : 1

  const warningDays = fleetSettings.warningDays
  // Las columnas de vencimiento son fechas civiles chilenas: medirlas con
  // `toISOString()` (siempre UTC) adelantaba el corte del día y marcaba como
  // vencido, entre las 20:00 y la medianoche, lo que vence hoy.
  const today = todayInChile()
  const warningWindowEnd = addDaysToPlainDate(today, warningDays)

  const filters = {
    operationalStatus: filterEstado,
    responsibleName: filterResponsable,
    expiry: filterVencimiento as "vencidos" | "proximos" | "al-dia" | undefined,
    revision: filterRevision,
    ubicacion: filterUbicacion,
    worksiteId: filterFaena,
    q,
  }
  const initialPageData = await getFleetOverviewPage(session, filters, { today, warningWindowEnd }, {
    offset: (requestedPage - 1) * FLEET_PAGE_SIZE,
    limit: FLEET_PAGE_SIZE,
  })
  const pagination = resolvePagination({ pageParam: sp.page, totalItems: initialPageData.total, pageSize: FLEET_PAGE_SIZE })
  const pageData = pagination.offset === initialPageData.offset
    ? initialPageData
    : await getFleetOverviewPage(session, filters, { today, warningWindowEnd }, {
        offset: pagination.offset,
        limit: pagination.limit,
      })
  const pageHref = (page: number) => buildPaginationHref("/flota", sp, page)

  // Extract unique filter options from vehicles
  const operationalStatuses = [...new Set(pageData.index.flatMap((v) => v.operationalStatus ? [v.operationalStatus] : []))]
  const responsibleUsers = [...new Map(
    pageData.index.filter((v) => v.responsibleName).map((v) => [v.responsibleName, { id: v.responsibleName!, name: v.responsibleName! }])
  ).values()]

  // Sobre el conjunto filtrado, no sobre el total: con un filtro activo la fila
  // de cifras contradecía a la tabla que tiene debajo.
  const active = pageData.summary.active
  const totalFuelAmount = pageData.summary.totalFuelAmount
  const totalLiters = pageData.summary.totalLiters

  const expiredVehicles = pageData.matching.filter((vehicle) => vehicle.nextExpiryDate && vehicle.nextExpiryDate < today)
  const expiringSoon = pageData.matching.filter((vehicle) =>
    vehicle.nextExpiryDate &&
    vehicle.nextExpiryDate >= today &&
    vehicle.nextExpiryDate <= warningWindowEnd,
  )
  // El servicio agrega combustible de los últimos 12 meses.
  const summaryStats: SummaryStat[] = [
    { key: "active", label: "Vehículos activos", value: active },
    ...(totalFuelAmount != null ? [{ key: "fuelCost", label: "Costo combustible (12 meses)", value: formatCLP(totalFuelAmount) }] : []),
    ...(totalLiters != null ? [{ key: "liters", label: "Litros registrados (12 meses)", value: formatNumber(totalLiters) }] : []),
  ]

  return (
    <PageContainer>
      <PageHeader
        title="Vehículos"
        description={canViewCosts && canViewFuel ? "Catálogo operativo de vehículos con costos de combustible autorizados, lecturas y vencimientos." : "Catálogo operativo de vehículos, lecturas y vencimientos."}
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Control operacional", href: "/control-operacional" },
            { label: "Vehículos" },
          ]} />
        }
        actions={<div className="flex items-center gap-2">
          {/* Exportar es opt-in con `flota:export` (decisión 2026-11-15), como en el resto de la plataforma. */}
          {can(session, "flota:export") && (
            <FleetExportButton filters={{ operationalStatus: filterEstado, responsibleName: filterResponsable, expiry: filterVencimiento as "vencidos" | "proximos" | "al-dia" | undefined, revision: filterRevision, ubicacion: filterUbicacion, worksiteId: filterFaena, q }} />
          )}
          {/* El botón lleva al padrón, así que se guarda con el permiso del
              padrón y no con el de la decisión operativa. */}
          {can(session, "admin:fleet_vehicles") && (
            <Button asChild size="sm" variant="secondary">
              <Link href="/admin/flota-catalogos/vehiculos">Gestionar vehículos</Link>
            </Button>
          )}
          {canTransfer && <TransferButton />}
        </div>}
      />

      <SummaryBar stats={summaryStats} />

      {/* Meses de la ventana en que Copec no trajo datos (C-4): los totales de arriba no los incluyen. */}
      <CoverageNotice gapMonths={pageData.summary.providerGapMonths} subject={fleetProviderGapSubject(FLEET_OVERVIEW_LOOKBACK_MONTHS)} sourcesHref={fuelSourcesHref(session)} className="my-2" />

      {/* El aviso cuenta y lleva a la lista que cuenta lo mismo; antes enumeraba los
          códigos, que la tabla de abajo ni siquiera mostraba (auditoría 2026-11-13, F4). */}
      {(expiredVehicles.length > 0 || expiringSoon.length > 0) && (
        <div className="flex flex-col gap-2">
          {expiredVehicles.length > 0 && (
            <Callout tone="danger">
              <strong>{countOf(expiredVehicles.length, "vehículo", "vehículos")} con documentos vencidos.</strong>{" "}
              {filterVencimiento !== "vencidos" && (
                <Link href="/flota?vencimiento=vencidos" scroll={false} className="underline underline-offset-4">Ver los vencidos</Link>
              )}
            </Callout>
          )}
          {expiringSoon.length > 0 && (
            <Callout tone="warning">
              <strong>{countOf(expiringSoon.length, "vehículo", "vehículos")} con documentos por vencer en {warningDays} días.</strong>{" "}
              {filterVencimiento !== "proximos" && (
                <Link href="/flota?vencimiento=proximos" scroll={false} className="underline underline-offset-4">Ver los próximos</Link>
              )}
            </Callout>
          )}
        </div>
      )}

      {/* Sin tarjetas alrededor: los filtros son una barra y la tabla es la única superficie. */}
      <FleetFilters
        operationalStatuses={operationalStatuses}
        responsibleUsers={responsibleUsers}
        worksites={worksiteOptions}
        current={{ estado: filterEstado, responsable: filterResponsable, vencimiento: filterVencimiento, revision: filterRevision, ubicacion: filterUbicacion, faena: filterFaena, q }}
        warningDays={warningDays}
      />

      <FleetTable vehicles={pageData.rows} hasAnyVehicle={pageData.index.length > 0} canViewCosts={canViewCosts} canViewFuel={canViewFuel} today={today} warningDays={warningDays} />
      <ServerPagination pagination={pagination} hrefForPage={pageHref} />
    </PageContainer>
  )
}
