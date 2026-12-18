import { cn } from "@/lib/utils"

/**
 * Skeleton shimmer — matches layout shape, not a generic spinner in the center. Un solo efecto (el
 * barrido): antes llevaba además `animate-pulse`, dos movimientos a la vez, y el pulso seguía con
 * «reducir movimiento». Bajo esa preferencia el barrido queda quieto (`globals.css`, `@keyframes shimmer`).
 */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-skeleton=""
      className={cn(
        "rounded-[var(--radius)] bg-[var(--color-surface-2)]",
        "relative overflow-hidden",
        // Subtle shimmer sweep
        "after:absolute after:inset-0 after:-translate-x-full",
        "after:bg-gradient-to-r after:from-transparent after:via-[oklch(1_0_0/0.5)] after:to-transparent",
        "after:animate-[shimmer_1.5s_infinite]",
        className,
      )}
      {...props}
    />
  )
}

/** Row skeleton for table loading states */
function SkeletonRow({ cols = 4, className }: { cols?: number; className?: string }) {
  return (
    <div className={cn("flex items-center gap-4 py-3 px-4", className)}>
      {Array.from({ length: cols }).map((_, i) => (
        <Skeleton
          key={i}
          className="h-4"
          style={{ width: `${[20, 30, 25, 15][i % 4]}%` }}
        />
      ))}
    </div>
  )
}

/**
 * Page-level skeleton for initial load. Se anuncia como estado ocupado (`role="status"`,
 * `aria-busy` y «Cargando…» para el lector de pantalla): sin eso, la carga de una página
 * era muda para quien usa lector (UI-TRV-3). El texto va fuera de la lista dividida para
 * que el borde de `divide-y` no lo tome.
 */
function SkeletonPage({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">Cargando…</span>
      <div className="space-y-0 divide-y divide-[var(--color-border)]">
        {Array.from({ length: rows }).map((_, i) => (
          <SkeletonRow key={i} cols={4} />
        ))}
      </div>
    </div>
  )
}

export { Skeleton, SkeletonRow, SkeletonPage }
