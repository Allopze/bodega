import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { Printer } from "@phosphor-icons/react/dist/ssr"
import { Button } from "@/components/ui/button"
import { LIFTING_PLAN_EDITABLE_PERMIT_STATUSES } from "@/lib/prevention/lifting"
import { LiftingPlanSection } from "@/components/prevention/lifting-plan-section"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import {
  evaluatePermitReadiness,
  getPermitCompetence,
  getPermitLinksForDetail,
  getWorkPermitDetail,
  permitCloseNeedsSummary,
} from "@/lib/services/prevention-permits"
import { preventionAckLink } from "@/lib/services/prevention-ack-token"
import { PermitDetail } from "./permit-detail"

export const metadata: Metadata = { title: "Permiso de trabajo" }

/**
 * PER-002 (auditoría 2026-09-14): enlace de acuse para el integrante SIN una
 * cuenta que abra el permiso. Antes no había nada que entregarle: el acuse exigía
 * sesión, así que su fila decía "Pendiente" para siempre y —con el bloqueador de
 * PER-001— el permiso no podía activarse nunca. Sólo se emite para quien no puede
 * acusar con su cuenta y aún no acusó. PREV-M06: el enlace vence; su fecha viaja para mostrarla.
 */
function crewAckLink(item: { id: string; crewUserId: string | null; acknowledgedAt: string | null }) {
  if (item.crewUserId || item.acknowledgedAt) return { ackLink: null, ackLinkExpiresAt: null }
  const link = preventionAckLink("permiso", item.id)
  return { ackLink: link.path, ackLinkExpiresAt: link.expiresAt.toISOString() }
}

export default async function PermisoPage({ params }: { params: Promise<{ permitId: string }> }) {
  const { permitId } = await params

  let auth
  try { auth = await requirePermission("prevention:permits:view") }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/permisos")}`) }

  const access = {
    userId: auth.user.id,
    scope: resolveWorksiteScope(auth),
    permissions: auth.user.permissions,
  }

  const detail = await getWorkPermitDetail(permitId, access)
  if (!detail) notFound()

  const [readiness, links, competence, closeNeedsSummary] = await Promise.all([
    evaluatePermitReadiness(permitId, access),
    getPermitLinksForDetail(detail.permit, access),
    getPermitCompetence(
      { id: detail.permit.id, worksiteId: detail.permit.worksiteId, category: detail.typeCategory },
      detail.crew.map((item) => ({ workerId: item.workerId, label: `${item.workerLastName}, ${item.workerFirstName}` })),
      access,
    ),
    detail.permit.status === "active" || detail.permit.status === "suspended" ? permitCloseNeedsSummary(permitId) : false,
  ])
  const isLifting = detail.typeCategory === "izaje"

  return (
    <PageContainer>
      <PageHeader
        title={`${detail.typeName} · ${detail.permit.code}`}
        description={`${detail.worksiteName} · ${detail.permit.location}`}
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención" },
          { label: "Permisos de trabajo", href: "/prevencion/permisos" },
          { label: detail.permit.code },
        ]} />}
        actions={
          <Button asChild size="sm" variant="secondary" className="min-h-11 sm:min-h-0">
            <Link href={`/prevencion/permisos/${detail.permit.id}/print`}>
              <Printer size={16} aria-hidden="true" />
              Imprimir
            </Link>
          </Button>
        }
      />
      {/* Trazabilidad: el código aleatorio previo a la serie PT-AAAA-NNNN sigue
          citado en avisos, bitácoras y permisos ya impresos. */}
      {detail.permit.legacyCode && (
        <p className="mb-3 text-xs text-[var(--color-text-subtle)]">Código anterior: {detail.permit.legacyCode}</p>
      )}
      <PermitDetail
        permit={{
          id: detail.permit.id,
          code: detail.permit.code,
          status: detail.permit.status,
          taskDescription: detail.permit.taskDescription,
          location: detail.permit.location,
          riskEntryId: detail.permit.riskEntryId,
          plannedStartAt: detail.permit.plannedStartAt,
          plannedEndAt: detail.permit.plannedEndAt,
          extendedUntilAt: detail.permit.extendedUntilAt,
          extensionReason: detail.permit.extensionReason,
          rejectionReason: detail.permit.rejectionReason,
          suspensionReason: detail.permit.suspensionReason,
          closureSummary: detail.permit.closureSummary,
          cancellationReason: detail.permit.cancellationReason,
          requestedByUserId: detail.permit.requestedByUserId,
          version: detail.permit.version,
        }}
        typeName={detail.typeName}
        typeCode={detail.typeCode}
        category={detail.typeCategory}
        links={links}
        competence={competence.rows}
        liftingSection={isLifting ? (
          // Solo lectura cuando el permiso ya está vigente o terminó; suspendido sí se corrige.
          <LiftingPlanSection
            permitId={detail.permit.id}
            worksiteId={detail.permit.worksiteId}
            canManage={auth.user.permissions.includes("prevention:lifting:manage")}
            readOnly={!LIFTING_PLAN_EDITABLE_PERMIT_STATUSES.includes(detail.permit.status)}
          />
        ) : undefined}
        requiresIsolation={detail.requiresIsolation}
        requiresMeasurement={detail.requiresMeasurement}
        requiresJsa={detail.requiresJsa}
        maxDurationHours={detail.maxDurationHours}
        worksiteName={detail.worksiteName}
        supervisorName={detail.supervisorName}
        requesterName={detail.requesterName}
        controls={detail.controls.map((item) => ({
          id: item.id,
          description: item.description,
          isMandatory: item.isMandatory,
          verified: item.verified,
          notApplicableReason: item.notApplicableReason,
        }))}
        isolations={detail.isolations.map((item) => ({
          id: item.id,
          energySource: item.energySource,
          equipmentTag: item.equipmentTag,
          isolationMethod: item.isolationMethod,
          lockTagId: item.lockTagId,
          appliedAt: item.appliedAt,
          verifiedZeroEnergy: item.verifiedZeroEnergy,
          removedAt: item.removedAt,
        }))}
        measurements={detail.measurements.map((item) => ({
          id: item.id,
          parameter: item.parameter,
          value: item.value,
          unit: item.unit,
          acceptableMin: item.acceptableMin,
          acceptableMax: item.acceptableMax,
          withinRange: item.withinRange,
          equipmentTag: item.equipmentTag,
          takenAt: item.takenAt,
        }))}
        jsaSteps={detail.jsaSteps.map((item) => ({
          stepOrder: item.stepOrder,
          stepDescription: item.stepDescription,
          hazards: item.hazards as string[],
          controls: item.controls as string[],
          residualRisk: item.residualRisk,
        }))}
        crew={detail.crew.map((item) => ({
          id: item.id,
          workerId: item.workerId,
          workerName: `${item.workerLastName}, ${item.workerFirstName}`,
          role: item.role,
          acknowledgedAt: item.acknowledgedAt,
          crewUserId: item.crewUserId,
          ...crewAckLink(item),
        }))}
        readiness={readiness}
        closeNeedsSummary={closeNeedsSummary}
        currentUserId={auth.user.id}
        canRequest={auth.user.permissions.includes("prevention:permits:request")}
        canVerify={auth.user.permissions.includes("prevention:permits:verify")}
        canApprove={auth.user.permissions.includes("prevention:permits:approve")}
        canActivate={auth.user.permissions.includes("prevention:permits:activate")}
        canSuspend={auth.user.permissions.includes("prevention:permits:suspend")}
        canClose={auth.user.permissions.includes("prevention:permits:close")}
      />
    </PageContainer>
  )
}
