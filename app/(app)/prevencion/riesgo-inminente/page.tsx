import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { can, requireAnyPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { DeclareImminentRiskButton } from "@/components/prevention/declare-imminent-risk-button"
import { WhoCanApprove } from "@/components/prevention/who-can-approve"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { IMMINENT_RISK_VERIFY_NOTE } from "@/lib/prevention/imminent-risk"
import { IMMINENT_RISK_RESUME_PERMISSIONS, listImminentRiskEvents } from "@/lib/services/prevention-imminent-risk"
import { ImminentRiskList } from "./imminent-risk-list"

export const metadata: Metadata = { title: "Riesgo grave e inminente" }

export default async function RiesgoInminentePage() {
  let session
  try { session = await requireAnyPermission(["prevention:emergency:view", "prevention:imminent_risk:declare"]) }
  catch { redirect("/forbidden") }

  const access = {
    userId: session.user.id,
    userName: session.user.name ?? "Sin nombre",
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }
  const rows = await listImminentRiskEvents(access)
  const canDeclare = can(session, "prevention:imminent_risk:declare")
  const canResume = IMMINENT_RISK_RESUME_PERMISSIONS.some((permission) => access.permissions.includes(permission))
  const canNotice = access.permissions.includes("prevention:emergency:manage") || canDeclare
  const hasOpen = rows.some((row) => !row.event.resumedAt)

  return (
    <PageContainer>
      <PageHeader
        title="Riesgo grave e inminente"
        description="Labores interrumpidas por un riesgo grave e inminente, con el aviso al CPHS y al mandante y la autorización para reanudar."
        breadcrumb={<Breadcrumbs items={[
          { label: "Prevención", href: "/prevencion" },
          { label: "Plan de emergencia", href: "/prevencion/emergencias" },
          { label: "Riesgo grave e inminente" },
        ]} />}
        actions={canDeclare ? <DeclareImminentRiskButton /> : undefined}
      />
      <div className="mb-4 space-y-2">
        <p className="text-xs text-[var(--color-text-muted)]">
          <span className="font-medium">Verificar:</span> {IMMINENT_RISK_VERIFY_NOTE}
        </p>
        {hasOpen && (
          <WhoCanApprove
            permission="prevention:incidents:authorize_restart"
            currentUserId={access.userId}
            subject="la reanudación de la labor"
          />
        )}
      </div>
      <ImminentRiskList
        rows={rows.map((row) => ({
          id: row.event.id,
          worksiteName: row.worksiteName,
          hazard: row.event.hazard,
          task: row.event.task,
          location: row.event.location,
          interruptedByName: row.event.interruptedByName,
          interruptedAt: row.event.interruptedAt,
          committeeNotifiedAt: row.event.committeeNotifiedAt,
          mandanteNotifiedAt: row.event.mandanteNotifiedAt,
          resumedAt: row.event.resumedAt,
          resumedByName: row.resumedByName,
          resumeAuthorization: row.event.resumeAuthorization,
          capaCode: row.capaCode,
          hasCommitteeSuggestion: Boolean(row.event.committeeSuggestionId),
          hasEquipmentHold: Boolean(row.event.equipmentHoldId),
        }))}
        canResume={canResume}
        canNotice={canNotice}
        canDeclare={canDeclare}
      />
    </PageContainer>
  )
}
