import { notifyManyUser } from "@/lib/services/notification-create"
import { getUserIdsWithPermission } from "@/lib/services/notification-targeting"

/**
 * Aviso de «Plantilla oficial por contrastar» (F33, PL-1/D50): una plantilla que transcribe un anexo oficial no se habilita
 * hasta que alguien declare su paridad contra el papel (`setInspectionTemplateParity`), y esa persona es DISTINTA de quien la
 * incorporó. Quien la incorporó lo sabe; quien puede declararla, no: la plantilla quedaba esperando sin que nadie lo notara.
 *
 * Las plantillas no son por faena (el instrumento es de la empresa), así que los titulares se resuelven globales, con el mismo
 * permiso de siempre (`prevention:inspections:approve`): no se crea un permiso nuevo. Sin el autor ni quien actúa. Llamar
 * DESPUÉS del commit (`notifyAfterCommit`).
 */
export const TEMPLATE_PARITY_PERMISSION = "prevention:inspections:approve"

export type ParityNoticeTemplate = {
  id: string
  name: string
  versionLabel: string
  /** Quien la incorporó: no puede declarar la paridad de lo que transcribió. */
  authorUserId: string
  /** La planilla oficial vinculada: sin ella no hay contra qué contrastar y el aviso sería prematuro. */
  sourceDocumentVersionId: string | null
}

/** A quiénes les toca declarar la paridad: titulares del permiso de aprobar plantillas, menos el autor y quien actúa. */
export async function resolveParityDeclarers(template: Pick<ParityNoticeTemplate, "authorUserId">, actorUserId: string): Promise<string[]> {
  const holders = await getUserIdsWithPermission(TEMPLATE_PARITY_PERMISSION)
  return [...new Set(holders)].filter((id) => id !== template.authorUserId && id !== actorUserId)
}

export async function notifyTemplateParityPending(template: ParityNoticeTemplate, actorUserId: string): Promise<void> {
  // Sin la planilla vinculada la paridad no se puede declarar todavía: el aviso sale cuando se vincule.
  if (!template.sourceDocumentVersionId) return
  const declarers = await resolveParityDeclarers(template, actorUserId)
  if (declarers.length === 0) return
  await notifyManyUser(declarers, {
    type: "system_alert",
    title: `Plantilla oficial por contrastar: ${template.name}`,
    body: `${template.name} (${template.versionLabel}) se incorporó como borrador y falta declarar su paridad contra la planilla oficial. `
      + "La declara otra persona con permiso de aprobar plantillas, no quien la incorporó: te toca a ti. Hasta entonces no puede habilitarse.",
    entityType: "inspection_template",
    entityId: template.id,
    entityHref: "/prevencion/inspecciones/plantillas",
    // Una vez por plantilla y planilla: vincular otro archivo reinicia la paridad y vuelve a avisar.
    dedupeKey: `inspection:template-parity:${template.id}:${template.sourceDocumentVersionId}`,
  })
}
