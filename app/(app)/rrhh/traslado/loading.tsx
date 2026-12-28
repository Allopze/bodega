import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"
import { BREADCRUMB, TITLE } from "./labels"

export default function Loading() {
  return (
    <PageContainer>
      <PageHeader title={TITLE} breadcrumb={BREADCRUMB} />
      <SkeletonPage rows={6} />
    </PageContainer>
  )
}
