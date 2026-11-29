import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"

/** Ficha de la nota: `workbench`, como su página (UI-TRV-3). */
export default function Loading() {
  return (
    <PageContainer width="workbench">
      <PageHeader title="Nota de pedido" breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Notas de pedido", href: "/mantencion/notas-pedido" }]} />
      <SkeletonPage rows={4} />
    </PageContainer>
  )
}
