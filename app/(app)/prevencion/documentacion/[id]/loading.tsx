import { SkeletonPage } from "@/components/ui/skeleton"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"

export default function Loading() {
  return (
    <PageContainer width="workbench">
      <PageHeader
        title="Detalle documental SST"
        breadcrumb={<Breadcrumbs items={[{ label: "Prevención", href: "/prevencion" }, { label: "Registro documental", href: "/prevencion/documentacion" }, { label: "Detalle" }]} />}
      />
      <SkeletonPage rows={6} />
    </PageContainer>
  )
}
