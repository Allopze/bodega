import { WarningOctagon } from "@phosphor-icons/react/dist/ssr"
import { MetaBadge } from "@/components/states/state-badge"
import { NOTE_STATUS_TEXT, NOTE_STATUS_TONE } from "@/lib/mantencion/parts-note-status"
import type { PartsNoteStatus } from "@/lib/services/mantencion/parts/types"

/**
 * El estado de una nota de pedido (los nueve) con su tono: la insignia de la bandeja, de la ficha del equipo, de la OT y del
 * historial. Es la única forma de pintar un estado de nota en la web; el texto plano no lleva tono.
 */
export function NoteStatusBadge({ status }: { status: PartsNoteStatus }) {
  return <MetaBadge meta={{ label: NOTE_STATUS_TEXT[status], variant: NOTE_STATUS_TONE[status] }} size="sm" />
}

/**
 * La prioridad de una nota pendiente, dicha junto a su código y no como estado: «Equipo detenido» con ícono y texto en rojo;
 * «Urgente» en naranja. Sin píldora: el naranja de la insignia es de lo pendiente, y la urgencia no se confunde con un estado
 * normal (UI-NP-35).
 */
export function NotePriorityFlag({ kind }: { kind: "detenido" | "urgente" }) {
  if (kind === "detenido") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-danger-ink)]">
        <WarningOctagon aria-hidden className="size-3.5 shrink-0" />
        Equipo detenido
      </span>
    )
  }
  return <span className="text-xs font-semibold text-[var(--color-signal-ink)]">Urgente</span>
}
