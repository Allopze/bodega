import { notifyManyUser } from "@/lib/services/notification-create"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import type { PpaSubmission } from "@/db/schema/ppa"

/**
 * PV-5 (F84): avisos del PPA al moverse, a quien tiene el paso siguiente. Después del commit (el llamador usa
 * `notifyAfterCommit`) y con `dedupeKey` por versión. El actor no se avisa a sí mismo.
 */
const href = (ppa: Pick<PpaSubmission, "id">) => `/prevencion/ppa/${ppa.id}`

/** Controles declarados: la persona que verifica (`ppa:verify`) es quien sigue. */
export async function notifyPpaPendingReview(ppa: PpaSubmission, actorUserId: string): Promise<void> {
  const verifiers = await resolveWorksiteOwners("ppa_verify", ppa.worksiteId, { exclude: [actorUserId] })
  await notifyManyUser(verifiers, {
    type: "ppa_pending_review",
    title: "PPA por verificar",
    body: "Declararon los controles de un trabajo detenido. Verifícalos en terreno y, si están bien, autoriza el reinicio.",
    entityType: "ppa",
    entityId: ppa.id,
    entityHref: href(ppa),
    dedupeKey: `ppa-pending-review:${ppa.id}:v${ppa.version}`,
  })
}

/** Reinicio autorizado: se entera quien declaró los controles y quien cierra el caso. */
export async function notifyPpaAuthorized(ppa: PpaSubmission, actorUserId: string): Promise<void> {
  const closers = await resolveWorksiteOwners("ppa_close", ppa.worksiteId, { exclude: [actorUserId] })
  const recipients = [...new Set([ppa.correctionDeclaredByUserId, ...closers].filter((id): id is string => Boolean(id) && id !== actorUserId))]
  await notifyManyUser(recipients, {
    type: "ppa_authorized",
    title: "PPA autorizado",
    body: "Se autorizó el reinicio de la tarea. Cierra el caso cuando corresponda.",
    entityType: "ppa",
    entityId: ppa.id,
    entityHref: href(ppa),
    dedupeKey: `ppa-authorized:${ppa.id}:v${ppa.version}`,
  })
}
