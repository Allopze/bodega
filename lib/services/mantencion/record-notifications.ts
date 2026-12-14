import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { users } from "@/db/schema"
import type { NotificationType } from "@/db/schema/audit"
import { logger } from "@/lib/logger"
import { MANT_APP_PATH, mantAppCorrectionHref } from "@/lib/mantencion/app-links"
import { notifyAfterCommit, notifyManyUser } from "@/lib/services/notification-create"
import { notifyHandoff } from "@/lib/services/notification-handoff"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import type { MantActionResult } from "./result"

/**
 * Avisos del ciclo de vida de un registro firmado (`record-lifecycle.ts`). Es el ÚNICO lugar que sabe a quién le llega
 * qué: las funciones del ciclo sólo arman un plan (`planRecordNotice`) dentro de la transacción y lo devuelven en `notify`,
 * con el mismo contrato que `reopenWorkOrder` (`work-orders/notifications.ts`). Quien envía es la propia función, DESPUÉS
 * del commit (`dispatchRecordNotifications`): las notificaciones escriben por el `db` global, así que enviarlas adentro las
 * dejaría vivas aunque la transacción se revirtiera. Los destinatarios se resuelven recién al enviar y el actor nunca se
 * avisa a sí mismo.
 *
 * | Evento           | Tipo de aviso              | Le llega a                                            | Enlace                     | Dedupe                                        |
 * |------------------|----------------------------|-------------------------------------------------------|----------------------------|-----------------------------------------------|
 * | `observed`       | `mant_record_observed`     | quien firmó y quien ejecutó (el mecánico)             | su app (PC si no la tiene) | `mant-record:observed:<observación>`          |
 * | `replied`        | `mant_record_replied`      | quien observó                                         | PC                         | `mant-record:replied:<observación>`           |
 * | `voided`         | `mant_record_voided`       | quien firmó y quien ejecutó (el mecánico)             | su app, en «Crear registro corregido» (PC si no la tiene) | `mant-record:voided:<registro>` |
 * | `void_requested` | `mant_record_void_requested` | quien anula en la faena (`mant_records_void`)       | PC                         | `mant-record:void-requested:<registro>:<quien pide>` |
 *
 * Para componer otro flujo sobre un registro (pedir una corrección, anular y reabrir): llamar a la función del ciclo
 * —ella ya avisa, no hay que despachar de nuevo— y leer `notify` sólo si hace falta saber qué salió. Un aviso nuevo del
 * registro se agrega aquí (un evento más en `RecordNoticeEvent`, `TYPE`, `title` y `recipients`), no en el flujo que lo pide.
 */

export type RecordNoticeEvent = "observed" | "replied" | "voided" | "void_requested"

export interface RecordNotificationPlan {
  event: RecordNoticeEvent
  recordId: string
  /** Folio del registro, o `null` mientras no lo tiene. */
  folio: string | null
  worksiteId: string
  /** Quien hizo el cambio: nunca se avisa a sí mismo. */
  actorUserId: string
  /** Quien firmó y quien ejecutó el trabajo: los destinatarios de `observed` y `voided`. */
  authorUserIds: readonly string[]
  /** `observed` y `replied`: la observación (parte de la clave de deduplicación). */
  observationId?: string
  /** `replied`: quien observó, a quien llega la respuesta. */
  observerUserId?: string
  /** La OT a la que daba el trabajo: el aviso de anulación abre la corrección imputada a ella (`mantAppCorrectionHref`). */
  workOrderId?: string | null
  /** «KA-135 · Camión». */
  equipment: string
  /** Complemento del cuerpo: el texto de la observación o la respuesta, o el motivo de la anulación. */
  detail?: string | null
}

/** El resultado de una función del ciclo del registro: el de siempre más los avisos que despachó. */
export type RecordLifecycleResult = MantActionResult & { notify?: RecordNotificationPlan[] }

/** Lo que el cliente recibe de una acción: el resultado sin los avisos (llevan ids de personas). */
export function withoutNotify(result: RecordLifecycleResult): MantActionResult {
  const { notify, ...rest } = result
  void notify
  return rest
}

const TYPE: Record<RecordNoticeEvent, NotificationType> = {
  observed: "mant_record_observed",
  replied: "mant_record_replied",
  voided: "mant_record_voided",
  void_requested: "mant_record_void_requested",
}

/** Las observaciones y los motivos pueden ser largos: el aviso lleva el comienzo y el registro, el resto. */
const DETAIL_MAX = 240

function clip(text: string): string {
  const clean = text.replace(/\s+/gu, " ").trim()
  return clean.length > DETAIL_MAX ? `${clean.slice(0, DETAIL_MAX - 1)}…` : clean
}

/** Arma el plan de un aviso a partir del registro bloqueado dentro de la transacción. */
export function planRecordNotice(
  event: RecordNoticeEvent,
  record: {
    id: string
    folio: string | null
    worksiteId: string
    registeredBy: string
    executorUserId: string | null
    workOrderId?: string | null
    equipmentSnapshot: { code: string; type: string }
  },
  actorUserId: string,
  extra: { observationId?: string; observerUserId?: string; detail?: string | null } = {},
): RecordNotificationPlan {
  return {
    event,
    recordId: record.id,
    folio: record.folio,
    worksiteId: record.worksiteId,
    actorUserId,
    authorUserIds: [...new Set([record.registeredBy, ...(record.executorUserId ? [record.executorUserId] : [])])],
    workOrderId: record.workOrderId ?? null,
    equipment: `${record.equipmentSnapshot.code} · ${record.equipmentSnapshot.type}`,
    ...extra,
  }
}

const folioOf = (plan: RecordNotificationPlan) => plan.folio ?? "sin folio"

function title(plan: RecordNotificationPlan): string {
  switch (plan.event) {
    case "observed": return `Observaron tu registro ${folioOf(plan)}`
    case "replied": return `Respondieron tu observación del registro ${folioOf(plan)}`
    case "voided": return `Se anuló el registro ${folioOf(plan)}`
    case "void_requested": return `Piden anular el registro ${folioOf(plan)}`
  }
}

/** Personas activas entre `ids`: un usuario dado de baja no recibe avisos ni correos. */
async function activeOf(ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const rows = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, [...ids]), eq(users.isActive, true)))
  const active = new Set(rows.map((row) => row.id))
  return ids.filter((id) => active.has(id))
}

/**
 * Quién puede anular el registro de `worksiteId`: el nivel más cercano con titulares (`mant_records_void`) y, si ninguno
 * de ellos está activo, locales y globales juntos. Vacío = hoy nadie tiene ese permiso (o están todos dados de baja).
 */
export async function voidRequestRecipients(worksiteId: string, actorUserId: string): Promise<string[]> {
  for (const mode of [undefined, "all"] as const) {
    const ids = await resolveWorksiteOwners("mant_records_void", worksiteId, { exclude: [actorUserId], ...(mode ? { mode } : {}) })
    const active = await activeOf([...new Set(ids)].filter((id) => id !== actorUserId))
    if (active.length > 0) return active
  }
  return []
}

async function recipients(plan: RecordNotificationPlan): Promise<string[]> {
  let ids: readonly string[]
  switch (plan.event) {
    case "observed":
    case "voided":
      ids = plan.authorUserIds
      break
    case "replied":
      ids = plan.observerUserId ? [plan.observerUserId] : []
      break
    case "void_requested":
      // Quien anula en la faena del registro (regla `mant_records_void`: el nivel más cercano con ese permiso, y el global
      // si nadie activo lo tiene allí).
      return voidRequestRecipients(plan.worksiteId, plan.actorUserId)
  }
  return activeOf([...new Set(ids)].filter((id) => id !== plan.actorUserId))
}

async function requesterName(userId: string): Promise<string> {
  const [row] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1)
  return row?.name?.trim() || "Supervisión"
}

export async function sendRecordNotification(plan: RecordNotificationPlan): Promise<void> {
  const userIds = await recipients(plan)
  if (userIds.length === 0) return
  const detail = plan.detail ? clip(plan.detail) : null
  const lines = (() => {
    switch (plan.event) {
      case "observed": return [plan.equipment, detail ? `«${detail}»` : null, "Respóndela desde la app."]
      case "replied": return [plan.equipment, detail ? `«${detail}»` : null, "Léela y marca el registro como revisado, o vuelve a observarlo."]
      case "voided": return [plan.equipment, detail ? `Motivo: ${detail}` : null, "Ya no cuenta en las lecturas ni en el estado del equipo."]
      case "void_requested": return [plan.equipment, detail ? `Motivo: ${detail}` : null, "Revísalo y, si corresponde, anúlalo."]
    }
  })()
  let body = lines.filter(Boolean).join(" · ")
  if (plan.event === "void_requested") body = `${await requesterName(plan.actorUserId)} pide anularlo · ${body}`
  const pcHref = `/mantencion/registros/${encodeURIComponent(plan.recordId)}`
  const notice = {
    type: TYPE[plan.event],
    title: title(plan),
    body,
    entityType: "mant_record",
    entityId: plan.recordId,
    entityHref: pcHref,
    dedupeKey: dedupeKey(plan),
  }
  // El mecánico trabaja desde la app: si la tiene conectada, su aviso abre ahí y no en la página de PC. Quien responde o pide
  // anular trabaja en el PC: va directo, sin consultar quién tiene la app. Un registro anulado se abre directo en su corrección:
  // el registro nuevo parte con los datos del anulado y la OT (MEC-COR-3); una observación, en el inicio de la app.
  if (plan.event === "observed" || plan.event === "voided") {
    const appHref = plan.event === "voided" ? mantAppCorrectionHref(plan.recordId, plan.workOrderId ?? null) : MANT_APP_PATH
    await notifyHandoff(userIds, { ...notice, appHref, appOnlyFor: plan.authorUserIds })
    return
  }
  await notifyManyUser(userIds, notice)
}

function dedupeKey(plan: RecordNotificationPlan): string {
  switch (plan.event) {
    case "observed":
    case "replied": return `mant-record:${plan.event}:${plan.observationId ?? plan.recordId}`
    case "voided": return `mant-record:voided:${plan.recordId}`
    case "void_requested": return `mant-record:void-requested:${plan.recordId}:${plan.actorUserId}`
  }
}

/**
 * Dispara los avisos; llamar SÓLO cuando `db.transaction` ya resolvió. Un aviso que falla no impide los que siguen ni
 * rompe la acción que ya se confirmó.
 */
export function dispatchRecordNotifications(plans: readonly RecordNotificationPlan[]): void {
  if (plans.length === 0) return
  notifyAfterCommit(async () => {
    for (const plan of plans) {
      try {
        await sendRecordNotification(plan)
      } catch (error) {
        logger.error(`[notifications] no se pudo enviar el aviso «${plan.event}» del registro ${folioOf(plan)}`, error)
      }
    }
  })
}
