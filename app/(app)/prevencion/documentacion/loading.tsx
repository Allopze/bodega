import { SkeletonPage } from "@/components/ui/skeleton"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"

export default function Loading() {
  return (
    <PageContainer width="workbench">
      <PageHeader
        title="Registro documental"
        breadcrumb={<Breadcrumbs items={[{ label: "Prevención", href: "/prevencion" }, { label: "Registro documental" }]} />}
      />
      <SkeletonPage rows={8} />
    </PageContainer>
  )
}
