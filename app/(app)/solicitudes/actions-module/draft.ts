"use server"

import { requireAuth } from "@/lib/auth/can"
import { type ActionState } from "@/lib/validation/operations"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import { persistDraftCore } from "./draft-core"

const REVALIDATE = "/solicitudes"

/**
 * Borrador de solicitud. Desde 2026-08-07 solo existe para los tipos con
 * cotización (repuestos/servicios), que necesitan adjuntar cotizaciones antes
 * de enviar. EPP/otro se crean y envían en un solo paso (`submitRequest`).
 */
export async function saveDraft(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState & { requestId?: string; lastSavedAt?: string }> {
  let session
  try { session = await requireAuth() }
  catch { return { ok: false, message: "Debes iniciar sesión para crear solicitudes" } }

  const result = await persistDraftCore(session, formData)
  if (!result.ok) return result

  revalidateOperationalViews([REVALIDATE, `${REVALIDATE}/${result.requestId}`])
  // Se reenvían `message` y `data` de persistDraft: cuando algún archivo se
  // rechaza, ahí viaja el detalle y la lista `failedFiles`. Reconstruir el
  // estado acá con un "Borrador guardado" fijo se comía ese aviso entero.
  return {
    ok: true,
    message: result.message ?? "Borrador guardado",
    data: result.data,
    requestId: result.requestId,
    lastSavedAt: new Date().toISOString(),
  }
}

/**
 * Núcleo del borrador, **no** una Server Action (UIUX-42): recibe la sesión como
 * argumento, así que si se exportara desde este archivo `"use server"` quedaría
 * un id de acción cuyo primer argumento controla quien la invoca —bastaría un
 * `session` armado con permisos y faenas a gusto para pasar las comprobaciones—.
 * La sesión la deriva `saveDraft` con `requireAuth()`.
 */
