"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { guardPermission } from "@/lib/auth/can"
import type { ActionState } from "@/lib/validation/prevention"
import { logger } from "@/lib/logger"
import { EncryptedSettingsError } from "@/lib/services/encrypted-settings"
import { PaperReaderError, testPaperReader } from "@/lib/services/inspection-forms/paper-reader-client"
import {
  clearPaperReaderSettings,
  loadPaperReaderSettings,
  PAPER_READER_EFFORTS,
  PAPER_READER_PROVIDERS,
  savePaperReaderSettings,
} from "@/lib/services/inspection-forms/paper-reader-settings"
import { forgetPaperReaderAvailability, kickPaperHeaderReads } from "@/lib/services/prevention-inspections/paper-header-reads"

/* ── Lector de letra: quién lee lo manuscrito de los Reportes de turno ──────
 * Elegir un proveedor externo o guardar una llave de pago es configuración del
 * sistema: `admin:config`, no el permiso de quien sube los papeles. El menú de
 * Administración oculta la página a los demás, pero esto es lo que autoriza.
 */

const ADMIN_PAGE = "/admin/lector-letra"
const QUEUE = "/mantencion/reportes-turno"
const DENIED = "Sólo la administración configura el lector de letra."

const readerSettingsSchema = z.object({
  provider: z.enum(PAPER_READER_PROVIDERS, { message: "Elige quién lee la letra." }),
  enabled: z.boolean(),
  model: z.string().trim().max(120, "El modelo es demasiado largo.").optional(),
  effort: z.enum(PAPER_READER_EFFORTS, { message: "Razonamiento inválido." }),
  autoRegister: z.boolean(),
  anthropicApiKey: z.string().trim().max(400, "La llave es demasiado larga.").optional(),
  commandcodeApiKey: z.string().trim().max(400, "La llave es demasiado larga.").optional(),
  clearAnthropicApiKey: z.boolean(),
  clearCommandcodeApiKey: z.boolean(),
})

const formText = (formData: FormData, name: string) => {
  const value = formData.get(name)
  return typeof value === "string" ? value.trim() : undefined
}

/** La página de configuración y la cola de Reportes de turno, que muestra lo que el lector propone. */
function revalidateReader() {
  forgetPaperReaderAvailability()
  revalidatePath(ADMIN_PAGE)
  revalidatePath(QUEUE)
  revalidatePath(`${QUEUE}/[pageId]`, "page")
}

export async function savePaperReaderSettingsAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardPermission("admin:config")
  if (guard.error || !guard.session) return { ok: false, message: DENIED }

  const parsed = readerSettingsSchema.safeParse({
    provider: formText(formData, "provider"),
    enabled: formData.get("syncEnabled") === "on",
    model: formText(formData, "model"),
    effort: formText(formData, "effort") ?? "",
    autoRegister: formData.get("autoRegister") === "on",
    anthropicApiKey: formText(formData, "anthropicApiKey"),
    commandcodeApiKey: formText(formData, "commandcodeApiKey"),
    clearAnthropicApiKey: formData.get("clearAnthropicApiKey") === "on",
    clearCommandcodeApiKey: formData.get("clearCommandcodeApiKey") === "on",
  })
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Configuración inválida." }
  const input = parsed.data
  if ((input.anthropicApiKey && input.clearAnthropicApiKey) || (input.commandcodeApiKey && input.clearCommandcodeApiKey)) {
    return { ok: false, message: "No se puede guardar una llave nueva y borrar la guardada a la vez." }
  }

  try {
    await savePaperReaderSettings(input, { userId: guard.session.user.id, userEmail: guard.session.user.email ?? undefined })
    revalidateReader()
    const stored = await loadPaperReaderSettings()
    // Lo que esperaba lector (o reintento) se lee con el proveedor nuevo.
    if (stored.config) kickPaperHeaderReads()
    const warning = stored.enabled && !stored.config
      ? stored.provider === "local"
        ? " El servidor no tiene lector local (PAPER_READER_URL): las páginas se teclean."
        : " Falta la llave: mientras no esté, las páginas se teclean."
      : ""
    return { ok: true, message: `Lector de letra guardado.${warning}` }
  } catch (error) {
    if (error instanceof EncryptedSettingsError) {
      return { ok: false, message: "Este servidor no tiene llavero de cifrado (DTE_SETTINGS_KEYRING): no se pueden guardar llaves." }
    }
    logger.error("[admin/lector-letra] no se pudo guardar", { code: error instanceof Error ? error.name : "UNKNOWN" })
    return { ok: false, message: "No se pudo guardar el lector de letra." }
  }
}

export async function clearPaperReaderSettingsAction(): Promise<ActionState> {
  const guard = await guardPermission("admin:config")
  if (guard.error || !guard.session) return { ok: false, message: DENIED }
  try {
    await clearPaperReaderSettings({ userId: guard.session.user.id, userEmail: guard.session.user.email ?? undefined })
    revalidateReader()
    return { ok: true, message: "Vuelve el lector local del servidor." }
  } catch {
    logger.error("[admin/lector-letra] no se pudo restaurar", { code: "PAPER_READER_CLEAR_FAILED" })
    return { ok: false, message: "No se pudo restaurar el lector de letra." }
  }
}

export async function testPaperReaderAction(): Promise<ActionState> {
  const guard = await guardPermission("admin:config")
  if (guard.error) return { ok: false, message: DENIED }
  const settings = await loadPaperReaderSettings()
  if (!settings.enabled) return { ok: false, message: "La lectura automática está apagada." }
  if (!settings.config) {
    return { ok: false, message: settings.provider === "local" ? "El servidor no tiene lector local (PAPER_READER_URL)." : "Falta guardar la llave." }
  }
  try {
    return { ok: true, message: await testPaperReader(settings.config) }
  } catch (error) {
    return { ok: false, message: error instanceof PaperReaderError ? error.message : "No se pudo probar el lector." }
  }
}
