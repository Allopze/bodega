import Link from "next/link"
import { ArrowRight, GasPump, MapPin } from "@phosphor-icons/react/dist/ssr"
import { MetaBadge } from "@/components/states/state-badge"
import { EmptyState } from "@/components/ui/empty-state"
import { ExpiryStatus } from "@/components/ui/expiry-status"
import { PERFORMANCE_UNIT_LABELS } from "@/lib/combustibles/control/contracts"
import type { ResolvedFuelPeriod } from "@/lib/combustibles/period/types"
import type { FichaDocumentsSummary, FichaFuelSummary, FichaPositionSummary } from "@/lib/services/vehicle-ficha-summary"
import { formatDateTime, formatQty } from "@/lib/utils"
import { fuelPendingText } from "../_ficha/summary-text"
import { capitalize } from "./overview-model"
import { Muted, SummaryCard, Unavailable } from "./summary-card"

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
export function PositionCard({ position }: { position: FichaPositionSummary }) {
  const speed = Math.round(position.speedKph)
  const engine = position.stale || position.ignition === null ? null : position.ignition ? "motor encendido" : "motor apagado"
  const movement = !position.stale && speed > 0 ? `a ${speed} km/h` : null
  return (
    <SummaryCard title="Última posición" icon={<MapPin />} href="/flota/monitoreo" action="Ver en el mapa">
      <p>{capitalize([position.place ?? "Sin una localidad cerca", engine, movement].filter(Boolean).join(" · "))}</p>
      <Muted>
        GPS del {formatDateTime(position.reportedAt)}
        {position.stale && <span className="font-medium text-[var(--color-warning-ink)]"> · dato atrasado</span>}
      </Muted>
    </SummaryCard>
  )
}
