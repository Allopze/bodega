"use server"

import { revalidatePath } from "next/cache"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { sstDocuments, sstDocumentTypes } from "@/db/schema"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { RIOHS_DOCUMENT_TYPE_CODE, RIOHS_SECTION_IDS, sanitizeRiohsPages, type RiohsMetadata } from "@/lib/prevention/riohs"
import { updateDocumentMetadata } from "@/lib/services/prevention-documents-library"
import {
  saveRiohsConsultation,
  saveRiohsDtFiling,
  saveRiohsObservations,
  saveRiohsReview,
  type SaveRiohsFilingResult,
} from "@/lib/services/prevention-riohs-filings"
import type { ActionState } from "@/lib/validation/masters"
import { clientCtx, fail, REVALIDATE } from "./shared"

/**
 * Declara qué capítulos del contenido mínimo del DS 44 art. 58 contiene el
 * Reglamento Interno.
 *
 * Sin esto el gate de `publishDocumentVersion` sería una puerta sin llave: el
 * RIOHS no se podría publicar nunca porque nada permitiría declarar sus
 * capítulos.
 *
 * Fusiona en vez de reemplazar: `extraMetadata` es un jsonb compartido y
 * sobrescribirlo entero borraría cualquier otra clave del documento.
 */
export async function setRiohsSectionsAction(input: {
  documentId: string
  sections: string[]
  /** Página o capítulo del archivo por ítem. */
  pages?: Record<string, string>
}): Promise<ActionState> {
  const guard = await guardPermission("prevention:docs:manage")
  if (guard.error) return guard.error
  const session = guard.session

  if (!input?.documentId) return { ok: false, message: "Documento requerido." }
  const sections = (input.sections ?? []).filter((id) => RIOHS_SECTION_IDS.includes(id))

  try {
    const [doc] = await db
      .select({ id: sstDocuments.id, typeId: sstDocuments.typeId, extraMetadata: sstDocuments.extraMetadata })
      .from(sstDocuments)
      .where(eq(sstDocuments.id, input.documentId))
    if (!doc) return { ok: false, message: "Documento no encontrado." }

    // El checklist sólo tiene sentido en un RIOHS: en cualquier otro tipo
    // ensuciaría `extraMetadata` con una clave que nadie lee.
    if (!doc.typeId) return { ok: false, message: "El documento no tiene tipo documental asignado." }
    const [type] = await db
      .select({ code: sstDocumentTypes.code })
      .from(sstDocumentTypes)
      .where(eq(sstDocumentTypes.id, doc.typeId))
    if (type?.code !== RIOHS_DOCUMENT_TYPE_CODE) {
      return { ok: false, message: "El contenido mínimo del art. 58 sólo aplica al Reglamento Interno." }
    }

    const current = (doc.extraMetadata ?? {}) as RiohsMetadata & Record<string, unknown>
    await updateDocumentMetadata({
      input: { id: input.documentId, extraMetadata: { ...current, riohsSections: sections, riohsSectionPages: sanitizeRiohsPages(input.pages) } },
      ctx: await clientCtx(session),
      scope: resolveWorksiteScope(session),
      permissions: session.user.permissions,
    })

    revalidatePath(`${REVALIDATE}/${input.documentId}`)
    return { ok: true, message: "Contenido del reglamento actualizado." }
  } catch (e) {
    return fail(e)
  }
}

/* ── Tramitación del reglamento (GOB-02) ─────────────────────────────────────
 * Quien tramita es quien publica: `prevention:docs:publish` es el permiso que
 * hoy gobierna la publicación del RIOHS. El alcance lo acota el servicio. */

function text(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === "string" ? value : ""
}

async function runFilingStep(
  formData: FormData,
  operation: (args: {
    documentId: string
    ctx: Awaited<ReturnType<typeof clientCtx>>
    scope: ReturnType<typeof resolveWorksiteScope>
    permissions: readonly string[]
    input: Record<string, unknown>
  }) => Promise<SaveRiohsFilingResult>,
  input: Record<string, unknown>,
  successMessage: string,
): Promise<ActionState> {
  const guard = await guardPermission("prevention:docs:publish")
  if (guard.error) return guard.error
  const documentId = text(formData, "documentId")
  if (!documentId) return { ok: false, message: "Documento requerido." }
  try {
    const result = await operation({
      documentId,
      ctx: await clientCtx(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
      input,
    })
    revalidatePath(`${REVALIDATE}/${documentId}`)
    return { ok: true, message: result.warnings.length ? `${successMessage} ${result.warnings.join(" ")}.` : successMessage }
  } catch (e) {
    return fail(e)
  }
}

export async function saveRiohsConsultationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runFilingStep(formData, saveRiohsConsultation, {
    consultationSentOn: text(formData, "consultationSentOn"),
    recipients: formData.getAll("recipients").filter((value): value is string => typeof value === "string"),
    medium: text(formData, "medium"),
    effectiveFrom: text(formData, "effectiveFrom"),
  }, "Remisión registrada.")
}

export async function saveRiohsObservationsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runFilingStep(formData, saveRiohsObservations, {
    resolution: text(formData, "resolution"),
    summary: text(formData, "summary"),
  }, "Observaciones registradas.")
}

export async function saveRiohsDtFilingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runFilingStep(formData, saveRiohsDtFiling, {
    dtFiledOn: text(formData, "dtFiledOn"),
    dtFilingReference: text(formData, "dtFilingReference"),
    evidencePath: text(formData, "evidencePath"),
  }, "Ingreso en la Dirección del Trabajo registrado.")
}

export async function saveRiohsReviewAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return runFilingStep(formData, saveRiohsReview, {
    nextReviewDueOn: text(formData, "nextReviewDueOn"),
  }, "Próxima revisión registrada.")
}
