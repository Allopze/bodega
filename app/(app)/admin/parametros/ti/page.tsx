import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { getTiSettings, tiSettingRanges } from "@/lib/settings/ti"
import { PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { TiSettingsForm } from "./form"

export const metadata: Metadata = { title: "Parámetros de TI" }

/**
 * Parámetros del módulo TI: horas de compromiso por prioridad, anticipación del
 * aviso «por vencer» y días de cada alerta diaria.
 *
 * Mismo permiso que el resto de parámetros de negocio (`admin:ops_settings`):
 * el plan no crea permisos nuevos y el seed RBAC no se toca. La página sólo
 * lee: el cliente recibe los valores ya resueltos, nunca consulta la base.
 */
export default async function TiSettingsPage() {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    redirect("/forbidden")
  }

  const current = await getTiSettings()

  return (
    <PageContainer>
      <PageHeader
        title="Parámetros de negocio"
        description="Gobierna el plazo de atención de los tickets y cuándo avisa la mesa de ayuda. Los cambios rigen para casos nuevos: un vencimiento o un aviso ya guardado no se recalcula."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "TI" },
        ]}
      />
      <AdminSectionNav session={session} href="/admin/parametros/ti" />
      <TiSettingsForm current={current} ranges={tiSettingRanges()} />
    </PageContainer>
  )
}
