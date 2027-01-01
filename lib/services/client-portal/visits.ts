import { and, eq, inArray, max, sql } from "drizzle-orm"
import { db } from "@/db"
import { clientPortalUsers, clientPortalVisits, users } from "@/db/schema"
import type { PortalSectionKey } from "@/lib/client-portal/blocks"
import { todayInChile } from "@/lib/utils"

/**
 * Qué abrió cada persona de un mandante. Una fila por persona, pantalla y día: alcanza para responder «¿vio el informe,
 * y cuándo?» sin guardar cada recarga.
 */
export interface PortalVisit {
  userId: string
  clientId: string
  page: PortalSectionKey | "equipo" | "informe"
  /** Equipo o informe abierto; sólo en esas dos páginas. */
  targetId?: string
}

export async function recordPortalVisit(visit: PortalVisit, now: Date = new Date()): Promise<void> {
  const lastAt = now.toISOString()
  await db.insert(clientPortalVisits)
    .values({ userId: visit.userId, clientId: visit.clientId, page: visit.page, targetId: visit.targetId ?? "", day: todayInChile(now), lastAt })
    .onConflictDoUpdate({
      target: [clientPortalVisits.userId, clientPortalVisits.page, clientPortalVisits.targetId, clientPortalVisits.day],
      set: { views: sql`${clientPortalVisits.views} + 1`, lastAt },
    })
}

/** Última vez que entró cada persona a su mandante de hoy (se la puede haber movido); sin entrada = nunca. */
export async function lastVisitByUser(userIds: readonly string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map()
  const rows = await db.select({ userId: clientPortalVisits.userId, lastAt: max(clientPortalVisits.lastAt) })
    .from(clientPortalVisits)
    .innerJoin(clientPortalUsers, and(eq(clientPortalUsers.userId, clientPortalVisits.userId), eq(clientPortalUsers.clientId, clientPortalVisits.clientId)))
    .where(inArray(clientPortalVisits.userId, [...userIds]))
    .groupBy(clientPortalVisits.userId)
  return new Map(rows.flatMap((row) => (row.lastAt ? [[row.userId, row.lastAt] as const] : [])))
}

export interface ReportOpening { name: string; lastAt: string }

/** Quién abrió cada informe, con la última vez; el más reciente primero. */
export async function openingsByReport(reportIds: readonly string[]): Promise<Map<string, ReportOpening[]>> {
  if (reportIds.length === 0) return new Map()
  const rows = await db.select({ reportId: clientPortalVisits.targetId, name: users.name, lastAt: max(clientPortalVisits.lastAt) })
    .from(clientPortalVisits)
    .innerJoin(users, eq(users.id, clientPortalVisits.userId))
    .where(and(eq(clientPortalVisits.page, "informe"), inArray(clientPortalVisits.targetId, [...reportIds])))
    .groupBy(clientPortalVisits.targetId, users.id, users.name)
  const out = new Map<string, ReportOpening[]>()
  for (const row of rows.sort((a, b) => (b.lastAt ?? "").localeCompare(a.lastAt ?? ""))) {
    if (!row.lastAt) continue
    out.set(row.reportId, [...(out.get(row.reportId) ?? []), { name: row.name, lastAt: row.lastAt }])
  }
  return out
}
