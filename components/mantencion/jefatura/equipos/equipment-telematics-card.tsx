import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Callout } from "@/components/ui/callout"
import { DetailItem } from "@/components/ui/detail-item"
import { faultDescriptionEs } from "@/lib/integrations/visionlink/fault-labels"
import { EmptyState } from "@/components/ui/empty-state"
import { PriorityBadge, type Priority } from "@/components/ui/priority-badge"
import { formatNumber, plural } from "@/lib/mantencion/format"
import type { EquipmentFaultGroup, EquipmentTelematics } from "@/lib/services/mantencion/equipment-telematics"
import { formatDate, formatDateTime } from "@/lib/utils"
import { SectionCard } from "../shared/section-card"
import { NoBreak, ValueOnDate } from "./equipment-read-sections"

/** La gravedad ya llega en español (`severityLabel`); aquí sólo se elige el tono: Alta > Media > el resto, que va neutro. */
const SEVERITY_PRIORITY: Record<string, Priority> = { Alta: "critical", Media: "high", Baja: "low" }

/** Dato que Cat no entregó: se dice, no se pone un 0 que parecería una lectura real. */
const NO_DATA = <span className="font-normal text-[var(--color-text-subtle)]">Sin dato</span>

/** Un grupo es «el mismo» por la llave que le da la lectura (la tupla cruda con la que los agrupa), no por lo que se ve: dos grupos distintos pueden escribirse igual. */
const groupKey = (group: EquipmentFaultGroup) => group.key

/** Un valor con la fecha en que Cat lo midió; sin valor, «Sin dato» (la fecha de nada no se muestra). */
function measured(value: ReactNode | null, at: string | null): ReactNode {
  if (value === null) return NO_DATA
  return at ? <ValueOnDate value={value} date={at} /> : value
}

function FaultRow({ group, repeating }: { group: EquipmentFaultGroup; repeating: boolean }) {
  // Cat describe en inglés: arriba va el español del diccionario y, debajo, el código con el texto original,
  // que es con el que se busca el repuesto (UIUX-230). Sin traducción, el original va arriba; sin descripción, el código.
  const original = group.description.trim()
  const spanish = faultDescriptionEs(original)
  const headline = spanish ?? (original || group.code)
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <PriorityBadge priority={SEVERITY_PRIORITY[group.severity] ?? "low"} label={group.severity} />
        {repeating && <Badge variant="signal" size="sm">Se repite</Badge>}
        <span className="min-w-0 text-sm font-medium text-[var(--color-text)]">{headline}</span>
      </div>
      {headline !== group.code && (
        <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
          <span className="font-mono">{group.code}</span>
          {spanish && <> · <span lang="en">Cat: {original}</span></>}
        </p>
      )}
      <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
        {group.type} ·{" "}
        {plural(group.rows, "registro", "registros")} ·{" "}
        {repeating && <>{formatNumber(group.rows7d)} en 7 días · </>}
        {/* Entera: la fecha y la hora no se parten entre renglones en la columna angosta. */}
        <NoBreak>última {formatDateTime(group.lastAt)}</NoBreak>
      </p>
    </li>
  )
}

/**
 * Telemetría Cat (VisionLink) en la hoja de vida del equipo: si reporta, lo último que midió y las fallas de los
 * últimos 90 días agrupadas por código. Arriba van los grupos que se repiten (`repeating`, calculados sobre todos
 * los grupos), y debajo el resto de `faults` sin duplicar los que ya salieron.
 */
export function EquipmentTelematicsCard({ data }: { data: EquipmentTelematics }) {
  const repeatingKeys = new Set(data.repeating.map(groupKey))
  const rest = data.faults.filter((group) => !repeatingKeys.has(groupKey(group)))
  const rows = [
    ...data.repeating.map((group) => ({ group, repeating: true })),
    ...rest.map((group) => ({ group, repeating: false })),
  ]

  return (
    <SectionCard
      title="Telemetría Cat"
      action={data.subscription ? <span className="text-xs text-[var(--color-text-muted)]">Suscripción {data.subscription}</span> : undefined}
    >
      {data.snapshotStaleSince ? (
        // Foto vieja: no se sabe si el equipo reporta o si lo parado es el sync; se dice qué tan vieja es y nada más.
        <Callout tone="info" className="mb-3">
          Datos de VisionLink sin actualizar desde {formatDateTime(data.snapshotStaleSince)}
        </Callout>
      ) : data.notReporting && (
        <Callout tone="warning" className="mb-3">
          {data.lastSignalAt ? `Sin reportar desde ${formatDate(data.lastSignalAt)}` : "Sin reportar: Cat no registra ninguna señal del equipo."}
        </Callout>
      )}
      {/* Columnas por ancho de la tarjeta, no del viewport: va en la columna lateral de la ficha. */}
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-x-4 gap-y-3">
        <DetailItem
          layout="stacked"
          mono
          label="Horómetro Cat"
          value={measured(data.hourMeter === null ? null : <NoBreak>{formatNumber(data.hourMeter)} h</NoBreak>, data.hourMeterAt)}
        />
        <DetailItem
          layout="stacked"
          mono
          label="Estanque"
          value={measured(data.fuelLevelPct === null ? null : <NoBreak>{formatNumber(data.fuelLevelPct)} %</NoBreak>, data.fuelLevelAt)}
        />
        <DetailItem
          layout="stacked"
          mono
          label="Combustible total"
          value={data.lifetimeFuelLiters === null ? NO_DATA : <NoBreak>{formatNumber(data.lifetimeFuelLiters)} L</NoBreak>}
        />
        <DetailItem
          layout="stacked"
          className="col-span-full"
          label="Última ubicación"
          value={measured(data.address || null, data.locationAt)}
        />
      </dl>
      <div className="mt-4 border-t border-[var(--color-border)] pt-3">
        {rows.length === 0 ? (
          <EmptyState compact as="p" title="Sin fallas en los últimos 90 días" />
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="text-eyebrow">Fallas de los últimos 90 días</h3>
              {data.highCount7d > 0 && (
                <span className="text-xs font-semibold text-[var(--color-danger-ink)]">{plural(data.highCount7d, "alta", "altas")} en 7 días</span>
              )}
            </div>
            <ul aria-label="Fallas de los últimos 90 días" className="divide-y divide-[var(--color-border)]">
              {rows.map(({ group, repeating }, index) => <FaultRow key={`${index}:${groupKey(group)}`} group={group} repeating={repeating} />)}
            </ul>
          </>
        )}
      </div>
    </SectionCard>
  )
}
