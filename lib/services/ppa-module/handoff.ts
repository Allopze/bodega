import { notifyManyUser } from "@/lib/services/notification-create"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import type { PpaSubmission } from "@/db/schema/ppa"

/**
 * PV-5 (F84): avisos del PPA al moverse, a quien tiene el paso siguiente. Después del commit (el llamador usa
 * `notifyAfterCommit`) y con `dedupeKey` por versión. El actor no se avisa a sí mismo.
 */
const href = (ppa: Pick<PpaSubmission, "id">) => `/prevencion/ppa/${ppa.id}`

/** Controles declarados: la persona que verifica (`ppa:verify`) de la faena es quien sigue; no quien los declaró. */
export async function notifyPpaPendingReview(ppa: PpaSubmission, actorUserId: string): Promise<void> {
  const verifiers = await resolveWorksiteOwners("ppa_verify", ppa.worksiteId, { exclude: [actorUserId] })
  await notifyManyUser(verifiers, {
    type: "ppa_pending_review",
    title: "PPA por verificar",
    body: "Declararon los controles de un trabajo detenido. Verifícalos en terreno.",
    entityType: "ppa",
    entityId: ppa.id,
    entityHref: href(ppa),
    dedupeKey: `ppa-pending-review:${ppa.id}:v${ppa.version}`,
  })
}

/**
 * Reinicio autorizado. Quien cierra el caso (`ppa:close`) tiene algo que hacer; quien declaró los controles sólo se
 * entera de que la tarea puede reanudarse. Cada uno con su texto; ninguno es quien autorizó.
 */
export async function notifyPpaAuthorized(ppa: PpaSubmission, actorUserId: string): Promise<void> {
  const closers = await resolveWorksiteOwners("ppa_close", ppa.worksiteId, { exclude: [actorUserId] })
  const declarant = ppa.correctionDeclaredByUserId
  const base = { type: "ppa_authorized", entityType: "ppa", entityId: ppa.id, entityHref: href(ppa), dedupeKey: `ppa-authorized:${ppa.id}:v${ppa.version}` } as const
  await notifyManyUser(closers, { ...base, title: "PPA autorizado: falta cerrarlo", body: "Se autorizó el reinicio de la tarea. Cierra el caso cuando corresponda." })
  if (declarant && declarant !== actorUserId && !closers.includes(declarant)) {
    await notifyManyUser([declarant], { ...base, title: "PPA autorizado", body: "Se autorizó el reinicio de la tarea cuyos controles declaraste." })
  }
}
