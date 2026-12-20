import { SkeletonPage } from "@/components/ui/skeleton"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"

const BREADCRUMBS = (
  <Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Administración", href: "/admin" }, { label: "Configuración del sistema" }]} />
)

export default function Loading() {
  return (
    <>
      <PageHeader
        title="Configuración del sistema"
        breadcrumb={BREADCRUMBS}
      />
      <SkeletonPage rows={6} />
    </>
  )
}
