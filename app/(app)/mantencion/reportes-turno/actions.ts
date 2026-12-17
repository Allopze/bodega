"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import { assertInspectionOperationEnabled, type InspectionAccess } from "@/lib/services/prevention-inspections"
import { discardIntakePage, registerIntakePage } from "@/lib/services/prevention-inspections/paper-intake"
import type { RegisterIntakePageInput } from "@/lib/services/prevention-inspections/paper-intake-types"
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

const QUEUE = "/mantencion/reportes-turno"

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): InspectionAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

/** La cola y la revisión se vuelven a leer, y también las bandejas de Inspecciones y Mantención que cuentan estos reportes. */
function revalidateQueue() {
  revalidateOperationalViews([QUEUE, "/prevencion/inspecciones", "/mantencion/panel"])
  revalidatePath(`${QUEUE}/[pageId]`, "page")
}

const text = z.string().max(4000).nullable()
const shortText = z.string().max(200).nullable()
const meter = z.string().max(20).nullable()
/** Una persona de la lista (`w:` trabajador, `u:` cuenta): los nombres no se escriben, se eligen. */
const personKey = z.string().regex(/^[wu]:\S{1,80}$/, "Elige a la persona de la lista.").nullable()

const registerSchema = z.object({
  pageId: z.string().min(1),
  vehicleId: z.string().min(1, "Elige el equipo del reporte."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Indica la fecha del turno."),
  folio: shortText,
  turno: shortText,
  area: shortText,
  operadorEntrante: personKey,
  operadorSaliente: personKey,
  horometroInicio: meter,
  horometroTermino: meter,
  controlMantencion: z.record(z.string(), z.string().max(200)),
  marks: z.array(z.object({
    itemId: z.string().min(1).max(100),
    result: z.enum(["conforming", "non_conforming", "not_applicable"]),
    comment: text,
  })).max(100),
  observaciones: text,
  solucionado: text,
  closing: z.object({
    result: z.enum(["operativo", "operativo_con_observaciones", "fuera_de_servicio"]),
    restrictions: text,
    signatures: z.object({ entrante: z.boolean(), saliente: z.boolean(), supervisor: z.boolean() }),
    supervisor: personKey,
  }),
})

/**
 * Registra la página revisada como el Reporte de Equipos del equipo y el día. El servicio exige
 * `execute` e `ingest`, valida contra la plantilla aprobada y deja la página pendiente si algo falla.
 * Devuelve la ejecución creada o completada y la siguiente página pendiente para «Registrar y siguiente».
 */
export async function registerIntakePageAction(input: RegisterIntakePageInput): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:ingest")
  if (guard.error) return guard.error
  try {
    await assertInspectionOperationEnabled()
    const parsed = registerSchema.parse(input)
    const result = await registerIntakePage(parsed, accessFromSession(guard.session))
    revalidateQueue()
    return { ok: true, data: { ...result } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo registrar el reporte.")
  }
}

const discardSchema = z.object({
  pageId: z.string().min(1),
  reason: z.string().trim().min(1, "Indica el motivo.").max(300),
})

export async function discardIntakePageAction(input: { pageId: string; reason: string }): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:ingest")
  if (guard.error) return guard.error
  try {
    await assertInspectionOperationEnabled()
    const parsed = discardSchema.parse(input)
    const result = await discardIntakePage(parsed, accessFromSession(guard.session))
    revalidateQueue()
    return { ok: true, data: { nextPendingPageId: result.nextPendingPageId } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo descartar la página.")
  }
}

/* ── Lector de letra: quién lee el encabezado (sólo administración) ─────────
 * Elegir un proveedor externo o guardar una llave de pago es configuración del
 * sistema: `admin:config`, no el permiso de quien sube los papeles. La pantalla
 * oculta el botón a los demás, pero esto es lo que autoriza.
 */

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

function revalidateReader() {
  forgetPaperReaderAvailability()
  revalidatePath(QUEUE)
  revalidatePath(`${QUEUE}/[pageId]`, "page")
}

export async function savePaperReaderSettingsAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardPermission("admin:config")
  if (guard.error || !guard.session) return { ok: false, message: "Sólo la administración configura el lector de letra." }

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
    logger.error("[reportes-turno/lector] no se pudo guardar", { code: error instanceof Error ? error.name : "UNKNOWN" })
    return { ok: false, message: "No se pudo guardar el lector de letra." }
  }
}

export async function clearPaperReaderSettingsAction(): Promise<ActionState> {
  const guard = await guardPermission("admin:config")
  if (guard.error || !guard.session) return { ok: false, message: "Sólo la administración configura el lector de letra." }
  try {
    await clearPaperReaderSettings({ userId: guard.session.user.id, userEmail: guard.session.user.email ?? undefined })
    revalidateReader()
    return { ok: true, message: "Vuelve el lector local del servidor." }
  } catch {
    logger.error("[reportes-turno/lector] no se pudo restaurar", { code: "PAPER_READER_CLEAR_FAILED" })
    return { ok: false, message: "No se pudo restaurar el lector de letra." }
  }
}

export async function testPaperReaderAction(): Promise<ActionState> {
  const guard = await guardPermission("admin:config")
  if (guard.error) return { ok: false, message: "Sólo la administración configura el lector de letra." }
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
