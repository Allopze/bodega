import Link from "next/link"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import type { AdminSignal, AdminSignalTone } from "@/lib/services/admin-health"

/**
 * Fila de señales operativas del panel. Cada tile navega al área donde el
 * problema se arregla, que es lo que A1 exige de un KPI: si no cambia ninguna
 * decisión, no va arriba.
 *
 * No usa `KpiCard`: con `valueKind="text"` (todas las señales son una palabra de
 * estado) esa tarjeta pinta el valor en gris sea cual sea el tono, y «Sin
 * respaldo» o «Sin volumen» se veían igual que «Al día» (revisión 2026-12-19).
 * Aquí el estado va en una insignia del color de su gravedad (texto `-ink`
 * sobre fondo `-tint`, que pasa AA), el borde de la tarjeta acompaña y un
 * «Abrir X» deja claro que el tile lleva a su pantalla. Conserva `data-kpi-card`
 * y el enlace que envuelve la tarjeta: es el contrato de `densidad-kpi.spec.ts`.
 */

const TONE_BADGE: Record<AdminSignalTone, "success" | "warning" | "danger"> = {
  ok:       "success",
  warn:     "warning",
  critical: "danger",
}

const TONE_RING: Record<AdminSignalTone, string> = {
  ok:       "",
  warn:     "border-[var(--color-warning-line)]",
  critical: "border-[var(--color-danger)]",
}

export function AdminHealthCards({ signals }: { signals: AdminSignal[] }) {
  if (signals.length === 0) return null

  return (
    // "Señales operativas" y no "Estado de la plataforma": ese nombre ya lo
    // ocupa `lib/services/platform-health.ts` para otra cosa (conectividad de
    // la base, disco, escritura en almacenamiento) en /admin/modulos.
    // Dos columnas desde `sm`: en teléfono las cuatro tarjetas apiladas
    // ocupaban ~540 px; en dos columnas la mitad.
    <section aria-label="Señales operativas" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {signals.map((signal) => (
        <Link
          key={signal.id}
          href={signal.href}
          className="group block h-full rounded-[var(--radius-2xl)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        >
          <Card
            data-kpi-card=""
            data-tone={signal.tone}
            className={cn(
              "h-full transition-[background-color,border-color] duration-(--duration-fast) group-hover:bg-[var(--color-surface-2)]",
              TONE_RING[signal.tone],
            )}
          >
            <CardContent className="flex h-full flex-col gap-2 p-4">
              <p className="min-w-0 break-words text-xs font-medium text-[var(--color-text-subtle)]">{signal.label}</p>
              <div>
                <Badge variant={TONE_BADGE[signal.tone]} size="lg" dot>{signal.value}</Badge>
              </div>
              <p className="line-clamp-3 text-xs text-[var(--color-text-muted)]">{signal.detail}</p>
              <span className="mt-auto inline-flex items-center gap-1 pt-1 text-xs font-semibold text-[var(--color-primary-ink)] group-hover:underline">
                {signal.linkLabel}
                <ArrowRight size={12} aria-hidden />
              </span>
            </CardContent>
          </Card>
        </Link>
      ))}
    </section>
  )
}
