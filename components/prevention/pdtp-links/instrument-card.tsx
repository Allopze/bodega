import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { cn, countOf } from "@/lib/utils"
import type { PdtpInstrumentSummary } from "@/lib/services/pdtp/instrument-links-contract"
import { instrumentStatusVariant, instrumentWorksitesText } from "./labels"

/**
 * Un instrumento en una línea y media: qué es (código, nombre, versión), en qué estado está y
 * dónde rige. Lo usan el selector, el panel de la actividad y la sección del submódulo, así que
 * un mismo curso o plantilla se lee igual en los tres.
 *
 * `children` es la zona de acciones (a la derecha). El estado de un instrumento que todavía no
 * puede acreditar lleva además su razón en lenguaje de la persona (`enablementHint`).
 */
export function PdtpInstrumentCard({
  instrument,
  showLinkCount = true,
  showEvent = false,
  children,
  className,
}: {
  instrument: PdtpInstrumentSummary
  showLinkCount?: boolean
  /** Dice cuándo acredita («Acredita al revisar y cerrar una inspección»): una plantilla se vincula por ejecutar o por revisar. */
  showEvent?: boolean
  children?: React.ReactNode
  className?: string
}) {
  const worksites = instrumentWorksitesText(instrument.worksiteNames)
  return (
    <div className={cn("flex min-w-0 items-start justify-between gap-3", className)}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {instrument.code && (
            <span className="font-mono text-xs text-[var(--color-text-subtle)]">{instrument.code}</span>
          )}
          <span className="text-sm font-medium text-[var(--color-text)]">{instrument.name}</span>
          {instrument.versionLabel && (
            <span className="text-xs text-[var(--color-text-subtle)]">{instrument.versionLabel}</span>
          )}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--color-text-muted)]">
          <MetaBadge
            meta={{ label: instrument.statusLabel, variant: instrumentStatusVariant(instrument.status) }}
            size="sm"
            dot
          />
          <span>{instrument.kindLabel}</span>
          {worksites && <span>{worksites}</span>}
          {showLinkCount && instrument.activeLinkCount > 0 && (
            <span>{countOf(instrument.activeLinkCount, "vínculo vigente", "vínculos vigentes")}</span>
          )}
        </p>
        {showEvent && instrument.eventLabel && (
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">Acredita {instrument.eventLabel}</p>
        )}
        {instrument.status !== "usable" && instrument.enablementHint && (
          <p className="mt-1 text-xs text-[var(--color-warning-ink)]">{instrument.enablementHint}</p>
        )}
      </div>
      {children && <div className="flex shrink-0 items-center gap-1">{children}</div>}
    </div>
  )
}
