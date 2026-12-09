import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { db } from "@/db"
import { listEmergencyDrillSlots, resolveProgramActivationPeriod } from "@/lib/services/prevention-program-slots"
import { resolveProgramSlotYear } from "@/lib/prevention/program-slots-2026"
import { getPdtpOperationalYears } from "@/lib/services/prevention-pdtp"
import { can, requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { DeclareImminentRiskButton } from "@/components/prevention/declare-imminent-risk-button"
import { WhoCanApprove } from "@/components/prevention/who-can-approve"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import {
  getEmergencyPlanDetail,
  listEmergencyAssignees,
  listEmergencyRiskOptions,
  listEmergencyWorkers,
} from "@/lib/services/prevention-emergency"
import { listEmergencyScenarioTypes } from "@/lib/services/prevention-emergency-catalog"
import { listLinkableResources } from "@/lib/services/worksite-inventory"
import { PlanDetail } from "./plan-detail"
import { resolveAdminOrganizationText } from "@/lib/prevention/emergency-threats"
import { ADMIN_ORGANIZATION_LABEL, getPreventionCompanyProfile } from "@/lib/services/system-settings"
import { listCatalogActivities } from "@/lib/services/pdtp/catalog-activities"
import { listPdtpAccreditationBindings } from "@/lib/services/pdtp/accreditation-bindings"

export const metadata: Metadata = { title: "Plan de emergencia" }

export default async function PlanEmergenciaPage({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: Promise<{ anio?: string | string[] }> }) {
  const { planId } = await params
  const query = await searchParams

  let auth
  try { auth = await requirePermission("prevention:emergency:view") }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/emergencias")}`) }

  const access = {
    userId: auth.user.id,
    scope: resolveWorksiteScope(auth),
    permissions: auth.user.permissions,
  }

  const detail = await getEmergencyPlanDetail(planId, access)
  if (!detail) notFound()

  const canManage = auth.user.permissions.includes("prevention:emergency:manage")
  // PREV-C03.4/C03.7: el año de las casillas viene de ?anio o, si falta, del
  // año operativo (en enero puede seguir siendo el anterior).
  const slotYear = resolveProgramSlotYear(Array.isArray(query.anio) ? query.anio[0] : query.anio, (await getPdtpOperationalYears()).primary)
  const canApprove = auth.user.permissions.includes("prevention:emergency:approve")
  const canExecuteDrill = auth.user.permissions.includes("prevention:emergency:drill_execute")

  // La faena del plan se pasa al servicio, no se filtra después: el tope de la
  // consulta se aplicaba antes del filtro y truncaba dotación arbitrariamente
  // (EMERGENCIAS-11).
  const [eligibleWorkers, assignees, linkableResources, catalogActivities, bindings, catalogScenarioTypes, drillSlots, activationPeriod, companyProfile, riskOptions] = await Promise.all([
    canManage || canExecuteDrill ? listEmergencyWorkers(access, detail.plan.worksiteId) : Promise.resolve([]),
    canExecuteDrill ? listEmergencyAssignees(access) : Promise.resolve([]),
    // Inventario de la faena que este plan todavía no declara. El padrón se
    // carga en Administración → Inventario de faena; el plan sólo elige.
    canManage ? listLinkableResources(detail.plan.worksiteId) : Promise.resolve([]),
    listCatalogActivities(),
    listPdtpAccreditationBindings({ sourceType: "emergencia", sourceIds: [detail.plan.id] }),
    listEmergencyScenarioTypes({ includeInactive: true }),
    listEmergencyDrillSlots(db, [detail.plan.worksiteId], slotYear),
    resolveProgramActivationPeriod(detail.plan.worksiteId, slotYear),
    getPreventionCompanyProfile(),
    // RIE-12: riesgos de la MIPER vigente, sólo para quien puede agregar escenarios.
    canManage && detail.plan.status === "draft" ? listEmergencyRiskOptions(detail.plan.worksiteId, access) : Promise.resolve([]),
  ])

  const usedScenarioTypes = new Set(detail.scenarios.map((scenario) => scenario.type))
  // RIE-23: los procedimientos sembrados nombran al organismo administrador con
  // un marcador; se resuelve con el perfil de la empresa (Departamento de
  // Prevención), o queda «organismo administrador (Verificar)» si no se declaró.
  const adminOrganizationLabel = companyProfile.adminOrganization ? ADMIN_ORGANIZATION_LABEL[companyProfile.adminOrganization] : null
  const scenarios = detail.scenarios.map((scenario) => ({
    ...scenario,
    responseProcedure: resolveAdminOrganizationText(scenario.responseProcedure, adminOrganizationLabel),
  }))
  const scenarioTypes = catalogScenarioTypes.filter((scenarioType) => scenarioType.isActive || usedScenarioTypes.has(scenarioType.code))

  return (
    <PageContainer>
      <PageHeader
        title={detail.plan.title}
        description={`${detail.plan.code} · ${detail.worksiteName}`}
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención", href: "/prevencion" },
          { label: "Gestión de riesgos de desastres", href: "/prevencion/cgrd" },
          { label: "Plan de emergencia", href: "/prevencion/emergencias" },
          { label: detail.plan.title },
        ]} />}
        // RIE-15: declarar un riesgo grave e inminente desde el plan de emergencia.
        actions={can(auth, "prevention:imminent_risk:declare")
          ? <DeclareImminentRiskButton worksiteId={detail.plan.worksiteId} variant="secondary" />
          : undefined}
      />
      {/* Trazabilidad: el código aleatorio previo a la serie PE-AAAA-NNNN sigue
          citado en documentos y mensajes ya emitidos. */}
      {detail.plan.legacyCode && (
        <p className="mb-3 text-xs text-[var(--color-text-subtle)]">Código anterior: {detail.plan.legacyCode}</p>
      )}
      <PlanDetail
        plan={{
          id: detail.plan.id,
          code: detail.plan.code,
          title: detail.plan.title,
          status: detail.plan.status,
          description: detail.plan.description,
          createdByUserId: detail.plan.createdByUserId,
          version: detail.plan.version,
          pdtpActivityNumbers: detail.plan.pdtpActivityNumbers ?? [],
          approvedAt: detail.plan.approvedAt,
          approverName: detail.approverName,
          diffusedOn: detail.plan.diffusedOn,
          diffusionMedium: detail.plan.diffusionMedium,
          diffusionEvidencePath: detail.plan.diffusionEvidencePath,
        }}
        minimumCoverage={detail.minimumCoverage}
        missingScenariosJustification={detail.missingScenariosJustification}
        riskOptions={riskOptions}
        approvalNote={
          <WhoCanApprove
            permission="prevention:emergency:approve"
            worksiteId={detail.plan.worksiteId}
            currentUserId={auth.user.id}
            subject="el plan de emergencia"
          />
        }
        worksiteName={detail.worksiteName}
        readiness={detail.readiness}
        scenarios={scenarios}
        scenarioTypes={scenarioTypes}
        roles={detail.roles.map((role) => ({
          id: role.id,
          roleName: role.roleName,
          assigneeName: role.assigneeName,
          backupName: role.backupName,
        }))}
        resources={detail.resources}
        linkableResources={linkableResources}
        contacts={detail.contacts}
        drillSlots={drillSlots.map((slot) => ({
          id: slot.id,
          version: slot.version,
          slotKey: slot.slotKey,
          scheduledMonth: slot.scheduledMonth,
          scheduledWeek: slot.scheduledWeek,
          status: slot.status as "pending" | "completed" | "not_completed" | "not_applicable",
          observation: slot.observation,
          notApplicableReason: slot.notApplicableReason,
          fulfilledLabel: slot.drillId ? "Cumplida por un simulacro registrado" : null,
        }))}
        slotYear={slotYear}
        activationPeriod={activationPeriod}
        drills={detail.drills.map((drill) => ({
          id: drill.id,
          scenarioType: drill.scenarioType,
          scenarioTypeLabelSnapshot: drill.scenarioTypeLabelSnapshot,
          scheduledFor: drill.scheduledFor,
          status: drill.status,
          outcome: drill.outcome,
          activeEvidenceCount: drill.activeEvidenceCount,
          version: drill.version,
          participantsCount: drill.participantsCount,
          simulatesRealEmergency: drill.simulatesRealEmergency,
        }))}
        eligibleWorkers={eligibleWorkers.map((worker) => ({
          id: worker.id,
          name: `${worker.lastName}, ${worker.firstName}`,
          position: worker.position,
        }))}
        assignees={assignees}
        currentUserId={auth.user.id}
        canManage={canManage}
        canApprove={canApprove}
        canExecuteDrill={canExecuteDrill}
        catalogActivities={catalogActivities.map((activity) => ({ id: activity.id, code: activity.code, title: activity.title, description: activity.description, status: activity.status as "draft" | "active" | "retired" }))}
        catalogActivityIds={bindings.filter((binding) => binding.eventType === "complete_drill" && binding.isActive).map((binding) => binding.catalogActivityId)}
      />
    </PageContainer>
  )
}
