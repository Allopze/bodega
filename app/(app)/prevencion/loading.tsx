import { SkeletonPage } from "@/components/ui/skeleton"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"

// El esqueleto dice el título de SU ruta: heredado del padre, /prevencion y sus
// hijas sin `loading.tsx` propio parpadeaban «Evaluaciones SST» antes de pintar
// la página real.
export default function Loading() {
  return (
    <PageContainer width="workbench">
      <PageHeader
        title="Inicio de prevención"
        breadcrumb={<Breadcrumbs items={[{ label: "Prevención" }]} />}
      />
      <SkeletonPage rows={6} />
    </PageContainer>
  )
}
