import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"

/** Ficha de la OT: `workbench`, como su página (UI-TRV-3). */
export default function Loading() {
  return (
    <PageContainer width="workbench">
      <PageHeader title="Orden de trabajo" breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Órdenes de trabajo", href: "/mantencion/ot" }]} />
      <SkeletonPage rows={8} />
    </PageContainer>
  )
}
