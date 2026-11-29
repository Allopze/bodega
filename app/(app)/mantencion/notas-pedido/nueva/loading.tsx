import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"

/** Formulario de alta: `form`, como su página (UI-TRV-3). */
export default function Loading() {
  return (
    <PageContainer width="form">
      <PageHeader
        title="Nueva nota de pedido"
        breadcrumb={[
          { label: "Control operacional", href: "/control-operacional" },
          { label: "Mantención" },
          { label: "Notas de pedido", href: "/mantencion/notas-pedido" },
          { label: "Nueva" },
        ]}
      />
      <SkeletonPage rows={6} />
    </PageContainer>
  )
}
