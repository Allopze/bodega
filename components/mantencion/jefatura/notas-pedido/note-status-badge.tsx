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
