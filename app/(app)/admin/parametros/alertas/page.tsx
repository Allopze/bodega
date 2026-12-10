import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { requirePermission } from "@/lib/auth/can"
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
  try {
    await requirePermission("admin:ops_settings")
  } catch {
    redirect("/forbidden")
  }

  const [current, fleet] = await Promise.all([getAlertsSettings(), getFleetAdminSettings()])

  return (
    <PageContainer width="form">
      <PageHeader
        title="Parámetros de alertas"
        description="Cuántos días antes de cada vencimiento se avisa. Cada alerta tiene su propia ventana: no todas las fechas se gestionan con el mismo margen."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "Alertas" },
        ]}
      />
      <AlertsSettingsForm current={current} specs={ALERTS_SETTINGS_SPECS} fleetWarningDays={fleet.warningDays} />
      <p className="mt-4 text-xs text-[var(--color-text-subtle)]">
        Los documentos y las licencias de conducir de la flota usan otra ventana ({fleet.warningDays} días), que se
        edita en{" "}
        <Link href="/admin/flota-catalogos" className="font-semibold text-[var(--color-primary-ink)] hover:underline">
          Catálogos de flota
        </Link>
        . No se repite aquí para que no existan dos números para el mismo aviso.
      </p>
    </PageContainer>
  )
}
