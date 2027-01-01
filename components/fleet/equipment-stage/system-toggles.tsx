"use client"

import { EQUIPMENT_SYSTEMS, equipmentSystemLabel, type EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import { cn } from "@/lib/utils"
import { SystemMarkIcon, type SystemMarks } from "./marks"

const NO_MARKS: SystemMarks = new Map()

/**
 * Las partes del equipo como botones. Acompañan siempre al dibujo: en el teléfono una pieza es chica para el dedo, con teclado o lector
 * de pantalla el dibujo no basta, y un equipo sin dibujo se maneja sólo con esto.
 *
 * Seis en fila sólo si caben en su tarjeta, no según el ancho de la ventana; con marca necesitan un poco más.
 */
export function SystemToggles({ label, pressed, onToggle, marks = NO_MARKS, tracked = false, describedBy, disabled = false }: {
  label: string
  pressed: ReadonlySet<EquipmentSystem>
  onToggle: (system: EquipmentSystem) => void
  marks?: SystemMarks
  /** Equipo con orugas: «Orugas» en vez de «Neumáticos». */
  tracked?: boolean
  describedBy?: string
  disabled?: boolean
}) {
  return (
    <div className="@container">
      <div role="group" aria-label={label} aria-describedby={describedBy} className={cn("grid grid-cols-3 gap-1.5", marks.size > 0 ? "@xl:grid-cols-6" : "@lg:grid-cols-6")}>
        {EQUIPMENT_SYSTEMS.map((system) => {
          const isPressed = pressed.has(system)
          const mark = marks.get(system)
          return (
            <button
              key={system}
              type="button"
              aria-pressed={isPressed}
              disabled={disabled}
              onClick={() => onToggle(system)}
              className={cn(
                "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[var(--radius-md)] border px-1.5 text-xs font-medium transition-colors sm:min-h-9 pointer-coarse:min-h-11",
                "disabled:cursor-not-allowed disabled:opacity-60",
                isPressed
                  ? "border-[var(--color-primary)] bg-[var(--color-primary-tint)] text-[var(--color-primary-ink)]"
                  : "border-[var(--color-border-control)] bg-[var(--color-surface)] text-[var(--color-text)] enabled:hover:border-[var(--color-border-control-hover)] enabled:hover:bg-[var(--color-surface-2)]",
              )}
            >
              <SystemMarkIcon mark={mark} />
              {equipmentSystemLabel(system, { tracked })}
              {mark && <>{" "}<span className="sr-only">{mark === "stopped" ? "con una falla que detiene el equipo" : "con una falla"}</span></>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
