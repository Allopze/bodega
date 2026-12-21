import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { analyticsSettingRanges, getAnalyticsSettings } from "@/lib/settings/analytics"
import { PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { AnalyticsSettingsForm } from "./form"

export const metadata: Metadata = { title: "Parámetros de Analítica" }

/**
 * Umbrales del tablero de Analítica. No crea permisos ni toca el seed RBAC:
 * usa el mismo `admin:ops_settings` del resto de parámetros de negocio. Las
 * tres claves existían desde antes; lo que faltaba era quién las escribiera.
 */
export default async function AnalyticsSettingsPage() {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    redirect("/forbidden")
  }

  const current = await getAnalyticsSettings()

  return (
    <PageContainer>
      <PageHeader
        title="Parámetros de negocio"
        description="Cuándo el tablero marca una anomalía de gasto, una concentración de proveedor o una entrega recurrente de EPP. Se aplica al calcular las alertas del período que se esté mirando."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "Analítica" },
        ]}
      />
      <AdminSectionNav session={session} href="/admin/parametros/analitica" />
      <AnalyticsSettingsForm current={current} ranges={analyticsSettingRanges()} />
    </PageContainer>
  )
}
