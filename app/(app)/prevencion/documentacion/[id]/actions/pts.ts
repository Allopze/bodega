"use server"

import { revalidatePath } from "next/cache"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { sstDocuments, sstDocumentTypes } from "@/db/schema"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  PTS_DOCUMENT_TYPE_CODE,
  PTS_SECTIONS,
  sanitizeNotApplicable,
  sanitizeSectionPages,
  type PtsMetadata,
} from "@/lib/prevention/document-sections"
import { updateDocumentMetadata } from "@/lib/services/prevention-documents-library"
import { setPtsEquipment } from "@/lib/services/prevention-documents/pts-equipment"
import { addPtsRiskLinks, removePtsRiskLink } from "@/lib/services/prevention-documents/pts-risks"
import type { ActionState } from "@/lib/validation/masters"
import { clientCtx, fail, REVALIDATE } from "../../actions/shared"

/**
 * GOB-25 y GOB-26: lo que un PTS declara. Se gobierna con `prevention:docs:manage`,
 * el permiso que ya edita el documento (clasificarlo, declarar el contenido del RIOHS).
 */

const PTS_SECTION_IDS: readonly string[] = PTS_SECTIONS.map((section) => section.id)

function revalidateDocument(documentId: string) {
  revalidatePath(`${REVALIDATE}/${documentId}`)
}

/**
 * Declara qué contenido mínimo trae el PTS y dónde está (página o capítulo del
 * archivo). Fusiona en `extraMetadata` en vez de reemplazarlo. La sección de
 * riesgos no se marca a mano: sale de los vínculos con la MIPER.
 */
export async function setPtsSectionsAction(input: {
  documentId: string
  sections: string[]
  pages?: Record<string, string>
  notApplicable?: Record<string, string>
}): Promise<ActionState> {
  const guard = await guardPermission("prevention:docs:manage")
  if (guard.error) return guard.error
  const session = guard.session
  if (!input?.documentId) return { ok: false, message: "Documento requerido." }
  // «riesgos_medidas» es derivada: se ignora si llega marcada a mano.
  const derivedIds = PTS_SECTIONS.filter((section) => section.derived).map((section) => section.id)
  const sections = (input.sections ?? []).filter((id) => PTS_SECTION_IDS.includes(id) && !derivedIds.includes(id))

  try {
    const [doc] = await db
      .select({ typeId: sstDocuments.typeId, extraMetadata: sstDocuments.extraMetadata })
      .from(sstDocuments)
      .where(eq(sstDocuments.id, input.documentId))
    if (!doc) return { ok: false, message: "Documento no encontrado." }
    const [type] = doc.typeId
      ? await db.select({ code: sstDocumentTypes.code }).from(sstDocumentTypes).where(eq(sstDocumentTypes.id, doc.typeId))
      : []
    if (type?.code !== PTS_DOCUMENT_TYPE_CODE) {
      return { ok: false, message: "El contenido mínimo sólo se declara en un procedimiento de trabajo seguro." }
    }

    const notApplicable = sanitizeNotApplicable(PTS_SECTIONS, input.notApplicable)
    // Una sección con «No aplica» no puede estar además marcada como presente.
    const present = sections.filter((id) => !(id in notApplicable))
    const current = (doc.extraMetadata ?? {}) as PtsMetadata & Record<string, unknown>
    await updateDocumentMetadata({
      input: {
        id: input.documentId,
        extraMetadata: {
          ...current,
          ptsSections: present,
          ptsSectionPages: sanitizeSectionPages(PTS_SECTIONS, input.pages),
          ptsSectionsNotApplicable: notApplicable,
        },
      },
      ctx: await clientCtx(session),
      scope: resolveWorksiteScope(session),
      permissions: session.user.permissions,
    })
    revalidateDocument(input.documentId)
    return { ok: true, message: "Contenido del procedimiento actualizado." }
  } catch (e) {
    return fail(e)
  }
}

/** Agrega riesgos de la MIPER vigente al PTS; si ya estaba publicado, acredita la N°43. */
export async function addPtsRisksAction(input: { documentId: string; riskEntryIds: string[] }): Promise<ActionState> {
  const guard = await guardPermission("prevention:docs:manage")
  if (guard.error) return guard.error
  const session = guard.session
  if (!input?.documentId) return { ok: false, message: "Documento requerido." }
  try {
    const result = await addPtsRiskLinks({
      documentId: input.documentId,
      riskEntryIds: input.riskEntryIds ?? [],
      ctx: await clientCtx(session),
      scope: resolveWorksiteScope(session),
      permissions: session.user.permissions,
    })
    revalidateDocument(input.documentId)
    if (result.added === 0) return { ok: true, message: "Esos riesgos ya estaban declarados." }
    const base = result.added === 1 ? "Riesgo agregado." : `${result.added} riesgos agregados.`
    return { ok: true, message: result.accredited ? `${base} Con esto el procedimiento acredita la actividad N°43 del programa.` : base }
  } catch (e) {
    return fail(e)
  }
}

export async function removePtsRiskAction(input: { documentId: string; riskEntryId: string }): Promise<ActionState> {
  const guard = await guardPermission("prevention:docs:manage")
  if (guard.error) return guard.error
  const session = guard.session
  if (!input?.documentId || !input.riskEntryId) return { ok: false, message: "Documento y riesgo requeridos." }
  try {
    const removed = await removePtsRiskLink({
      documentId: input.documentId,
      riskEntryId: input.riskEntryId,
      ctx: await clientCtx(session),
      scope: resolveWorksiteScope(session),
      permissions: session.user.permissions,
    })
    revalidateDocument(input.documentId)
    return { ok: true, message: removed ? "Riesgo quitado." : "Ese riesgo ya no estaba declarado." }
  } catch (e) {
    return fail(e)
  }
}

/** GOB-26: equipo o máquina de la flota al que aplica el PTS. Sólo lee flota. */
export async function setPtsEquipmentAction(input: { documentId: string; vehicleId: string | null }): Promise<ActionState> {
  const guard = await guardPermission("prevention:docs:manage")
  if (guard.error) return guard.error
  const session = guard.session
  if (!input?.documentId) return { ok: false, message: "Documento requerido." }
  try {
    await setPtsEquipment({
      documentId: input.documentId,
      vehicleId: input.vehicleId || null,
      ctx: await clientCtx(session),
      scope: resolveWorksiteScope(session),
      permissions: session.user.permissions,
    })
    revalidateDocument(input.documentId)
    return { ok: true, message: input.vehicleId ? "Equipo del procedimiento actualizado." : "Equipo del procedimiento quitado." }
  } catch (e) {
    return fail(e)
  }
}
