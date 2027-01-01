import { PageContainer } from "@/components/ui/page-container"
import { SkeletonPage } from "@/components/ui/skeleton"

export default function Loading() {
  return <PageContainer><SkeletonPage rows={6} /></PageContainer>
}
