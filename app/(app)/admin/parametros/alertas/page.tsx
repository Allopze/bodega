import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { can, requirePermission } from "@/lib/auth/can"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { ALERTS_SETTINGS_SPECS, getAlertsSettings } from "@/lib/settings/alerts"
import { AlertsSettingsForm } from "./form"

export const metadata: Metadata = { title: "Parámetros de alertas" }

/**
 * Los días de aviso de las alertas con fecha límite. Cubre seguro de equipos, revisión de la matriz de
 * riesgos y solicitudes de derechos del titular.
 *
 * La flota NO se duplica aquí: su ventana es `fleet.document.warning_days`, la misma que usan la lista de
 * Flota, el Panel operacional y el barrido de documentos y licencias, y se edita en
 * `/admin/flota-catalogos`. Dos pantallas para el mismo número terminan mostrando dos números.
 */
export default async function AlertsSettingsPage() {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    redirect("/forbidden")
  }

  const [current, fleet] = await Promise.all([getAlertsSettings(), getFleetAdminSettings()])

  return (
    <PageContainer>
      <PageHeader
        title="Parámetros de negocio"
        description="Cuántos días antes de cada vencimiento se avisa. Cada alerta tiene su propia ventana: no todas las fechas se gestionan con el mismo margen."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "Días de aviso" },
        ]}
      />
      <AdminSectionNav session={session} href="/admin/parametros/alertas" />
      <AlertsSettingsForm current={current} specs={ALERTS_SETTINGS_SPECS} fleetWarningDays={fleet.warningDays} canEditFleet={can(session, "admin:fleet_catalog")} />
    </PageContainer>
  )
}
