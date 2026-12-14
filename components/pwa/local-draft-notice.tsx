import { SYNC_LABEL } from "@/lib/mantencion/client/sync-labels"
import type { LocalDraftStatus } from "@/lib/hooks/use-local-form-draft"
import { formatDateTime } from "@/lib/utils"

/**
 * Aviso honesto del borrador local (D51): «Guardado en este teléfono» no es «Enviado». Lo guardado NO se envía solo; la
 * persona tiene que enviarlo. No pinta nada mientras no hay borrador.
 */
export function LocalDraftNotice({ status, savedAt, place = "este teléfono" }: { status: LocalDraftStatus; savedAt?: string | null; /** Dónde queda guardado: en escritorio «este equipo». */ place?: string }) {
  if (status === "idle") return null
  const text =
    status === "sent"
      ? `${SYNC_LABEL.sent}.`
      : status === "unavailable"
        ? `No se pudo guardar en ${place}. Envíalo antes de cerrar la página.`
        : `Guardado en ${place}${savedAt ? ` (${formatDateTime(savedAt)})` : ""}. Aún no se envió: envíalo cuando termines.`
  return (
    <p role="status" aria-live="polite" className="text-xs text-muted">
      {text}
    </p>
  )
}
