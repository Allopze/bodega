"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { updateTemplate, resetTemplate, seedDefaultTemplates } from "@/lib/services/email-templates"
import { z } from "zod"
import type { ActionState } from "@/lib/validation/masters"

const templateSchema = z.object({
  subject:  z.string().trim().min(1, "El asunto es requerido").max(255, "Máximo 255 caracteres"),
  bodyHtml: z.string().trim().min(1, "El HTML es requerido"),
})

export async function updateTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:email_templates") }
  catch { return { ok: false, message: "Sin permisos" } }

  const key = formData.get("key")?.toString()
  if (!key) return { ok: false, message: "Falta la clave de la plantilla" }

  const raw = {
    subject:  formData.get("subject"),
    bodyHtml: formData.get("bodyHtml"),
  }

  const parsed = templateSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  try {
    await updateTemplate(key, parsed.data, session.user.id, session.user.email ?? undefined)
  } catch {
    return { ok: false, message: "No se pudo actualizar la plantilla" }
  }

  revalidatePath("/admin/plantillas")
  return { ok: true, message: "Plantilla actualizada" }
}

export async function resetTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:email_templates") }
  catch { return { ok: false, message: "Sin permisos" } }

  const key = formData.get("key")?.toString()
  if (!key) return { ok: false, message: "Falta la clave de la plantilla" }

  try {
    await resetTemplate(key, session.user.id, session.user.email ?? undefined)
  } catch {
    return { ok: false, message: "No se pudo restaurar la plantilla" }
  }

  revalidatePath("/admin/plantillas")
  return { ok: true, message: "Plantilla restaurada a su valor por defecto" }
}

/**
 * «Restaurar plantillas base»: crea sólo las que faltan, deja su auditoría y
 * dice cuántas creó (M25: antes decía «creadas» aunque no faltara ninguna).
 */
export async function seedTemplatesAction(): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:email_templates") }
  catch { return { ok: false, message: "Sin permisos" } }

  let created: string[]
  try {
    ({ created } = await seedDefaultTemplates({ userId: session.user.id, userEmail: session.user.email ?? undefined }))
  } catch {
    return { ok: false, message: "No se pudieron restaurar las plantillas base" }
  }

  revalidatePath("/admin/plantillas")
  if (created.length === 0) {
    return { ok: true, message: "No faltaba ninguna plantilla base: no se creó ninguna." }
  }
  return {
    ok: true,
    message: created.length === 1
      ? "Se creó 1 plantilla base que faltaba."
      : `Se crearon ${created.length} plantillas base que faltaban.`,
  }
}
