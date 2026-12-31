import { Badge } from "@/components/ui/badge"
import { compareExpiryUrgency, expiryRelativeText } from "@/lib/expiry"
import { MAINTENANCE_LABEL, workshopText, type PortalDocument, type PortalEquipment } from "@/lib/client-portal/equipment-view"
import { formatReading, remainingText } from "@/lib/mantencion/format"
import { cn, countOf, formatDate } from "@/lib/utils"

/**
 * Cómo se lee cada dato de un equipo en el portal del mandante. Lo normal va en texto corriente; el color queda para lo
 * que se sale de ahí, y siempre con palabras que lo digan.
 */

const TONE = {
  plain: "text-[var(--color-text)]",
  muted: "text-[var(--color-text-subtle)]",
  warning: "font-medium text-[var(--color-warning-ink)]",
  danger: "font-medium text-[var(--color-danger-ink)]",
} as const

function Datum({ tone = "plain", detail, children }: { tone?: keyof typeof TONE; detail?: string | null; children: React.ReactNode }) {
  return (
    <span className="inline-flex flex-col">
      <span className={cn("text-sm tabular-nums whitespace-nowrap", TONE[tone])}>{children}</span>
      {detail && <span className="text-xs whitespace-nowrap text-[var(--color-text-muted)]">{detail}</span>}
    </span>
  )
}

export function WorkshopStatus({ workshop, align = "start" }: Pick<PortalEquipment, "workshop"> & { align?: "start" | "end" }) {
  if (!workshop) return <Datum>Operativo</Datum>
  const { since, days } = workshop
  return (
    <span className={cn("inline-flex flex-col gap-1", align === "end" ? "items-end text-right" : "items-start")}>
      <Badge variant="signal">{workshopText(workshop)}</Badge>
      {since && (
        <span className="text-xs whitespace-nowrap text-[var(--color-text-muted)]">
          Desde el {formatDate(since)}{days ? ` (${countOf(days, "día")})` : ""}
        </span>
      )}
    </span>
  )
}

export function DocumentStatus({ document, warningDays }: { document: PortalDocument; warningDays: number }) {
  const { status } = document
  if (!status) return <Datum tone="muted">No corresponde</Datum>
  if (!status.expiresAt) return <Datum tone="muted">Sin información</Datum>
  const tone = status.state === "vencido" ? "danger" : status.state === "por_vencer" ? "warning" : "plain"
  return <Datum tone={tone} detail={tone === "plain" ? null : expiryRelativeText(status, warningDays)}>{formatDate(status.expiresAt)}</Datum>
}

export function MaintenanceStatus({ maintenance }: Pick<PortalEquipment, "maintenance">) {
  const { state, next, unit } = maintenance
  if (state === "sin_informacion") return <Datum tone="muted">{MAINTENANCE_LABEL[state]}</Datum>
  const tone = state === "vencida" ? "danger" : state === "proxima" ? "warning" : "plain"
  return <Datum tone={tone} detail={next && unit ? remainingText(next, unit) : null}>{MAINTENANCE_LABEL[state]}</Datum>
}

/** Los documentos en una frase para la tarjeta del teléfono: todos los vencidos o, si no hay, el que vence antes. */
export function DocumentsSummary({ documents, warningDays }: { documents: readonly PortalDocument[]; warningDays: number }) {
  const applicable = documents.flatMap((document) => (document.status ? [{ type: document.type, status: document.status }] : []))
    .sort((a, b) => compareExpiryUrgency(a.status, b.status))
  const [first] = applicable
  if (!first) return <span className={TONE.muted}>No corresponden</span>
  const expired = applicable.filter(({ status }) => status.state === "vencido")
  if (expired.length > 1) return <span className={TONE.danger}>Vencidos: {expired.map(({ type }) => type).join(", ")}</span>
  const relative = expiryRelativeText(first.status, warningDays)
  if (!relative) return <span className={TONE.muted}>Sin información</span>
  const tone = first.status.state === "vencido" ? "danger" : first.status.state === "por_vencer" ? "warning" : "plain"
  return <span className={TONE[tone]}>{first.type}: {relative}</span>
}

export function MaintenanceSummary({ maintenance: { state, next, unit } }: Pick<PortalEquipment, "maintenance">) {
  const tone = state === "vencida" ? "danger" : state === "proxima" ? "warning" : state === "al_dia" ? "plain" : "muted"
  return <span className={TONE[tone]}>{[MAINTENANCE_LABEL[state], next && unit ? remainingText(next, unit) : null].filter(Boolean).join(", ")}</span>
}

export function readingOn(date: string, reading: number, unit: PortalEquipment["maintenance"]["unit"]): string {
  return unit ? `${formatDate(date)}, con ${formatReading(reading, unit)}` : formatDate(date)
}
