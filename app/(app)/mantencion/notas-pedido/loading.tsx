import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { Skeleton, SkeletonPage } from "@/components/ui/skeleton"

/**
 * Reserva el alto de las pestañas y de la barra de filtros antes de las filas, como `panel/loading.tsx`,
 * para que la lista no salte al resolver (UI-TRV-3).
 */
export default function Loading() {
  return (
    <PageContainer>
      <PageHeader title="Notas de pedido" breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Notas de pedido" }]} />
      <Skeleton className="mb-4 h-9 w-full max-w-xl" />
      <Skeleton className="mb-6 h-14 w-full" />
      <SkeletonPage rows={8} />
    </PageContainer>
  )
}
