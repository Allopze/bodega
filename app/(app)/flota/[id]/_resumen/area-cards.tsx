import Link from "next/link"
import { ArrowRight, GasPump, MapPin } from "@phosphor-icons/react/dist/ssr"
import { LazyPositionMap } from "@/components/fleet/lazy-position-map"
import { MetaBadge } from "@/components/states/state-badge"
import { cardSurface } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { ExpiryStatus } from "@/components/ui/expiry-status"
import { PERFORMANCE_UNIT_LABELS } from "@/lib/combustibles/control/contracts"
import type { ResolvedFuelPeriod } from "@/lib/combustibles/period/types"
import { resolveMapStyleUrl } from "@/lib/maps/map-style"
import { gpsMonitoringHref } from "@/lib/routing/gps-monitoring"
import type { FichaDocumentsSummary, FichaFuelSummary, FichaPositionSummary } from "@/lib/services/vehicle-ficha-summary"
import { cn, formatDateTime, formatQty } from "@/lib/utils"
import { fuelPendingText } from "../_ficha/summary-text"
import { capitalize } from "./overview-model"
import { Muted, SummaryCard, SummaryCardAction, SummaryCardHeading, Unavailable } from "./summary-card"

/** Las tarjetas que no dependen del camión: se dibujan en el servidor y el Resumen sólo las ubica. */

/** Todos los vencimientos del equipo, del más urgente al más lejano. `null` = no se pudieron leer. */
export function DocumentsCard({ summary, href, canManage }: { summary: FichaDocumentsSummary | null; href: string; canManage: boolean }) {
  const empty = summary?.entries.length === 0
  return (
    <>
      <h2 className="mb-1 text-h3 text-[var(--color-text)]">Documentos</h2>
      {!summary && <Unavailable />}
      {empty && (
        <EmptyState compact align="start" as="p" className="p-0" title="Sin fechas de vencimiento"
          description={canManage ? "Registra las fechas para anticipar las renovaciones." : "Aún no se puede calcular la próxima renovación."} />
      )}
      {summary && !empty && (
        <ul className="divide-y divide-[var(--color-border)]">
          {summary.entries.map((entry) => (
            <li key={entry.documentType} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
              <span className="font-medium text-[var(--color-text)]">{entry.documentType}</span>
              <ExpiryStatus status={entry.status} warningDays={summary.warningDays} />
            </li>
          ))}
        </ul>
      )}
      <Link href={href} className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-primary-ink)] underline-offset-4 hover:underline">
        {canManage && empty ? "Gestionar vencimientos" : "Ver documentos"} <ArrowRight size={15} weight="bold" aria-hidden />
      </Link>
    </>
  )
}

const performanceNumber = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 2 })
const rangeNumber = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 1 })

export function FuelCard({ href, summary, period }: { href: string; summary: FichaFuelSummary | null; period: ResolvedFuelPeriod }) {
  const area = { title: "Combustible", icon: <GasPump /> }
  if (!summary) return <SummaryCard {...area} href={href} action="Abrir combustible"><Unavailable /></SummaryCard>

  const { vehicle, performance, pending } = summary
  const hasPending = pending.carga + pending.pedido + pending.caso > 0
  const hasMean = vehicle.unit && performance && performance.mean !== null
  const target = hasPending ? "pendiente-title" : hasMean ? "rendimiento" : "cargas"
  const action = hasPending ? "Revisar pendientes" : hasMean ? "Ver rendimiento" : "Revisar cargas"
  return (
    <SummaryCard {...area} href={`${href}#${target}`} action={action}>
      <FuelLine summary={summary} period={period} />
      <Muted>{hasPending ? capitalize(fuelPendingText(pending)) : "Sin revisiones pendientes"}</Muted>
    </SummaryCard>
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

/** Última posición del GPS. Un dato viejo se dice, y entonces sólo el lugar: del motor y la velocidad de hace horas no se puede hablar en presente. */
export function PositionCard({ position, vehicleId }: { position: FichaPositionSummary; vehicleId: string }) {
  const speed = Math.round(position.speedKph)
  const engine = position.stale || position.ignition === null ? null : position.ignition ? "motor encendido" : "motor apagado"
  const movement = !position.stale && speed > 0 ? `a ${speed} km/h` : null
  const place = position.place ?? "Sin una localidad cerca"
  const content = (
    <>
      <p>{capitalize([place, engine, movement].filter(Boolean).join(" · "))}</p>
      <Muted>
        GPS del {formatDateTime(position.reportedAt)}
        {position.stale && <span className="font-medium text-[var(--color-warning-ink)]"> · dato atrasado</span>}
      </Muted>
    </>
  )
  if (!resolveMapStyleUrl()) {
    return (
      <SummaryCard title="Última posición" icon={<MapPin />} href={gpsMonitoringHref(vehicleId)} action="Ver en el mapa">
        {content}
      </SummaryCard>
    )
  }
  return (
    <article className={cn(cardSurface("floating"), "group relative flex h-full min-w-0 flex-col overflow-hidden transition-colors hover:border-[var(--color-border-control)] sm:flex-row",
      "has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-[var(--color-primary)]")}>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3 p-4 md:p-5">
        <SummaryCardHeading title="Última posición" icon={<MapPin />} />
        <div className="grid w-full justify-items-start gap-1 text-sm [overflow-wrap:anywhere]">{content}</div>
        {/* El enlace cubre toda la tarjeta con su `::after`; la atribución del mapa (z-20) queda por encima. */}
        <Link href={gpsMonitoringHref(vehicleId)} className="mt-auto after:absolute after:inset-0 after:z-10 after:content-[''] focus-visible:outline-none">
          <SummaryCardAction action="Ver en el mapa" />
        </Link>
      </div>
      <LazyPositionMap
        className="h-40 w-full shrink-0 border-t border-[var(--color-border)] sm:h-auto sm:min-h-36 sm:w-[48%] sm:border-t-0 sm:border-l [&_.maplibregl-ctrl-bottom-right]:z-20"
        latitude={position.latitude}
        longitude={position.longitude}
        ignition={position.stale ? null : position.ignition}
        label={`Mapa: ${place}`}
      />
    </article>
  )
}
