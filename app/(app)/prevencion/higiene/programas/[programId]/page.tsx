import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { listExposureGroups, listProgramEnrollments } from "@/lib/services/prevention-hygiene"
import {
  listActivePositionOptions,
  listAdminOrgRequests,
  listPositionTransfers,
} from "@/lib/services/prevention-occupational-health"
import { OCCUPATIONAL_HEALTH_PERMISSIONS } from "@/lib/prevention/occupational-health"
import { ProgramDetail } from "./program-detail"
import { OccupationalHealthSection } from "./occupational-health-section"

export const metadata: Metadata = { title: "Programa de vigilancia" }

export default async function ProgramaPage({ params }: { params: Promise<{ programId: string }> }) {
  const { programId } = await params

  let auth
  try { auth = await requirePermission("prevention:hygiene:view") }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/higiene/programas")}`) }

  const access = {
    userId: auth.user.id,
    scope: resolveWorksiteScope(auth),
    permissions: auth.user.permissions,
  }

  const detail = await listProgramEnrollments(programId, access)
  if (!detail) notFound()

  // Matricular y registrar resultados son `assess` en el servidor
  // (`enrollGroupInSurveillance`, `recordSurveillanceOutcome`), no `manage` (D8).
  const canAssess = auth.user.permissions.includes("prevention:hygiene:assess")
  const allGroups = canAssess ? await listExposureGroups(access) : []
  const eligibleGroups = allGroups.filter((row) => row.group.worksiteId === detail.program.worksiteId && row.group.isActive)

  // RIE-19: solicitudes al organismo administrador y traslados de puesto (arts. 67-70 DS 44).
  const canManageHealth = OCCUPATIONAL_HEALTH_PERMISSIONS.request.some((permission) => auth.user.permissions.includes(permission))
  const enrolledWorkers = [...new Map(detail.enrollments.map((item) => [item.workerId, item.workerName] as const)).entries()]
    .map(([id, name]) => ({ id, name }))
  const [requests, transfers, positions] = await Promise.all([
    listAdminOrgRequests(access, { worksiteId: detail.program.worksiteId }),
    listPositionTransfers(access, { workerIds: enrolledWorkers.map((item) => item.id) }),
    canManageHealth ? listActivePositionOptions() : Promise.resolve([]),
  ])

  return (
    <PageContainer>
      <PageHeader
        title={detail.program.name}
        description={detail.program.protocol}
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención" },
          { label: "Higiene", href: "/prevencion/higiene" },
          { label: detail.program.name },
        ]} />}
      />
      <ProgramDetail
        program={{
          id: detail.program.id,
          code: detail.program.code,
          name: detail.program.name,
          protocol: detail.program.protocol,
          periodicityMonths: detail.program.periodicityMonths,
          legalBasis: detail.program.legalBasis,
          status: detail.program.status,
        }}
        enrollments={detail.enrollments.map((item) => ({
          id: item.id,
          workerId: item.workerId,
          workerName: item.workerName,
          groupName: item.groupName,
          enrolledOn: item.enrolledOn,
          dueOn: item.dueOn,
          status: item.status,
          attendedOn: item.attendedOn,
          absenceReason: item.absenceReason,
          updatedAt: item.updatedAt,
        }))}
        eligibleGroups={eligibleGroups.map((row) => ({ id: row.group.id, name: row.group.name, memberCount: row.memberCount }))}
        canAssess={canAssess}
      />
      <div className="mt-8">
        <OccupationalHealthSection
          canManage={canManageHealth}
          groups={eligibleGroups.map((row) => ({ id: row.group.id, name: row.group.name }))}
          workers={enrolledWorkers}
          positions={positions}
          requests={requests.map((item) => ({
            id: item.id,
            kind: item.kind,
            requestedOn: item.requestedOn,
            folio: item.folio,
            status: item.status,
            response: item.response,
            respondedOn: item.respondedOn,
            evidencePath: item.evidencePath,
            subject: item.workerName ?? item.groupName ?? "—",
          }))}
          transfers={transfers.map((item) => ({
            id: item.id,
            workerName: item.workerName,
            fromPositionLabel: item.fromPositionLabel,
            toPositionLabel: item.toPositionLabel,
            transferredOn: item.transferredOn,
            reason: item.reason,
          }))}
        />
      </div>
    </PageContainer>
  )
}
