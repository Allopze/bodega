import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { FLEET_STATE_META, fleetStateKey } from "@/components/states/state-badge"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { resolveFuelPeriodForPage } from "@/lib/combustibles/period/server"
import { FUEL_PERIOD_PARAMS } from "@/lib/combustibles/period/types"
import { can } from "@/lib/auth/can"
import { equipmentDrawingKey, isTrackedEquipment, loadEquipmentDrawing } from "@/lib/fleet/equipment-drawings"
import { logger } from "@/lib/logger"
import { mantEquipmentFeatureLabels } from "@/lib/mantencion/features"
import { brandAndModel, meterName, remainingText } from "@/lib/mantencion/format"
import { vehicleFichaHref, withSearchParams, type VehicleFichaArea } from "@/lib/routing/vehicle-ficha"
import type { VehicleFichaVehicle } from "@/lib/services/vehicle-ficha"
import {
  loadFichaDocuments, loadFichaFuel, loadFichaMaintenance, loadFichaPosition, loadFichaState, loadFichaWork, type FichaMaintenanceSummary, type FichaStateSummary,
} from "@/lib/services/vehicle-ficha-summary"
import { listPersonalUsePeriods } from "@/lib/services/fleet-personal-use"
import { formatDate, todayInChile } from "@/lib/utils"
import { openVehicleFicha } from "./_ficha/access"
import { VehicleFichaEquipmentHold } from "./_ficha/equipment-hold-notice"
import { vehicleFichaBreadcrumb, vehicleFichaDescription, VehicleFichaEditAction, VehicleFichaPersonalUseBadge, VehicleFichaIdentity, VehicleFichaTabs } from "./_ficha/ficha-chrome"
import { loadNewOrderProps } from "./_ficha/new-order"
import { VehicleFichaEstado } from "./_estado/vehicle-estado-control"
import { DocumentsCard, FuelCard, PositionCard } from "./_resumen/area-cards"
import type { PreventiveSummary } from "./_resumen/preventive-card"
import { Unavailable } from "./_resumen/summary-card"
import { VehicleOverview } from "./_resumen/vehicle-overview"

export const metadata: Metadata = { title: "Vehículo" }

type SearchParams = Record<string, string | string[] | undefined>
type Loaded<T> = { ok: true; value: T } | { ok: false }

/** Si un área falla, las demás siguen disponibles y se mantiene el acceso a su detalle. */
async function attempt<T>(label: string, work: Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, value: await work }
  } catch (error) {
    logger.error(`[ficha-vehiculo] resumen: ${label} falló`, error)
    return { ok: false }
  }
}

/** Una sola área lleva directamente a su pestaña. El resumen respeta el mismo alcance por equipo. */
export default async function VehicleSummaryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const { id } = await params
  const sp = await searchParams
  const { session, ctx } = await openVehicleFicha(id)
  if (ctx.areas.length === 1) redirect(withSearchParams(vehicleFichaHref(id, ctx.areas[0]!), sp))
  const { vehicle } = ctx
  const has = (area: VehicleFichaArea) => ctx.areas.includes(area)
  const drawingKey = equipmentDrawingKey(vehicle)
  const fuelPeriod = has("combustible") ? await resolveFuelPeriodForPage(session, sp) : null
  const [state, maintenance, fuel, documents, position, newOrder, drawing, personalUsePeriods] = await Promise.all([
    has("flota") ? attempt("estado", loadFichaState(vehicle)) : null,
    has("mantencion") ? attempt("mantención", loadFichaMaintenance(session, id, ctx.hasMaintenanceProfile)) : null,
    fuelPeriod ? attempt("combustible", loadFichaFuel(session, id, fuelPeriod)) : null,
    has("flota") ? attempt("documentos", loadFichaDocuments(id)) : null,
    // Informativos: sin ellos la ficha sigue sirviendo, así que no dejan un aviso en pantalla.
    ctx.showsPosition ? attempt("posición", loadFichaPosition(session, id)) : null,
    has("mantencion") ? attempt("nueva orden", loadNewOrderProps(session, id, vehicle)) : null,
    drawingKey ? attempt("dibujo", loadEquipmentDrawing(drawingKey)) : null,
    listPersonalUsePeriods(id).catch(() => []),
  ])
  const unit = (maintenance?.ok && maintenance.value.unit) || "km"
  const work = has("mantencion") ? await attempt("órdenes", loadFichaWork(session, id, unit)) : null

  // Mismo contexto que al navegar con las pestañas, sin arrastrar modos de edición.
  const periodParams = Object.fromEntries(FUEL_PERIOD_PARAMS.map((key) => [key, sp[key]]))
  const flotaHref = withSearchParams(vehicleFichaHref(id, "flota"), periodParams)
  const maintenancePath = vehicleFichaHref(id, "mantencion")
  const maintenanceHref = withSearchParams(maintenancePath, periodParams)
  const body = mantEquipmentFeatureLabels(vehicle.features.filter((feature) => ["ampliroll", "pluma", "aljibe", "recolector"].includes(feature)))

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={ctx.label}
        inlineMobileActions
        description={vehicleFichaDescription(ctx)}
        breadcrumb={vehicleFichaBreadcrumb(ctx, "resumen")}
        actions={<><VehicleFichaPersonalUseBadge periods={personalUsePeriods} /><VehicleFichaEditAction ctx={ctx} /></>}
      />
      <VehicleFichaEquipmentHold vehicleId={vehicle.id} session={session} />
      <VehicleFichaIdentity ctx={ctx} />
      {vehicle.operationalStatus === "baja" && <VehicleFichaEstado vehicleId={vehicle.id} />}
      <VehicleFichaTabs ctx={ctx} active="resumen" />

      <VehicleOverview
        code={ctx.label}
        title={[brandAndModel(vehicle.brand, vehicle.model), vehicle.year, body].filter(Boolean).join(" · ")}
        tracked={isTrackedEquipment(vehicle)}
        drawing={drawing?.ok ? drawing.value : null}
        today={todayInChile()}
        unit={unit}
        work={work ? (work.ok ? work.value : "failed") : null}
        newOrder={newOrder?.ok ? newOrder.value : null}
        historyHref={maintenanceHref}
        preventive={maintenance && preventiveSummary(maintenance.ok ? maintenance.value : null, {
          canManage: can(session, "mant:equipment:manage"), vehicleId: id, href: maintenanceHref, editHref: withSearchParams(maintenancePath, { ...periodParams, editar: "plan" }),
        })}
        stateLine={state && <StateLine state={state.ok ? state.value : null} vehicle={vehicle} href={`${flotaHref}#historial-estado`} />}
        // El acceso a Flota ya incluye el alcance de la faena del vehículo.
        documents={documents && <DocumentsCard summary={documents.ok ? documents.value : null} href={`${flotaHref}#documentos`} canManage={can(session, "flota:manage_documents")} />}
        others={[
          fuel && fuelPeriod ? <FuelCard key="combustible" href={withSearchParams(vehicleFichaHref(id, "combustible"), sp)} summary={fuel.ok ? fuel.value : null} period={fuelPeriod} /> : null,
          position?.ok && position.value ? <PositionCard key="posicion" position={position.value} vehicleId={id} /> : null,
        ].filter((card) => card !== null)}
      />
    </PageContainer>
  )
}

/** «En reparación desde el 14-12-2026 · Cambio de neumáticos · Responsable: Juan · Historial de estado». */
function StateLine({ state, vehicle, href }: { state: FichaStateSummary | null; vehicle: VehicleFichaVehicle; href: string }) {
  if (!state) return <Unavailable />
  const parts = [
    state.since ? `${FLEET_STATE_META[fleetStateKey(vehicle)]?.label ?? "Estado actual"} desde el ${formatDate(state.since)}` : null,
    state.reason && state.status !== "operativo" ? state.reason : null,
    state.responsibleName ? `Responsable: ${state.responsibleName}` : "Sin responsable asignado",
  ].filter(Boolean)
  return <p>{parts.join(" · ")} · <Link href={href} className="font-medium text-[var(--color-primary-ink)] underline-offset-4 hover:underline">Historial de estado</Link></p>
}

/** La preventiva como la dibuja el Resumen: cuánto falta o, si el plan está incompleto, qué falta y a dónde ir a resolverlo. */
function preventiveSummary(summary: FichaMaintenanceSummary | null, options: { canManage: boolean; vehicleId: string; href: string; editHref: string }): PreventiveSummary {
  const base: PreventiveSummary = { state: null, unit: summary?.unit ?? "km", workshopDays: undefined, remaining: null, interval: null, progress: null, notice: null }
  if (!summary) return { ...base, notice: { title: "No se pudo cargar el resumen de esta área.", href: options.href, action: "Abrir mantención" } }
  const { status, unit } = summary
  if (!summary.inPlan || !status || !unit) {
    return { ...base, notice: {
      title: "Fuera del plan de mantención",
      description: options.canManage ? "Elige una pauta y registra la lectura inicial." : "El administrador de contrato de la faena puede incorporar el equipo.",
      href: options.canManage ? `/mantencion/equipos/incorporar?vehiculo=${encodeURIComponent(options.vehicleId)}` : options.href,
      action: options.canManage ? "Incorporar a Mantención" : "Consultar requisitos",
    } }
  }
  const missing: Partial<Record<typeof status.state, string>> = {
    sin_lecturas: `Falta la lectura inicial del ${meterName(unit)}.`,
    sin_pauta: "Falta asignar una pauta de mantención.",
    sin_preventiva: "Falta registrar la última mantención preventiva.",
  }
  const gap = missing[status.state]
  return {
    ...base,
    state: status.state,
    workshopDays: summary.workshop ? summary.workshop.daysStopped : undefined,
    remaining: gap || status.state === "baja" ? null : remainingText(status, unit) || null,
    interval: status.nextIntervalValue,
    progress: gap || status.state === "baja" ? null : summary.progress,
    notice: gap ? { title: gap, href: options.canManage ? options.editHref : options.href, action: options.canManage ? "Editar plan de mantención" : "Consultar plan y registros" } : null,
  }
}
