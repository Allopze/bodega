import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { can, requireAuth } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { MetaBadge } from "@/components/states/state-badge"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { CONTAINER_STATUS_LABELS, containerStatusVariant, type ContainerStatus } from "@/lib/prevention/containers"
import { getContainerDetail, listWorksitesForContainers } from "@/lib/services/prevention-containers"
import { Card } from "@/components/ui/card"
import { ContainerDetailActions } from "../container-list"
import { ContainerInspectionHistory } from "./inspection-history"

export const metadata: Metadata = { title: "Contenedor" }

export default async function ContenedorDetallePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "admin:containers")) redirect("/forbidden")

  const access = {
    userId: session.user.id,
    permissions: session.user.permissions,
    scope: serviceWorksiteScope(session),
  }
  let detail
  try { detail = await getContainerDetail(id, access) }
  catch { notFound() }
  const worksiteOptions = await listWorksitesForContainers(access)

  const { container, worksiteName, inspections } = detail
  const status = container.status as ContainerStatus

  return <PageContainer width="workbench">
    <PageHeader
      title={container.code}
      description={`${worksiteName} · ${container.location}`}
      breadcrumb={<Breadcrumbs items={[
        { label: "Inicio", href: "/dashboard" },
        { label: "Administración", href: "/admin" },
        { label: "Contenedores", href: "/admin/contenedores" },
        { label: container.code },
      ]} />}
      actions={<ContainerDetailActions
        worksites={worksiteOptions}
        row={{
          id: container.id,
          worksiteId: container.worksiteId,
          worksiteName,
          code: container.code,
          location: container.location,
          status: container.status,
          notes: container.notes,
          isActive: container.isActive,
          version: container.version,
          inspectionCount: inspections.length,
        }}
      />}
    />

    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card as="section" variant="floating" aria-labelledby="container-status-heading" className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 id="container-status-heading" className="text-sm font-semibold text-[var(--color-text)]">Datos del contenedor</h2>
          <MetaBadge meta={{ label: `${CONTAINER_STATUS_LABELS[status] ?? container.status}`, variant: containerStatusVariant(status) }} dot />
        </div>
        <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--color-text-subtle)]">Faena</dt>
            <dd className="font-medium text-[var(--color-text)]">{worksiteName}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--color-text-subtle)]">Ubicación</dt>
            <dd className="font-medium text-[var(--color-text)]">{container.location}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--color-text-subtle)]">Vigencia</dt>
            <dd className="text-[var(--color-text)]">{container.isActive ? "Vigente en el catálogo" : "Retirado del catálogo"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-[var(--color-text-subtle)]">Observaciones</dt>
            <dd className="text-[var(--color-text)]">{container.notes ?? "Sin observaciones"}</dd>
          </div>
        </dl>
      </Card>

      <Card as="aside" variant="floating" className="p-5" aria-labelledby="container-history-heading">
        <h2 id="container-history-heading" className="text-sm font-semibold text-[var(--color-text)]">Inspecciones de este contenedor</h2>
        <div className="mt-3">
          <ContainerInspectionHistory inspections={inspections.map((inspection) => ({
            id: inspection.id,
            code: inspection.code,
            subjectLabel: inspection.subjectLabel,
            executedAt: inspection.executedAt,
            compliancePercent: inspection.compliancePercent,
            nonConformingCount: inspection.nonConformingCount,
          }))} />
        </div>
      </Card>
    </div>
  </PageContainer>
}
