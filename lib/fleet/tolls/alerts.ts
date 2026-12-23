/**
 * Avisos de Peajes cuando algo queda esperando a una persona. Los emite el cron `fleet-tolls`.
 *
 * - El servicio que consulta los portales no responde y hay consultas esperando: a TI, una vez al día.
 * - La consulta mensual no pudo entrar a un portal o no cerró un mes: a quienes administran Peajes. Se
 *   avisa cuando el problema aparece o cambia, no en cada intento diario con el mismo resultado.
 *
 * Nada de esto puede tumbar la corrida que lo invoca: cada función atrapa y registra sus errores.
 */
import { and, desc, eq, gte, isNull, lt } from "drizzle-orm"
import { db } from "@/db"
import { tollQueries } from "@/db/schema"
import { logger } from "@/lib/logger"
import { createNotifications } from "@/lib/services/notification-create"
import { getGlobalUserIdsWithPermission, getTechAlertRecipientIds } from "@/lib/services/notification-targeting"
import { MONTH_NAMES, todayInChile } from "@/lib/utils"
import { workerState } from "./board"
import { NO_LOGIN, operators } from "./options"
import { SILENT_MS } from "./queries"

const names = (accounts: string[]) => accounts.map((account) => operators[account]?.[0] ?? account).join(", ")

async function alertWorkerDown(now: Date): Promise<boolean> {
  const [waiting] = await db
    .select({ id: tollQueries.id })
    .from(tollQueries)
    .where(and(eq(tollQueries.status, "pending"), lt(tollQueries.createdAt, new Date(now.getTime() - SILENT_MS).toISOString())))
    .limit(1)
  if (!waiting || (await workerState()).alive) return false
  const recipients = await getTechAlertRecipientIds("ti:view")
  if (!recipients.length) logger.error("[peajes/alerta] nadie a quien avisar que el servicio no responde: falta un usuario con rol tecnico_ti")
  await createNotifications(recipients, {
    type: "system_alert",
    title: "El servicio que consulta los portales de peaje no responde",
    body: "Hay consultas esperando y el contenedor «peajes» no da señales. Revisa que esté en marcha y sus registros; lo pedido se atiende solo cuando vuelva.",
    entityType: "fleet_toll_worker",
    entityId: "peajes",
    entityHref: "/ti/integraciones",
    dedupeKey: `peajes-servicio:${todayInChile(now)}`,
  })
  return true
}

async function alertPortals(now: Date): Promise<number> {
  const automatic = await db
    .select({ account: tollQueries.account, month: tollQueries.month, status: tollQueries.status, coverage: tollQueries.coverage })
    .from(tollQueries)
    .where(and(isNull(tollQueries.author), gte(tollQueries.createdAt, new Date(now.getTime() - 86_400_000).toISOString())))
    .orderBy(desc(tollQueries.createdAt))
  // Con la tanda a medias el aviso saldría por partes: se espera a que termine.
  if (automatic.some((q) => q.status === "pending" || q.status === "running")) return 0
  const latest = new Map<string, (typeof automatic)[number]>()
  for (const q of automatic) if (!latest.has(q.account)) latest.set(q.account, q)
  const rejected: string[] = []
  const open: string[] = []
  for (const [account, q] of [...latest].sort(([a], [b]) => a.localeCompare(b))) {
    if (q.coverage === NO_LOGIN) rejected.push(account)
    else if (q.status === "failed" || q.coverage === "incompleta") open.push(account)
  }
  if (!rejected.length && !open.length) return 0
  const month = automatic[0]!.month!
  const label = `${MONTH_NAMES[Number(month.slice(5)) - 1]} de ${month.slice(0, 4)}`.toLowerCase()
  await createNotifications(await getGlobalUserIdsWithPermission("peajes:manage"), {
    type: "system_alert",
    title: rejected.length ? "Peajes no pudo entrar a un portal" : `Peajes no pudo cerrar ${label}`,
    body: [
      rejected.length ? `Sin ingreso: ${names(rejected)}. Prueba el usuario y la clave en Peajes › Portales.` : "",
      open.length ? `Con ${label} sin cerrar: ${names(open)}. Se reintenta cada día; el detalle está en Peajes › Portales.` : "",
    ]
      .filter(Boolean)
      .join(" "),
    entityType: "fleet_toll_query",
    entityId: month,
    entityHref: "/peajes/portales",
    dedupeKey: `peajes-portales:${month}:${rejected.join(",")}|${open.join(",")}`,
  })
  return rejected.length + open.length
}

export async function alertTolls(now = new Date()): Promise<{ workerDown: boolean; portals: number }> {
  const result = { workerDown: false, portals: 0 }
  try {
    result.workerDown = await alertWorkerDown(now)
    result.portals = await alertPortals(now)
  } catch (error) {
    logger.error("[peajes/alerta] no se pudo avisar", error)
  }
  return result
}
