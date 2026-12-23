import type * as React from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowRight, Files, GasPump, IdentificationCard, Wrench } from "@phosphor-icons/react/dist/ssr"
import { EquipmentStateBadge } from "@/components/mantencion/jefatura/shared/equipment-state-badge"
import { MetaBadge } from "@/components/states/state-badge"
import { cardSurface, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { ExpiryStatus } from "@/components/ui/expiry-status"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { PERFORMANCE_UNIT_LABELS } from "@/lib/combustibles/control/contracts"
import { resolveFuelPeriodForPage } from "@/lib/combustibles/period/server"
import { FUEL_PERIOD_PARAMS, type ResolvedFuelPeriod } from "@/lib/combustibles/period/types"
import { can } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import { brandAndModel, dueText, meterName } from "@/lib/mantencion/format"
import { vehicleFichaHref, withSearchParams, type VehicleFichaArea } from "@/lib/routing/vehicle-ficha"
import {
  loadFichaDocuments,
  loadFichaFuel,
  loadFichaMaintenance,
  loadFichaState,
  type FichaDocumentsSummary,
  type FichaFuelSummary,
  type FichaMaintenanceSummary,
} from "@/lib/services/vehicle-ficha-summary"
import { cn, formatDate, formatQty } from "@/lib/utils"
import { openVehicleFicha } from "./_ficha/access"
import { fuelPendingText, openOrdersText } from "./_ficha/summary-text"
import { vehicleFichaBreadcrumb, vehicleFichaDescription, VehicleFichaEditAction, VehicleFichaPersonalUseBadge, VehicleFichaIdentity, VehicleFichaTabs } from "./_ficha/ficha-chrome"
import { VehicleFichaEstado } from "./_estado/vehicle-estado-control"
import { VehicleFichaEquipmentHold } from "./_ficha/equipment-hold-notice"
import { listPersonalUsePeriods } from "@/lib/services/fleet-personal-use"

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
  // Insignia «En uso personal» de la cabecera: informativa, no tumba la página si falla.
  const personalUsePeriods = await listPersonalUsePeriods(id).catch(() => [])

  const has = (area: VehicleFichaArea) => ctx.areas.includes(area)
  const fuelPeriod = has("combustible") ? await resolveFuelPeriodForPage(session, sp) : null
  const [state, maintenance, fuel, documents] = await Promise.all([
    has("flota") ? attempt("estado", loadFichaState(ctx.vehicle)) : null,
    has("mantencion") ? attempt("mantención", loadFichaMaintenance(session, id, ctx.hasMaintenanceProfile)) : null,
    fuelPeriod ? attempt("combustible", loadFichaFuel(session, id, fuelPeriod)) : null,
    has("flota") ? attempt("documentos", loadFichaDocuments(id)) : null,
  ])

  // Mismo contexto que al navegar con las pestañas, sin arrastrar modos de edición.
  const periodParams = Object.fromEntries(FUEL_PERIOD_PARAMS.map((key) => [key, sp[key]]))
  const flotaHref = withSearchParams(vehicleFichaHref(id, "flota"), periodParams)
  const { vehicle } = ctx
  const equipment = state?.ok ? [brandAndModel(vehicle.brand, state.value.model), state.value.year].filter(Boolean).join(" · ") : ""
  const canManagePlan = has("mantencion") && can(session, "mant:equipment:manage")
  // El acceso a Flota ya incluye el alcance de la faena del vehículo.
  const canManageDocuments = has("flota") && can(session, "flota:manage_documents")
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

      <ul aria-label="Resumen del equipo" className="grid gap-3 md:grid-cols-2 md:gap-4">
        {state && (
          <SummaryItem title="Equipo" icon={<IdentificationCard />} href={`${flotaHref}#historial-estado`} action="Historial de estado">
            {state.ok ? (
              <>
                {equipment && <p className="font-medium">{equipment}</p>}
                <Muted>{state.value.responsibleName ? `Responsable · ${state.value.responsibleName}` : "Sin responsable asignado"}</Muted>
                {state.value.since && <Muted>Estado actual desde el {formatDate(state.value.since)}</Muted>}
                {state.value.reason && state.value.status !== "operativo" && <p>{state.value.reason}</p>}
              </>
            ) : <Unavailable />}
          </SummaryItem>
        )}
        {maintenance && (
          <MaintenanceItem
            vehicleId={vehicle.id}
            periodParams={periodParams}
            summary={maintenance.ok ? maintenance.value : null}
            canManage={canManagePlan}
          />
        )}
        {fuel && fuelPeriod && (
          <FuelItem
            href={withSearchParams(vehicleFichaHref(id, "combustible"), sp)}
            summary={fuel.ok ? fuel.value : null}
            period={fuelPeriod}
          />
        )}
        {documents && (
          <SummaryItem
            title="Documentos"
            icon={<Files />}
            href={`${flotaHref}#documentos`}
            action={canManageDocuments && documents.ok && !documents.value.next ? "Gestionar vencimientos" : "Ver documentos"}
          >
            {documents.ok ? <DocumentsLine summary={documents.value} canManage={canManageDocuments} /> : <Unavailable />}
          </SummaryItem>
        )}
      </ul>
    </PageContainer>
  )
}

/** Toda la superficie lleva al mismo destino que el texto de acción. Sin controles anidados. */
function SummaryItem({ title, icon, action, href, children }: {
  title: string
  icon: React.ReactNode
  action: string
  href: string
  children: React.ReactNode
}) {
  return (
    <li className="min-w-0 md:last:odd:col-span-2">
      <Link
        href={href}
        className={cn(
          cardSurface("floating"),
          "group flex h-full flex-col items-start gap-3 p-4 md:p-5",
          "transition-colors hover:border-[var(--color-border-control)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
        )}
      >
        <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
          <span aria-hidden className="text-[var(--color-primary-ink)] [&>svg]:size-5">{icon}</span>
          {title}
        </CardTitle>
        <div className="grid w-full justify-items-start gap-1 text-sm [overflow-wrap:anywhere]">{children}</div>
        <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-primary-ink)] underline-offset-4 group-hover:underline group-focus-visible:underline">
          {action} <ArrowRight size={15} weight="bold" aria-hidden />
        </span>
      </Link>
    </li>
  )
}

function Unavailable() {
  return <p className="text-[var(--color-warning-ink)]">No se pudo cargar el resumen de esta área.</p>
}

function Muted({ children }: { children: React.ReactNode }) {
  return <p className="text-[var(--color-text-muted)]">{children}</p>
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function MaintenanceItem({ vehicleId, periodParams, summary, canManage }: {
  vehicleId: string
  periodParams: SearchParams
  summary: FichaMaintenanceSummary | null
  canManage: boolean
}) {
  const path = vehicleFichaHref(vehicleId, "mantencion")
  const base = withSearchParams(path, periodParams)
  const area = { title: "Mantención", icon: <Wrench /> }
  if (!summary) return <SummaryItem {...area} href={base} action="Abrir mantención"><Unavailable /></SummaryItem>

  const { status, unit, workshop } = summary
  const orders = openOrdersText(summary.openOrders)
  if (!summary.inPlan || !status || !unit) {
    return (
      <SummaryItem
        {...area}
        href={canManage ? `/mantencion/equipos/incorporar?vehiculo=${encodeURIComponent(vehicleId)}` : base}
        action={canManage ? "Incorporar a Mantención" : "Consultar requisitos"}
      >
        <EmptyState compact align="start" as="p" className="p-0" title="Fuera del plan de mantención"
          description={canManage ? "Elige una pauta y registra la lectura inicial." : "El administrador de contrato de la faena puede incorporar el equipo."} />
        {orders && summary.openOrders?.count ? <Muted>{capitalize(orders)}</Muted> : null}
      </SummaryItem>
    )
  }

  const missing: Partial<Record<typeof status.state, string>> = {
    sin_lecturas: `Falta la lectura inicial del ${meterName(unit)}.`,
    sin_pauta: "Falta asignar una pauta de mantención.",
    sin_preventiva: "Falta registrar la última mantención preventiva.",
  }
  const detail = missing[status.state] ?? (status.state === "baja" ? null : dueText(status, unit))
  const editPlan = canManage && missing[status.state] !== undefined
  return (
    <SummaryItem
      {...area}
      href={editPlan ? withSearchParams(path, { ...periodParams, editar: "plan" }) : base}
      action={editPlan ? "Editar plan de mantención" : "Consultar plan y registros"}
    >
      <EquipmentStateBadge state={status.state} workshop={workshop ? { days: workshop.daysStopped } : null} />
      {detail && <p>{detail}</p>}
      {orders && <Muted>{capitalize(orders)}</Muted>}
    </SummaryItem>
  )
}

const performanceNumber = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 2 })
const rangeNumber = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 1 })

function FuelItem({ href, summary, period }: { href: string; summary: FichaFuelSummary | null; period: ResolvedFuelPeriod }) {
  const area = { title: "Combustible", icon: <GasPump /> }
  if (!summary) return <SummaryItem {...area} href={href} action="Abrir combustible"><Unavailable /></SummaryItem>

  const { vehicle, performance, pending } = summary
  const hasPending = pending.carga + pending.pedido + pending.caso > 0
  const hasMean = vehicle.unit && performance && performance.mean !== null
  const target = hasPending ? "pendiente-title" : hasMean ? "rendimiento" : "cargas"
  const action = hasPending ? "Revisar pendientes" : hasMean ? "Ver rendimiento" : "Revisar cargas"
  return (
    <SummaryItem {...area} href={`${href}#${target}`} action={action}>
      <FuelLine summary={summary} period={period} />
      <Muted>{hasPending ? capitalize(fuelPendingText(pending)) : "Sin revisiones pendientes"}</Muted>
    </SummaryItem>
  )
}

function FuelLine({ summary, period }: { summary: FichaFuelSummary; period: ResolvedFuelPeriod }) {
  const { vehicle, performance } = summary
  if (!vehicle.unit) return <p>Este equipo no mide rendimiento.</p>
  if (!performance || performance.mean === null) {
    return <EmptyState compact align="start" as="p" className="p-0" title={`Sin rendimiento calculado en ${period.inLabel}`} />
  }
  const unit = PERFORMANCE_UNIT_LABELS[vehicle.unit]
  const { mean, normalRange: range } = performance
  const position = range ? (mean < range.low ? "bajo" : mean > range.high ? "sobre" : "dentro de") : null
  // Rinde peor con menos km/L o más L/h.
  const worse = range && (vehicle.unit === "km_per_liter" ? mean < range.low : mean > range.high)
  return (
    <>
      {worse && <MetaBadge meta={{ label: "Rinde peor que lo normal", variant: "warning" }} size="sm" />}
      <p>
        <span className="font-mono font-medium tabular-nums">{performanceNumber(mean)} {unit}</span> en {period.inLabel}
        {range ? `, ${position} su rango normal (${rangeNumber(range.low)} a ${rangeNumber(range.high)})` : ""}
      </p>
    </>
  )
}

function DocumentsLine({ summary, canManage }: { summary: FichaDocumentsSummary; canManage: boolean }) {
  if (!summary.next) return (
    <EmptyState compact align="start" as="p" className="p-0" title="Sin fechas de vencimiento"
      description={canManage ? "Registra las fechas para anticipar las renovaciones." : "Aún no se puede calcular la próxima renovación."} />
  )
  return <ExpiryStatus status={summary.next.status} subject={summary.next.documentType} warningDays={summary.warningDays} />
}
