import { notifyManyUser, type CreateNotificationInput } from "@/lib/services/notification-create"
import { resolveAppConnections } from "@/lib/services/notification-channels"

/**
 * Aviso de traspaso: a quien tiene la app del mecánico le llega con el enlace de la
 * app (`appHref`); al resto, con el de PC (`input.entityHref`). Misma `dedupeKey` en
 * ambos grupos (no se cruzan: cada usuario cae en uno solo). Llamar DESPUÉS del commit.
 * `appOnlyFor`: sólo a esas personas se les ofrece la app (los demás destinatarios, p. ej.
 * la jefatura, siempre reciben el enlace de PC).
 */
export async function notifyHandoff(
  userIds: readonly string[],
  input: Omit<CreateNotificationInput, "userId"> & { appHref: string; appOnlyFor?: readonly (string | null | undefined)[] },
): Promise<void> {
  const ids = [...new Set(userIds)]
  if (ids.length === 0) return
  const { appHref, appOnlyFor, ...base } = input
  const candidates = appOnlyFor ? ids.filter((id) => appOnlyFor.includes(id)) : ids
  const inApp = await resolveAppConnections(candidates).catch(() => new Set<string>())
  const toApp = ids.filter((id) => inApp.has(id))
  const toPc = ids.filter((id) => !inApp.has(id))
  if (toApp.length > 0) await notifyManyUser(toApp, { ...base, entityHref: appHref })
  if (toPc.length > 0) await notifyManyUser(toPc, base)
}
