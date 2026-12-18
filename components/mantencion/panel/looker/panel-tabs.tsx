import Link from "next/link"
import { cn } from "@/lib/utils"
import { tabHref } from "@/lib/services/mantencion/looker/filter-hrefs"
import type { LookerTab } from "@/lib/services/mantencion/looker/types"

const PANEL = "/mantencion/panel"

export const PANEL_TABS: Array<{ value: LookerTab; label: string }> = [
  { value: "hoy", label: "Hoy" },
  { value: "planificacion", label: "Planificación" },
  { value: "correctivo", label: "Correctivo" },
  { value: "preventivo", label: "Preventivo" },
]

/** La pregunta que responde cada pestaña: va en una línea bajo las pestañas, igual en las cuatro. */
export const TAB_QUESTION: Record<LookerTab, string> = {
  hoy: "Lo pendiente hoy y el avance de órdenes, pautas, disponibilidad y reportes de turno.",
  planificacion: "¿Qué equipo necesita mantención y cuándo? Estado de hoy de cada equipo, sin período.",
  correctivo: "¿Qué se rompió, en qué equipo y cuánto trabajo costó en el período?",
  preventivo: "¿Se están cumpliendo las pautas y con qué evidencia?",
}

/**
 * Pestañas del Panel. Cada una es un enlace que lleva `pestana` y conserva la unidad, el período, la faena y el equipo de
 * la URL actual (`unidad`, `desde`, `hasta`, `faena`, `equipo`): quien eligió «por horas, enero a octubre» en una faena no
 * los pierde al cambiar de pestaña, y el equipo tampoco (UI-PAN-12). Los filtros propios de la pestaña que se deja
 * (frecuencia, `x_*`, página, estado, fechas y ficha) se reinician. Los valores viejos de la URL (`camiones`, `maquinas`)
 * los redirige la página.
 * No es un control de formulario.
 */
export function PanelTabs({ active, params }: { active: LookerTab; /** Los parámetros de la URL actual, tal como los entrega la página. */ params: Record<string, string | string[] | undefined> }) {
  return (
    <div className="mb-4">
      <nav
        aria-label="Secciones del panel de mantención"
        className="-mx-1 flex items-end gap-0 overflow-x-auto border-b border-[var(--color-border)] px-1"
      >
        {PANEL_TABS.map((tab) => {
          const isActive = tab.value === active
          return (
            <Link
              key={tab.value}
              href={tabHref(PANEL, tab.value, params)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "-mb-px inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3.5 text-sm font-medium sm:min-h-9",
                "transition-[color,border-color] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
                "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]",
                isActive
                  ? "border-[var(--color-text)] text-[var(--color-text)]"
                  : "border-transparent text-[var(--color-text-muted)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-text)]",
              )}
            >
              {tab.label}
            </Link>
          )
        })}
      </nav>
      <p className="mt-3 text-sm text-[var(--color-text-muted)]">{TAB_QUESTION[active]}</p>
    </div>
  )
}
