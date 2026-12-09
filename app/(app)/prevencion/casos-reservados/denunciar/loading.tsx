import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"

export default function Loading() {
  return (
    <PageContainer>
      <PageHeader title="Denunciar acoso o violencia" />
      <SkeletonPage rows={5} />
    </PageContainer>
  )
}
