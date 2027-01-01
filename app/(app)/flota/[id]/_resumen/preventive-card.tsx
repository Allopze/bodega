"use client"

import type * as React from "react"
import Link from "next/link"
import { ArrowRight } from "@phosphor-icons/react"
import { EquipmentStateBadge } from "@/components/mantencion/jefatura/shared/equipment-state-badge"
import { Button } from "@/components/ui/button"
import { formatReading } from "@/lib/mantencion/format"
import type { MantEquipmentState, MantUnit } from "@/lib/mantencion/types"
import { cn, formatDate } from "@/lib/utils"

export interface PreventiveSummary {
  /** `null` fuera del plan: no hay estado de pauta que mostrar. */
  state: MantEquipmentState | null
  unit: MantUnit
  workshopDays: number | null | undefined
  /** «faltan 2.100 km». */
  remaining: string | null
  /** Servicio de la pauta que toca. */
  interval: number | null
  progress: { from: number; current: number; currentDate: string; next: number } | null
  /** Fuera del plan o con un dato que falta: qué pasa y a dónde ir a resolverlo. */
  notice: { title: string; description?: string; href: string; action: string } | null
}

/** Neutra al día: el color queda para lo que pide atención. */
const BAR: Partial<Record<MantEquipmentState, string>> = { vencida: "bg-[var(--color-danger)]", proxima: "bg-[var(--color-warning)]" }

/** Cuánto falta para la próxima preventiva, con su barra, y el estado del equipo al pie. */
export function PreventiveCard({ summary, footer, onCreate }: { summary: PreventiveSummary | null; footer: React.ReactNode; onCreate?: () => void }) {
  return (
    <>
      {summary && <Preventive summary={summary} onCreate={onCreate} />}
      {footer && <div className={cn("text-xs text-[var(--color-text-muted)]", summary && "mt-3 border-t border-[var(--color-border)] pt-3")}>{footer}</div>}
    </>
  )
}

function Preventive({ summary, onCreate }: { summary: PreventiveSummary; onCreate?: () => void }) {
  const { state, unit, progress, notice } = summary
  const due = state === "proxima" || state === "vencida"
  const share = progress ? Math.min(100, Math.max(0, ((progress.current - progress.from) / (progress.next - progress.from)) * 100)) : 0
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm">
          <span className={summary.remaining ? "text-[var(--color-text-muted)]" : "font-semibold text-[var(--color-text)]"}>Mantención preventiva</span>
          {summary.remaining && <> · <span className="font-semibold text-[var(--color-text)]">{summary.remaining}</span></>}
        </h2>
        {state && <EquipmentStateBadge state={state} workshop={summary.workshopDays === undefined ? null : { days: summary.workshopDays }} />}
      </div>
      {progress && (
        <>
          <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-[var(--color-surface-3)]" role="img" aria-label={`Va en ${formatReading(progress.current, unit)} de ${formatReading(progress.next, unit)}`}>
            <div className={cn("h-full rounded-full", (state && BAR[state]) ?? "bg-[var(--color-text-muted)]")} style={{ width: `${share}%` }} />
          </div>
          <div className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs tabular-nums text-[var(--color-text-muted)]">
            <span><span className="font-mono">{formatReading(progress.current, unit)}</span> al {formatDate(progress.currentDate)}</span>
            {/* «Toca la de 10.000 km a los 410.000 km»; si es la misma cifra se dice una vez. */}
            <span>{summary.interval !== null && summary.interval !== progress.next ? `Toca la de ${formatReading(summary.interval, unit)} a los ` : "Toca a los "}<span className="font-mono text-[var(--color-text)]">{formatReading(progress.next, unit)}</span></span>
          </div>
        </>
      )}
      {notice && (
        <div className="mt-2 text-sm">
          <p className="text-[var(--color-text)]">{notice.title}</p>
          {notice.description && <p className="text-[var(--color-text-muted)]">{notice.description}</p>}
          <Link href={notice.href} className="mt-1.5 inline-flex items-center gap-1.5 font-medium text-[var(--color-primary-ink)] underline-offset-4 hover:underline">{notice.action} <ArrowRight size={15} weight="bold" aria-hidden /></Link>
        </div>
      )}
      {due && onCreate && <Button variant="secondary" size="sm" className="mt-3" aria-haspopup="dialog" onClick={onCreate}>Crear orden de mantención</Button>}
    </>
  )
}
