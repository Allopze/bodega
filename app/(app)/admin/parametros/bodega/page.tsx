import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { DEFAULT_WAREHOUSE_BACKDATING_DAYS, getWarehouseBackdatingDays } from "@/lib/settings/warehouse"
import { WarehouseSettingsForm } from "./form"

export const metadata: Metadata = { title: "Parámetros de Bodega" }

/**
 * Parámetros de negocio de Bodega. La página padre (`/admin/parametros`) la
 * arma la navegación de plataforma: acá sólo vive este dominio.
 */
export default async function BodegaSettingsPage() {
  try {
    await requirePermission("admin:ops_settings", "/admin/parametros/bodega")
  } catch {
    redirect("/forbidden")
  }

  const currentDays = await getWarehouseBackdatingDays()

  return (
    <PageContainer width="form">
      <PageHeader
        title="Bodega"
        description="Plazos operativos de Bodega que antes eran constantes del código: cuánto puede retrocederse al fechar una entrega a un trabajador."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Bodega" },
        ]}
      />
      <WarehouseSettingsForm currentDays={currentDays} defaultDays={DEFAULT_WAREHOUSE_BACKDATING_DAYS} />
    </PageContainer>
  )
}
