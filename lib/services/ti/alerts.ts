import { eq, and, isNull, sql, lt, notInArray } from "drizzle-orm"
import { IT_RETIRED_STATUSES } from "./constants"
import { db } from "@/db"
import {
  itAssets, itLicenses, itTickets,
} from "@/db/schema"
import { createNotification } from "@/lib/services/notification-create"
import { getUserIdsWithPermission } from "@/lib/services/notification-targeting"
import { logger } from "@/lib/logger"
import { cleanupOrphanPhotos } from "./assignment-photos"
import { civilDaysUntil } from "./civil-dates"
import { todayInChile } from "@/lib/utils"
import { ticketSlaStage } from "./ticket-sla"
import { repairStartedAtSql, repairStuckSql } from "./repair-age"
import { warrantyWindowEndDate } from "./warranty"
import { licenseRenewalWindowEndDate } from "./license-renewal"
import { getTiAlertSettings, getTiSlaSettings } from "@/lib/settings/ti"

/* ── Alertas TI diarias (cron) ──────────────────────────────────────────────
 * Notifican solo lo accionable, deduplicadas por `dedupeKey`, para no inundar
 * la campana. Tipos y cadencia de repetición:
 *   - garantías que vencen dentro de `ti.alerts.warranty_days` (30) → una vez
 *     por fecha de vencimiento;
 *   - licencias que renuevan dentro de `ti.alerts.license_days` (14) → una vez
 *     por fecha de renovación;
 *   - activos que llevan más de `ti.alerts.repair_days` (14) en reparación →
 *     una vez al mes;
 *   - tickets abiertos sin actualización en más de `ti.alerts.stale_ticket_days`
 *     (5) → una vez al día;
 *   - tickets abiertos con su SLA por vencer o vencido (`ti.sla.warning_hours`,
 *     24 h de anticipación) → una vez al día por tramo (TIT-001).
 *
 * Los días y las horas se leen una vez por corrida (`lib/settings/ti.ts`) y se
 * pasan a las consultas: este cron es el único consumidor de los cuatro
 * umbrales de aviso, así que no hay un segundo lugar donde puedan divergir.
 *
 * La deduplicación de `createNotification` es PERMANENTE por `(userId,
 * dedupeKey)` (índice `notifications_user_dedupe_unique`), no diaria: toda
 * clave de una condición recurrente debe llevar su propio componente temporal
 * o la alerta se emite una sola vez en la vida del registro.
 */

export interface TiAlert {
  type: "ti_warranty_expiring" | "ti_license_renewal" | "ti_repair_stuck" | "ti_ticket_stale"
    | "ti_ticket_sla_due_soon" | "ti_ticket_sla_overdue"
  title: string
  body: string
  entityType: string
  entityId: string
  entityHref: string
  dedupeKey: string
}

/**
 * Corte de «sin actualización» de un ticket: `now() - days`. Función propia
 * porque era el último `interval '5 days'` literal del módulo.
 */
function staleTicketCutoffSql(days: number) {
  return sql`now() - make_interval(days => ${days}::int)`
}

export async function collectTiAlerts(): Promise<TiAlert[]> {
  const alerts: TiAlert[] = []
  const today = todayInChile()
  // Una lectura por corrida: el cron es el único lugar que aplica los cuatro
  // umbrales de aviso y las horas de anticipación del SLA.
  const [alertSettings, sla] = await Promise.all([getTiAlertSettings(), getTiSlaSettings()])
  const warrantyEnd = warrantyWindowEndDate(alertSettings.warrantyDays, today)
  const licenseEnd = licenseRenewalWindowEndDate(alertSettings.licenseDays, today)

  // Garantías por vencer (dentro de la ventana configurada).
  const warranties = await db
    .select({
      id: itAssets.id,
      code: itAssets.code,
      brand: itAssets.brand,
      model: itAssets.model,
      warrantyEndDate: itAssets.warrantyEndDate,
    })
    .from(itAssets)
    .where(and(
      isNull(itAssets.deletedAt),
      notInArray(itAssets.status, [...IT_RETIRED_STATUSES]),
      sql`${itAssets.warrantyEndDate} IS NOT NULL`,
      sql`${itAssets.warrantyEndDate} >= ${today}`,
      sql`${itAssets.warrantyEndDate} <= ${warrantyEnd}`,
    ))
  for (const asset of warranties) {
    const days = asset.warrantyEndDate
      ? civilDaysUntil(asset.warrantyEndDate, today)
      : alertSettings.warrantyDays
    alerts.push({
      type: "ti_warranty_expiring",
      title: `Garantía por vencer: ${asset.code}`,
      body: `La garantía de ${asset.code} (${[asset.brand, asset.model].filter(Boolean).join(" ") || "activo"}) vence en ${days} día${days === 1 ? "" : "s"}.`,
      entityType: "it_asset",
      entityId: asset.id,
      entityHref: `/ti/activos/${asset.id}`,
      dedupeKey: `ti:warranty:${asset.id}:${asset.warrantyEndDate}`,
    })
  }

  // Licencias que renuevan dentro de la ventana configurada.
  const licenses = await db
    .select({ id: itLicenses.id, name: itLicenses.name, renewalDate: itLicenses.renewalDate })
    .from(itLicenses)
    .where(and(
      eq(itLicenses.isActive, true),
      sql`${itLicenses.renewalDate} IS NOT NULL`,
      // Sin límite inferior: una licencia ya vencida es el caso más urgente y
      // antes no generaba ninguna alerta ni aparecía en el tablero.
      sql`${itLicenses.renewalDate} <= ${licenseEnd}`,
    ))
  for (const license of licenses) {
    const days = license.renewalDate
      ? civilDaysUntil(license.renewalDate, today)
      : alertSettings.licenseDays
    alerts.push({
      type: "ti_license_renewal",
      title: `Renovación próxima: ${license.name}`,
      body: `${license.name} renueva en ${days} día${days === 1 ? "" : "s"}. Revisa el contrato y la vigencia de sus asignaciones.`,
      entityType: "it_license",
      entityId: license.id,
      entityHref: "/ti/licencias",
      dedupeKey: `ti:license:${license.id}:${license.renewalDate}`,
    })
  }

  // Activos con más de `ti.alerts.repair_days` en reparación. Mismo umbral y
  // mismo predicado que la tarjeta del tablero: antes el cron esperaba 30 días
  // y además cualquier edición reiniciaba `updatedAt`.
  const stuckRepairs = await db
    .select({
      id: itAssets.id,
      code: itAssets.code,
      brand: itAssets.brand,
      model: itAssets.model,
      repairStartedAt: sql<string>`${repairStartedAtSql()}`,
    })
    .from(itAssets)
    .where(and(
      isNull(itAssets.deletedAt),
      eq(itAssets.status, "en_reparacion"),
      repairStuckSql(alertSettings.repairDays),
    ))
  for (const asset of stuckRepairs) {
    const days = Math.floor((Date.now() - new Date(asset.repairStartedAt).getTime()) / (1000 * 60 * 60 * 24))
    alerts.push({
      type: "ti_repair_stuck",
      title: `Reparación demorada: ${asset.code}`,
      body: `${asset.code} lleva ${days} días en reparación. Verifica el estado con el proveedor.`,
      entityType: "it_asset",
      entityId: asset.id,
      entityHref: `/ti/activos/${asset.id}`,
      // Condición recurrente: el mes evita que un activo que vuelve a quedar
      // atascado meses después ya no alerte nunca más.
      dedupeKey: `ti:repair:${asset.id}:${today.slice(0, 7)}`,
    })
  }

  /*
   * TIT-001 (auditoría 2026-09-14): SLA por prioridad.
   *
   * Hasta aquí la prioridad de un ticket no cambiaba nada. Ahora cada ticket
   * abierto lleva su vencimiento comprometido (`due_at`, calculado al crear
   * según la prioridad) y se avisa por tramo: `ti.sla.warning_hours` antes y una
   * vez vencido. La clave de deduplicación lleva el tramo y el día para que el
   * aviso se repita a diario mientras el compromiso siga sin cumplirse, y para
   * que pasar de "por vencer" a "vencido" produzca un aviso nuevo y no un
   * silencio.
   */
  const slaHorizon = new Date(Date.now() + sla.warningHours * 60 * 60 * 1000).toISOString()
  const slaTickets = await db
    .select({
      id: itTickets.id, code: itTickets.code, subject: itTickets.subject,
      priority: itTickets.priority, dueAt: itTickets.dueAt,
    })
    .from(itTickets)
    .where(and(
      sql`${itTickets.status} IN ('nuevo', 'asignado', 'en_diagnostico', 'en_progreso', 'esperando_usuario', 'esperando_proveedor')`,
      sql`${itTickets.dueAt} IS NOT NULL`,
      lt(itTickets.dueAt, slaHorizon),
    ))
  for (const ticket of slaTickets) {
    const stage = ticketSlaStage(ticket.dueAt, new Date(), sla.warningHours)
    if (stage !== "due_soon" && stage !== "overdue") continue
    const vencido = stage === "overdue"
    alerts.push({
      type: vencido ? "ti_ticket_sla_overdue" : "ti_ticket_sla_due_soon",
      title: vencido
        ? `Ticket fuera de SLA (${ticket.priority}): ${ticket.code}`
        : `Ticket por vencer (${ticket.priority}): ${ticket.code}`,
      body: vencido
        ? `${ticket.code} pasó su compromiso de atención. ${ticket.subject}`
        : `${ticket.code} vence dentro de las próximas ${sla.warningHours} horas. ${ticket.subject}`,
      entityType: "it_ticket",
      entityId: ticket.id,
      entityHref: `/ti/tickets/${ticket.id}`,
      dedupeKey: `ti:ticket-sla:${ticket.id}:${stage}:${today}`,
    })
  }

  /*
   * Tickets abiertos sin actualización más de `ti.alerts.stale_ticket_days`.
   *
   * TIT-001, segunda mitad: la consulta incluía `esperando_usuario` y
   * `esperando_proveedor`. Un ticket detenido a la espera de una respuesta
   * ajena se reportaba como "sin actualización" igual que uno abandonado, de
   * modo que el aviso más ruidoso era también el menos accionable. El
   * abandono real lo cubre ahora el SLA de arriba, que sí corre para esos dos
   * estados porque el compromiso con el usuario no se suspende.
   */
  const staleTickets = await db
    .select({ id: itTickets.id, code: itTickets.code, subject: itTickets.subject, updatedAt: itTickets.updatedAt })
    .from(itTickets)
    .where(and(
      sql`${itTickets.status} IN ('nuevo', 'asignado', 'en_diagnostico', 'en_progreso')`,
      lt(itTickets.updatedAt, staleTicketCutoffSql(alertSettings.staleTicketDays)),
    ))
  for (const ticket of staleTickets) {
    const days = Math.floor((Date.now() - new Date(ticket.updatedAt).getTime()) / (1000 * 60 * 60 * 24))
    alerts.push({
      type: "ti_ticket_stale",
      title: `Ticket sin actualización: ${ticket.code}`,
      body: `${ticket.code} lleva ${days} días sin actualización. ${ticket.subject}`,
      entityType: "it_ticket",
      entityId: ticket.id,
      entityHref: `/ti/tickets/${ticket.id}`,
      // Un ticket estancado se recuerda a diario mientras siga sin moverse.
      dedupeKey: `ti:ticket:${ticket.id}:${today}`,
    })
  }

  return alerts
}

/** Corre el trabajo diario de alertas TI. Idempotente vía dedupeKey. */
export async function runTiAlerts(): Promise<{ sent: number; skipped: number; discardedPendingPhotos: number }> {
  // Comparte el cron diario para retirar cargas que el técnico abandonó antes
  // de confirmar un acta. Un fallo de almacenamiento no impide las alertas.
  let discardedPendingPhotos = 0
  try {
    discardedPendingPhotos = await cleanupOrphanPhotos()
  } catch (error) {
    logger.error("[ti:photos:cleanup]", error)
  }

  const alerts = await collectTiAlerts()
  if (alerts.length === 0) return { sent: 0, skipped: 0, discardedPendingPhotos }

  // Destinatarios: usuarios activos con permiso de ver TI. `ti:view` se concede
  // por rol (`modules/ti/manifest.ts` → `role_permissions`), no por grant
  // directo, así que el helper canónico es obligatorio: resolverlo a mano
  // contra `user_permissions` dejaba la lista vacía y descartaba cada alerta en
  // silencio. `createNotification` lanza si falla la BD.
  const recipients = await getUserIdsWithPermission("ti:view")

  let sent = 0
  let skipped = 0
  for (const alert of alerts) {
    for (const recipientId of recipients) {
      try {
        await createNotification({
          userId: recipientId,
          type: alert.type,
          title: alert.title,
          body: alert.body,
          entityType: alert.entityType,
          entityId: alert.entityId,
          entityHref: alert.entityHref,
          dedupeKey: alert.dedupeKey,
        })
        sent += 1
      } catch (error) {
        // createNotification deduplica por índice único parcial; cualquier
        // error de inserción (incluido el duplicado de otro día) se cuenta
        // como skip para no romper la corrida.
        logger.error("[ti:alerts:insert]", error)
        skipped += 1
      }
    }
  }
  return { sent, skipped, discardedPendingPhotos }
}
