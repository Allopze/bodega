import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"

export default function Loading() {
  return (
    <>
      <PageHeader
        title="Consultas a los portales"
        breadcrumb={<Breadcrumbs items={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Peajes", href: "/peajes" }, { label: "Portales" }]} />}
      />
      <SkeletonPage rows={8} />
    </>
  )
}
