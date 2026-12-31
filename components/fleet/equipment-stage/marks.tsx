import type { EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import { cn } from "@/lib/utils"

/** Lo que dice el color de una pieza: la falla detiene el equipo, o el equipo puede seguir trabajando con ella. */
export type SystemMark = "stopped" | "working"
export type SystemMarks = ReadonlyMap<EquipmentSystem, SystemMark>

export const SYSTEM_MARK_LABELS: Record<SystemMark, string> = {
  stopped: "Detiene el equipo",
  working: "Puede seguir trabajando",
}

/**
 * Octágono rojo si la falla detiene el equipo, triángulo ámbar si no: la forma lo dice sin el color. El contorno y el signo del
 * triángulo van en `-ink`, porque el naranja solo no alcanza el contraste de un ícono que informa.
 */
export function SystemMarkIcon({ mark, className }: { mark: SystemMark | undefined; className?: string }) {
  if (!mark) return null
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={cn("size-4 shrink-0", className)}>
      {mark === "stopped" ? (
        <>
          <path d="M5.1 1h5.8L15 5.1v5.8L10.9 15H5.1L1 10.9V5.1z" fill="var(--color-danger)" />
          <path d="M8 4.3v4.4M8 11.3v.2" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M8 1.9 14.7 13.7H1.3z" fill="var(--color-signal)" stroke="var(--color-signal-ink)" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M8 6v3.4M8 11.4v.2" stroke="var(--color-signal-ink)" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  )
}
