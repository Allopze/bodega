import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"

/** Mismo ancho que la página (`PageContainer` por defecto): el esqueleto no salta al resolver (UI-TRV-3). */
export default function Loading() {
  return (
    <PageContainer>
      <PageHeader title="Órdenes de trabajo" breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Órdenes de trabajo" }]} />
      <SkeletonPage rows={8} />
    </PageContainer>
  )
}
