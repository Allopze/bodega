import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { can, requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { MetaBadge } from "@/components/states/state-badge"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { listNoticeOwnerNames } from "@/lib/services/permission-holders"
import { getCapaActionBundle, listAssignableCapaUsers, listCapaWorksites, type CapaStatus } from "@/lib/services/prevention-capa"
import {
  capaChangeTypeLabel,
  capaEffectivenessLabel,
  capaOverdueText,
  capaEvidenceKindLabel,
  capaPriorityLabel,
  capaReconciliationLabel,
  capaSourceDisplay,
  capaSourceHref,
  capaSourceLabel,
  capaStatusBadgeVariant,
  capaStatusLabel,
} from "@/lib/prevention/capa"
import { CapaControls } from "./capa-controls"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"

export const metadata: Metadata = { title: "Detalle CAPA" }

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-b border-[var(--color-border)] py-2 last:border-0">
      <dt className="text-xs text-[var(--color-text-subtle)]">{label}</dt>
      <dd className="mt-0.5 text-sm">{value || "—"}</dd>
    </div>
  )
}

export default async function CapaDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let session
  try { session = await requirePermission("prevention:capa:view") }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/capa")}`) }
  const scope = resolveWorksiteScope(session)
  let bundle
  try {
    bundle = await getCapaActionBundle({ actionId: id, scope, permissions: session.user.permissions, viewerUserId: session.user.id })
  } catch {
    notFound()
  }
  const [users, worksites] = await Promise.all([
    listAssignableCapaUsers({
      worksiteId: bundle.action.worksiteId,
      scope,
      permissions: session.user.permissions,
      context: { sourceType: bundle.action.sourceType, sourceId: bundle.action.sourceId },
    }),
    listCapaWorksites({ scope, permissions: session.user.permissions }),
  ])
  // AR-7: una CAPA verificada espera el cierre de alguien que no la verificó: se dice quién, los mismos a quienes
  // les llega el aviso (`resolveWorksiteOwners`). Una de PPA no se cierra aquí: la cierra su PPA.
  const closerNames = bundle.action.status === "verified" && bundle.action.sourceType !== "ppa"
    ? await listNoticeOwnerNames({
      rule: "capa_close", worksiteId: bundle.action.worksiteId, exclude: [session.user.id, bundle.action.verifiedByUserId],
    })
    : []
  const worksiteName = worksites.find((item) => item.id === bundle.action.worksiteId)?.name ?? bundle.action.worksiteId
  const userName = new Map(users.map((item) => [item.id, item.name]))
  const sourceHref = capaSourceHref(bundle.action.sourceType, bundle.action.sourceId)
  const overdueText = capaOverdueText(bundle.action.status, bundle.action.targetDate, todayInChile())

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={bundle.action.code}
        description={`${capaSourceLabel(bundle.action.sourceType)} · ${worksiteName}`}
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Acciones CAPA", href: "/prevencion/capa" },
          { label: bundle.action.code },
        ]} />}
        headerActions={<MetaBadge meta={{ label: `${capaStatusLabel(bundle.action.status)}`, variant: capaStatusBadgeVariant(bundle.action.status) }} />}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          {/* Trazabilidad: el código aleatorio previo a la serie CAPA-AAAA-NNNN sigue
              citado en notificaciones, motivos de hallazgo y documentos ya emitidos. */}
          {bundle.action.legacyCode && (
            <p className="text-xs text-[var(--color-text-subtle)]">Código anterior: {bundle.action.legacyCode}</p>
          )}
          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
            <h2 className="text-sm font-semibold">Acción y origen</h2>
            <dl className="mt-2">
              <Row label="Fuente" value={sourceHref
                ? <Link href={sourceHref} className="text-[var(--color-primary-ink)] hover:underline">{capaSourceDisplay(bundle.action.sourceType, bundle.action.sourceId, true)}</Link>
                : capaSourceDisplay(bundle.action.sourceType, bundle.action.sourceId, false)} />
              <Row label="Faena" value={worksiteName} />
              <Row label="Hallazgo" value={bundle.action.finding} />
              <Row label="Medida inmediata" value={bundle.action.immediateMeasure} />
              <Row label="Causa raíz" value={bundle.action.rootCause} />
              <Row label="Acción definitiva" value={bundle.action.actionDescription} />
              <Row label="Responsable" value={bundle.action.responsibleUserId
                ? userName.get(bundle.action.responsibleUserId) ?? bundle.action.responsibleUserId
                : "Sin asignar"} />
              <Row label="Responsable histórico" value={bundle.action.responsibleSnapshot} />
              <Row label="Prioridad" value={capaPriorityLabel(bundle.action.priority)} />
              <Row label="Plazo" value={`${formatDate(bundle.action.targetDate)}${overdueText ? ` · ${overdueText}` : ""}`} />
              <Row label="Conciliación" value={capaReconciliationLabel(bundle.action.reconciliationStatus)} />
              <Row label="Eficacia" value={bundle.action.effectivenessAssessment
                ? `${capaEffectivenessLabel(bundle.action.effectivenessStatus)} · ${bundle.action.effectivenessAssessment}`
                : capaEffectivenessLabel(bundle.action.effectivenessStatus)} />
            </dl>
          </section>

          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
            <h2 className="text-sm font-semibold">
              Evidencia ({bundle.evidence.filter((item) => item.status === "active").length} vigente)
            </h2>
            {bundle.evidence.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--color-text-subtle)]">Sin evidencia registrada. La acción no podrá enviarse a verificación si la exige.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {bundle.evidence.map((item) => (
                  <li key={item.id} className="border-l-2 border-[var(--color-border-strong)] pl-3 text-sm">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <span>{capaEvidenceKindLabel(item.kind)} · {item.reference}</span>
                      {item.status === "superseded" && <MetaBadge meta={{ label: "Supersedida", variant: "default" }} />}
                    </p>
                    <p className="text-xs text-[var(--color-text-subtle)]">{item.description || "Sin descripción"} · {item.uploadedByName ? `subida por ${item.uploadedByName} el ` : ""}{formatDateTime(item.createdAt)}</p>
                    {item.supersessionReason && (
                      <p className="text-xs text-[var(--color-warning-ink)]">
                        Ya no acredita el cierre: {item.supersessionReason}
                        {item.supersededAt ? ` · ${formatDateTime(item.supersededAt)}` : ""}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
            <h2 className="text-sm font-semibold">Historial inmutable</h2>
            <ol className="mt-3 space-y-3">
              {bundle.transitions.map((item) => (
                <li key={item.id} className="border-l-2 border-[var(--color-primary-line)] pl-3">
                  <p className="text-sm font-medium">
                    {item.changeType === "status"
                      ? `${capaStatusLabel(item.fromStatus ?? "Inicio")} → ${capaStatusLabel(item.toStatus ?? "")}`
                      : capaChangeTypeLabel(item.changeType)}
                  </p>
                  <p className="text-xs text-[var(--color-text-subtle)]">
                    {formatDateTime(item.createdAt)} · {item.actorName ?? userName.get(item.actorUserId) ?? "Usuario desconocido"}
                    {item.reason ? ` · ${item.reason}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          </section>

          {bundle.followups.length > 0 && (
            <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
              <h2 className="text-sm font-semibold">Seguimientos</h2>
              <ul className="mt-3 space-y-2">
                {bundle.followups.map((item) => (
                  <li key={item.id} className="text-sm">
                    <span className="font-medium">{item.progress === null ? "Seguimiento" : `${item.progress}%`}</span>
                    {` · ${item.note}`}
                    <span className="block text-xs text-[var(--color-text-subtle)]">{formatDateTime(item.createdAt)}{item.authorName ? ` · ${item.authorName}` : ""}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Cada cambio exitoso sube `version` y uno fallido no: con esta llave los
            campos se vacían tras guardar y conservan lo tecleado ante un error. */}
        <CapaControls
          key={`${bundle.action.id}:${bundle.action.version}`}
          action={{
            id: bundle.action.id,
            version: bundle.action.version,
            status: bundle.action.status as CapaStatus,
            priority: bundle.action.priority,
            targetDate: bundle.action.targetDate,
            responsibleUserId: bundle.action.responsibleUserId,
            reconciliationStatus: bundle.action.reconciliationStatus,
            sourceType: bundle.action.sourceType,
            sourceId: bundle.action.sourceId,
            creatorUserId: bundle.action.createdByUserId,
            completedByUserId: bundle.action.completedByUserId,
            verifiedByUserId: bundle.action.verifiedByUserId,
            evidenceRequired: bundle.action.evidenceRequired,
            evidenceCount: bundle.evidence.filter((item) => item.status === "active" && item.kind !== "note").length,
          }}
          viewerUserId={session.user.id}
          closerNames={closerNames}
          users={users}
          permissions={{
            manage: can(session, "prevention:capa:manage"),
            complete: can(session, "prevention:capa:complete"),
            verify: can(session, "prevention:capa:verify"),
            close: can(session, "prevention:capa:close"),
            reconcile: can(session, "prevention:capa:reconcile"),
            overrideSegregation: can(session, "prevention:capa:override_segregation"),
          }}
        />
      </div>
    </PageContainer>
  )
}
