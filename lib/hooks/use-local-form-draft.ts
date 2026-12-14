"use client"

import * as React from "react"
import {
  clearLocalFormDraft,
  readLocalFormDraft,
  writeLocalFormDraft,
  type LocalDraftMode,
  type LocalFormDraft,
} from "@/lib/pwa/local-form-draft"

export type LocalDraftStatus = "idle" | "saved" | "unavailable" | "sent"

/**
 * Borrador local de un formulario (OFF-2): restaura lo tecleado tras una recarga y lo guarda en el teléfono. No envía nada.
 *
 *   const draft = useLocalFormDraft({ formKey: "solicitud-nueva", userId })
 *   // draft.restored: el borrador vigente (tras hidratar), para sembrar el estado del formulario
 *   // al teclear:     draft.save({ nombre, cantidad }, submission.peek())
 *   // al confirmar:   draft.clear()   // latch: ningún guardado pendiente lo hace reaparecer
 *   // otro registro:  draft.rearm()
 *
 * Se lee en un efecto (no al renderizar) para que el HTML del servidor y el del navegador coincidan. `userId: null` +
 * `mode: "session"` para las páginas públicas.
 */
export function useLocalFormDraft({ formKey, userId, mode, maxAgeMs }: { formKey: string; userId: string | null; mode?: LocalDraftMode; maxAgeMs?: number }) {
  const [restored, setRestored] = React.useState<LocalFormDraft | null>(null)
  const [status, setStatus] = React.useState<LocalDraftStatus>("idle")
  const [savedAt, setSavedAt] = React.useState<string | null>(null)
  const latched = React.useRef(false)

  React.useEffect(() => {
    const found = readLocalFormDraft(formKey, { mode, userId, maxAgeMs })
    setRestored(found)
    if (found) {
      setStatus("saved")
      setSavedAt(found.savedAt)
    }
  }, [formKey, mode, userId, maxAgeMs])

  return React.useMemo(() => ({
    restored,
    status,
    savedAt,
    save(values: Record<string, unknown>, submissionId?: string | null) {
      if (latched.current) return
      const ok = writeLocalFormDraft(formKey, { mode, userId }, values, submissionId)
      setStatus(ok ? "saved" : "unavailable")
      if (ok) setSavedAt(new Date().toISOString())
    },
    /** El envío quedó confirmado: borra el borrador y no deja que un guardado tardío lo reviva. */
    clear() {
      latched.current = true
      clearLocalFormDraft(formKey, mode)
      setRestored(null)
      setStatus("sent")
      setSavedAt(null)
    },
    /** Empieza otro registro en el mismo formulario: vuelve a guardar. */
    rearm() {
      latched.current = false
      setStatus("idle")
    },
  }), [formKey, mode, userId, restored, status, savedAt])
}
