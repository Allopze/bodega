import type { Metadata } from "next"
import {redirect} from "next/navigation"
import {requirePermission} from "@/lib/auth/can"
import {resolveWorksiteScope} from "@/lib/auth/scope"
import {PageContainer} from "@/components/ui/page-container"
import {ExportLink} from "@/components/ui/export-button"
import {Breadcrumbs, PageHeader} from "@/components/ui/page-header"
import {listEppCoverageGaps, listEppPositionsForRequirement, listEppProductFamiliesForRequirement, listEppRequirements, listEppTypesForRequirement, listMiperHazardsForRequirement, listRequirementWorksites, getEppCoverageDataHealth} from "@/lib/services/prevention-epp"
import {canCreateEppRequirement, isEvaluableScope, isLegacyPositionRequirement} from "@/lib/prevention/epp"
import {EppTabs} from "./epp-tabs"
import {NewRequirementDialog} from "./epp-dialogs"
import {CoverageDataHealth} from "./coverage-data-health"

import {PdtpScheduledActivityPanelServer} from "@/components/prevention/pdtp-scheduled-activity-panel-server"

export const metadata: Metadata = { title: "Requisitos de EPP" }

export default async function EppPreventivoPage() {
  let session
  try { session = await requirePermission("prevention:epp:view") }
  catch { redirect("/forbidden") }

  const access = {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }
  const canManage = session.user.permissions.includes("prevention:epp:manage")
  // Global (y por cargo sin faena) rigen en todas las faenas: el servidor sólo los acepta con alcance total.
  // Quien ve sólo su faena declara por faena o por cargo dentro de su faena (FR-13).
  const allowOrgWideScopes = access.scope.mode === "all"

  const [gaps, requirements, eppTypes, families, worksites, dataHealth, positions, hazards] = await Promise.all([
    listEppCoverageGaps(access),
    listEppRequirements(access),
    listEppTypesForRequirement(access),
    listEppProductFamiliesForRequirement(access),
    canManage ? listRequirementWorksites(access) : Promise.resolve([]),
    getEppCoverageDataHealth(access),
    canManage ? listEppPositionsForRequirement(access) : Promise.resolve([]),
    canManage ? listMiperHazardsForRequirement(access) : Promise.resolve([]),
  ])

  return (
    <PageContainer>
      <PageHeader
        title="Requisitos de EPP"
        description="Qué EPP exige cada cargo o faena y qué falta entregar."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención" },
          { label: "Requisitos de EPP" },
        ]} />}
        actions={
          <div className="flex items-center gap-2">
            <ExportLink href="/api/prevencion/epp/export" label="Exportar cobertura" />
            {canCreateEppRequirement({ canManage, eppTypes, worksites, allowOrgWideScopes }) && (
              <NewRequirementDialog eppTypes={eppTypes} families={families} worksites={worksites} allowOrgWideScopes={allowOrgWideScopes} positions={positions} hazards={hazards} />
            )}
          </div>
        }
      />
      <CoverageDataHealth
        unclassifiedFamilies={dataHealth.unclassifiedFamilies}
        ignoredDeliveries={dataHealth.ignoredDeliveries}
        canFix={session.user.permissions.includes("admin:products")}
      />
      <EppTabs
        gaps={gaps}
        requirements={requirements.map((row) => ({
          id: row.requirement.id,
          eppTypeLabel: row.eppTypeLabel,
          scopeType: row.requirement.scopeType,
          scopeValue: row.requirement.scopeValue,
          worksiteName: row.worksiteName,
          enforcement: row.requirement.enforcement,
          reason: row.requirement.reason,
          isActive: row.requirement.isActive,
          preferredFamilyName: row.preferredFamilyName,
          isEvaluable: isEvaluableScope(row.requirement.scopeType),
          hasWorksite: row.requirement.worksiteId !== null,
          worksiteId: row.requirement.worksiteId,
          legacyPosition: isLegacyPositionRequirement(row.requirement),
          riskEntryId: row.requirement.riskEntryId,
          riskHazardLabel: row.requirement.riskEntryId ? (row.riskHazard?.trim() || row.riskHazardCode || "Peligro citado") : null,
        }))}
        eppTypes={eppTypes}
        families={families}
        worksites={worksites}
        canManage={canManage}
        allowOrgWideScopes={allowOrgWideScopes}
        positions={positions}
        hazards={hazards}
      />
      <PdtpScheduledActivityPanelServer connectorKey="epp" />
    </PageContainer>
  )
}
