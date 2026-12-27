import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"

export default function Loading() {
  return (
    <PageContainer>
      <PageHeader title="Ausencias" breadcrumb={<Breadcrumbs items={[{ label: "Recursos Humanos" }, { label: "Ausencias" }]} />} />
      <SkeletonPage rows={6} />
    </PageContainer>
  )
}
