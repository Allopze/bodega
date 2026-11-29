import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { SkeletonPage } from "@/components/ui/skeleton"

/** Ficha del registro: `workbench`, como su página (UI-TRV-3). */
export default function Loading() {
  return (
    <PageContainer width="workbench">
      <PageHeader title="Registro firmado" breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Registros firmados", href: "/mantencion/registros" }]} />
      <SkeletonPage rows={8} />
    </PageContainer>
  )
}
