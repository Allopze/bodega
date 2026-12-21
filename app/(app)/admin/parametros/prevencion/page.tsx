import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { getCapaEscalationDays, getCapaTargets } from "@/lib/settings/prevention"
import { PreventionCapaForm } from "./form"

export const metadata: Metadata = { title: "Parámetros de Prevención" }

/**
 * Plazos de la acción correctiva (CAPA) que nace de un hallazgo de inspección.
 *
 * Se edita acá y no en el diálogo de derivación a propósito: el plazo es una
 * política de la organización por criticidad, no un dato que decida quien deriva
 * — el diálogo sólo informa la fecha que va a quedar comprometida.
 */
export default async function PreventionSettingsPage() {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    redirect("/forbidden")
  }

  const targets = await getCapaTargets()
  const escalationDays = await getCapaEscalationDays()

  return (
    <PageContainer>
      <PageHeader
        title="Parámetros de negocio"
        description="Plazos de la acción correctiva que nace de un hallazgo y el día en que el recordatorio escala a jefatura."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "Prevención" },
        ]}
      />
      <AdminSectionNav session={session} href="/admin/parametros/prevencion" />
      <PreventionCapaForm current={{ targets, escalationDays }} />
    </PageContainer>
  )
}
