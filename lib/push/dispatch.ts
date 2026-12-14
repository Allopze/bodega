import { logger } from "@/lib/logger"
import { isPushConfigured, sendPush } from "@/lib/push/webpush"
import { buildPushMessage, isPushUrgentKind, type PushUrgentKind } from "@/lib/push/urgent"
import { listPushTargets, touchPushSubscriptions } from "@/lib/services/push-subscriptions"

/** Cuántos envíos corren a la vez: un aviso a una faena entera son decenas de teléfonos, no miles. */
const CONCURRENCY = 6

export interface PushNotice {
  kind: PushUrgentKind
  title: string
  body?: string | null
  entityHref?: string | null
  dedupeKey?: string | null
}

async function inBatches<T>(items: readonly T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(work))
  }
}

/**
 * Manda el aviso al teléfono de `userIds`. Se llama DESPUÉS de insertar las filas de notificación (sólo con las
 * que de verdad se insertaron: si el dedupe descartó el aviso, aquí no llega) y nunca lanza ni se espera: un
 * fallo de push no debe afectar a quien ya confirmó su acción ni al correo.
 */
export async function pushNotice(userIds: readonly string[], notice: PushNotice): Promise<void> {
  try {
    if (userIds.length === 0 || !isPushUrgentKind(notice.kind)) return
    // Sin claves no hay nada que enviar: se evita incluso la consulta a la base.
    if (!isPushConfigured()) return
    const targets = await listPushTargets([...new Set(userIds)])
    if (targets.length === 0) return
    const message = buildPushMessage(notice)
    const delivered: string[] = []
    await inBatches(targets, CONCURRENCY, async (target) => {
      if ((await sendPush(target, message)) === "sent") delivered.push(target.id)
    })
    await touchPushSubscriptions(delivered)
  } catch (error) {
    logger.error("[push] No se pudo enviar el aviso al teléfono.", error)
  }
}
