import type { ReactNode } from "react"
import { ChartDescriptionTip } from "@/components/charts/chart-description-tip"
import { StableHeadline } from "@/components/charts/stable-headline"

/**
 * Cabecera común de un gráfico del tablero, sin superficie propia (el panel la
 * pone): título, descripción, a la derecha un enlace o selector opcional y,
 * debajo, la cifra principal que responde la pregunta del gráfico.
 *
 * El título es `h3`: `e2e/densidad-kpi.spec.ts` cuenta los `h3` de grupo y los
 * gráficos siempre fueron `h3`.
 *
 * En un tablero compacto (`COMPACT_BOARD`, `components/dashboard/compact-board.ts`) los márgenes y la cifra se
 * achican y, desde `xl`, la descripción pasa a un ⓘ junto al título (sigue en el DOM para lectores de pantalla).
 */
export function ChartFrame({
  title,
  description,
  headline,
  aside,
  children,
}: {
  title: string
  description?: string
  /** Cifra principal + variación (p. ej. `<span>3</span> solicitudes en octubre <Delta/>`). */
  headline?: ReactNode
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <div data-chart-frame className="relative flex h-full min-w-0 flex-col p-5 board-compact:px-4 board-compact:py-3">
      <div className="flex items-start justify-between gap-3">
        {/* `pr-24`: en el tablero compacto «Ver datos» va arriba a la derecha (`ChartDataTable`). */}
        <div className="min-w-0 xl:board-compact:pr-24">
          <div className="flex min-h-6 items-center gap-1">
            <h3 className="text-eyebrow text-[var(--color-text)]">{title}</h3>
            {description && <ChartDescriptionTip description={description} title={title} />}
          </div>
          {description && <p className="mt-0.5 text-xs text-[var(--color-text-muted)] xl:board-compact:sr-only">{description}</p>}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
      {/* Al apuntar, cada gráfico reescribe el titular; `StableHeadline` impide que eso mueva el gráfico. */}
      {headline && <StableHeadline>{headline}</StableHeadline>}
      <div className="mt-4 min-w-0 flex-1 board-compact:mt-2">{children}</div>
    </div>
  )
}

/** La cifra grande de la cabecera: sans, tabular. */
export function ChartHeadlineValue({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "danger" }) {
  return (
    <span className={`text-[28px] font-semibold board-compact:text-xl leading-none tabular-nums tracking-tight ${tone === "danger" ? "text-[var(--color-danger-ink)]" : "text-[var(--color-text)]"}`}>
      {children}
    </span>
  )
}

/** Qué mide la cifra grande ("solicitudes en octubre"). */
export function ChartHeadlineCaption({ children }: { children: ReactNode }) {
  return <span className="text-sm text-[var(--color-text-muted)]">{children}</span>
}
