import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"

export default function Loading() {
  return (
    <>
      <PageHeader
        title="Conciliación de peajes"
        breadcrumb={<Breadcrumbs items={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Peajes", href: "/peajes" }, { label: "Conciliación" }]} />}
      />
      <SkeletonPage rows={8} />
    </>
  )
}
