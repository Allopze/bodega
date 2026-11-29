import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { DashboardSectionFallback } from "@/components/dashboard/dashboard-section"

/**
 * Reserva el alto de las pestañas, de la barra de filtros y de una sección de gráficos. Sirve para las cuatro
 * pestañas: `loading.tsx` no lee `searchParams`, así que no sabe si el enlace va a «Hoy» o a otra (UI-PAN-26).
 */
export default function Loading() {
  return (
    <PageContainer>
      <PageHeader
        title="Panel de mantención"
        breadcrumb={<Breadcrumbs items={[
          { label: "Control operacional", href: "/control-operacional" },
          { label: "Mantención" },
          { label: "Panel" },
        ]} />}
      />
      <Skeleton className="mb-4 h-11 w-full" />
      <Skeleton className="mb-6 h-9 w-full" />
      <div className="space-y-8">
        <DashboardSectionFallback />
      </div>
    </PageContainer>
  )
}
