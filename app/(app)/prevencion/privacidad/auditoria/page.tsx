import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { inArray } from "drizzle-orm"
import { db } from "@/db"
import { users } from "@/db/schema"
import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  listGeneralLibrarySensitiveAccess,
  listPreventionSensitiveAccessAudit,
} from "@/lib/services/prevention-privacy"
import {
  DOCUMENT_ACCESS_ACTION_LABELS,
  SENSITIVE_ACCESS_ACTION_LABELS,
  SENSITIVE_ACCESS_DOMAIN_LABELS,
  SST_CONFIDENTIALITY_LABELS,
  SST_DATA_CLASS_LABELS,
  labelOf,
} from "@/lib/prevention/privacy-inventory"
import { formatDateTime } from "@/lib/utils"

export const metadata: Metadata = { title: "Auditoría sensible de prevención" }

export default async function PreventionPrivacyAuditPage() {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:privacy:audit")) redirect("/forbidden")
  const scope = resolveWorksiteScope(session)
  const [domainAudit, libraryAudit] = await Promise.all([
    listPreventionSensitiveAccessAudit(scope),
    listGeneralLibrarySensitiveAccess(scope, session.user.permissions),
  ])
  // El actor es el dato central de una auditoría y llegaba como id de usuario.
  // Se resuelve sobre las filas ya traídas, sin tocar el alcance ni las consultas
  // del servicio: una cuenta borrada no tiene nombre y se dice como tal.
  const actorIds = [...new Set([
    ...domainAudit.map((entry) => entry.actorUserId),
    ...libraryAudit.map((entry) => entry.actorUserId),
  ].filter((id): id is string => Boolean(id)))]
  const actorRows = actorIds.length > 0
    ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, actorIds))
    : []
  const actorName = new Map(actorRows.map((row) => [row.id, row.name || row.email]))
  const actorOf = (id: string | null) => {
    if (!id) return "Sistema"
    return actorName.get(id) ?? "Usuario dado de baja"
  }

  return (
    <PageContainer>
      <PageHeader
        title="Auditoría de accesos sensibles"
        description="Revisión de accesos, denegaciones y descargas sin exponer contenido clínico o testimonios."
        breadcrumb={<Breadcrumbs items={[
          { label: "Prevención", href: "/prevencion" },
          { label: "Datos personales", href: "/prevencion/privacidad" },
          { label: "Auditoría de accesos" },
        ]} />}
        actions={can(session, "prevention:privacy:manage_requests")
          ? <Button asChild size="sm"><Link href="/prevencion/privacidad/solicitudes">Solicitudes de derechos</Link></Button>
          : undefined}
      />

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Dominio cifrado · salud y casos reservados</h2>
        {domainAudit.length === 0 ? (
          <EmptyState
            icon={<MagnifyingGlass size={20} />}
            title="Sin accesos sensibles registrados"
            description="Aquí aparecerá cada acceso, denegación o exportación de datos de salud y casos reservados de tus faenas, con quién lo hizo y para qué."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Fecha</TableHead><TableHead>Dominio</TableHead><TableHead>Acción</TableHead>
                <TableHead>Resultado</TableHead><TableHead>Actor</TableHead><TableHead>Propósito</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {domainAudit.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell nowrap className="text-xs">{formatDateTime(entry.createdAt)}</TableCell>
                    <TableCell className="text-sm">{labelOf(SENSITIVE_ACCESS_DOMAIN_LABELS, entry.domain)}</TableCell>
                    <TableCell className="text-sm">{labelOf(SENSITIVE_ACCESS_ACTION_LABELS, entry.action)}</TableCell>
                    <TableCell><MetaBadge meta={{ label: `${entry.outcome === "granted" ? "Permitido" : "Denegado"}`, variant: entry.outcome === "granted" ? "success" : "danger" }} /></TableCell>
                    <TableCell className="text-sm">{actorOf(entry.actorUserId)}</TableCell>
                    <TableCell className="max-w-lg text-xs">{entry.purpose}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="mt-5 space-y-2">
        <h2 className="text-sm font-semibold">Biblioteca general · sensibles a revisar</h2>
        {libraryAudit.length === 0 ? (
          <EmptyState
            icon={<MagnifyingGlass size={20} />}
            title="Sin accesos a documentos sensibles"
            description="Los documentos marcados como sensibles o con datos preventivos sensibles que se abran o descarguen aparecerán aquí, con su clasificación y quién los consultó."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Fecha</TableHead><TableHead>Documento</TableHead><TableHead>Acción</TableHead>
                <TableHead>Actor</TableHead><TableHead>Clasificación</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {libraryAudit.map((entry) => (
                  <TableRow key={entry.auditId}>
                    <TableCell nowrap className="text-xs">{formatDateTime(entry.createdAt)}</TableCell>
                    <TableCell>
                      <Link href={`/prevencion/documentacion/${entry.documentId}`} className="text-sm font-medium text-[var(--color-primary)] hover:underline">
                        {entry.documentTitle}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">{labelOf(DOCUMENT_ACCESS_ACTION_LABELS, entry.action)}</TableCell>
                    <TableCell className="text-sm">{actorOf(entry.actorUserId)}</TableCell>
                    <TableCell className="text-xs">
                      {labelOf(SST_DATA_CLASS_LABELS, entry.dataClass)} · {labelOf(SST_CONFIDENTIALITY_LABELS, entry.confidentiality)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </PageContainer>
  )
}
