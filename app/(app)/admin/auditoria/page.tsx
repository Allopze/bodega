import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { and, count, desc, eq, gte, ilike, lt, or, type SQL } from "drizzle-orm"
import { db } from "@/db"
import { auditLog } from "@/db/schema"
import { requirePermission } from "@/lib/auth/can"
import { countOf } from "@/lib/utils"
import { PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { ServerPagination } from "@/components/ui/server-pagination"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { AuditLog } from "./audit-log"
import { listAuditEntityTypes, parseAuditDateRange } from "./audit-filters"
import { stateChanges } from "./state-diff"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Log de auditoría" }

const PAGE_SIZE = 50

type SearchParams = Record<string, string | string[] | undefined>

function single(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

export default async function AuditoriaPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  let session
  try { session = await requirePermission("admin:audit_log") }
  catch { redirect("/forbidden") }
  // M-18 (auditoría 2026-09-28): `?entidad=<id>` trae la historia completa de
  // un registro, no sólo la parte que cae en los últimos eventos.
  //
  // UIUX-68: el tope de 500 no se declaraba y «500 eventos» se leía como el
  // total. Ahora el recorte va en el servidor con período, usuario y entidad,
  // y el título publica el total real con paginación declarada.
  const sp = await searchParams
  const entityId = single(sp.entidad)
  const entityType = single(sp.tipo)
  const user = single(sp.usuario)
  const range = parseAuditDateRange(single(sp.desde), single(sp.hasta))
  const conditions: SQL[] = []
  if (entityId) conditions.push(eq(auditLog.entityId, entityId))
  if (entityType) conditions.push(eq(auditLog.entityType, entityType))
  if (user) {
    const term = `%${user}%`
    conditions.push(or(ilike(auditLog.userEmail, term), ilike(auditLog.userId, term))!)
  }
  if (range.fromInstant) conditions.push(gte(auditLog.createdAt, range.fromInstant))
  if (range.toInstantExclusive) conditions.push(lt(auditLog.createdAt, range.toInstantExclusive))
  const where = conditions.length > 0 ? and(...conditions) : undefined
  const [[totalRow], entityTypes] = await Promise.all([
    db.select({ total: count() }).from(auditLog).where(where),
    listAuditEntityTypes(db),
  ])
  const total = Number(totalRow?.total ?? 0)
  const pagination = resolvePagination({ pageParam: sp.page, totalItems: total, pageSize: PAGE_SIZE })
  const entries = await db
    .select()
    .from(auditLog)
    .where(where)
    .orderBy(desc(auditLog.createdAt))
    .limit(pagination.limit)
    .offset(pagination.offset)
  // Es un log de solo lectura: ninguna cifra es "accionable" en sentido de
  // HeaderSignals. Ponemos el desglose en la descripción del título (patrón
  // aprobaciones), sin chips en el TopBar.
  const actions = new Set(entries.map((e) => e.action)).size
  const users = new Set(entries.flatMap((e) => e.userEmail ? [e.userEmail] : [])).size
  const entities = new Set(entries.map((e) => e.entityType)).size
  const description = entityId
    ? `${countOf(total, "evento")} del registro ${entityId}`
    : total === 0
      ? "Historial de acciones y cambios de estado del sistema."
      : `${countOf(total, "evento")} en total · esta página: ${countOf(actions, "acción", "acciones")} · ${countOf(users, "usuario")} · ${countOf(entities, "entidad")}`
  return (
    <PageContainer>
      <PageHeader
        title="Log de auditoría"
        description={description}
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Auditoría" },
        ]}
      />
      <AdminSectionNav session={session} href="/admin/auditoria" />
      <AuditLog
        filters={{ entidad: entityId, tipo: entityType, usuario: user, desde: range.desde, hasta: range.hasta }}
        invalidDates={range.invalid}
        entityTypes={entityTypes}
        entries={entries.map((e) => ({
          id:         e.id,
          userEmail:  e.userEmail,
          action:     e.action,
          entityType: e.entityType,
          entityId:   e.entityId,
          entityCode: e.entityCode,
          changes:    stateChanges(e.oldState, e.newState),
          reason:     e.reason,
          createdAt:  e.createdAt,
        }))}
      />
      <ServerPagination
        pagination={pagination}
        hrefForPage={(page) => buildPaginationHref("/admin/auditoria", sp, page)}
      />
    </PageContainer>
  )
}
