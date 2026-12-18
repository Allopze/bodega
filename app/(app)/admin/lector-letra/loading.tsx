import { SkeletonPage } from "@/components/ui/skeleton"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"

const BREADCRUMBS = (
  <Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Administración", href: "/admin" }, { label: "Lector de letra" }]} />
)

export default function Loading() {
  return (
    <>
      <PageHeader title="Lector de letra" breadcrumb={BREADCRUMBS} />
      <SkeletonPage rows={5} />
    </>
  )
}
