import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { can, requirePermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { listPortalSettings } from "@/lib/services/client-portal/settings"
import { SettingsTable } from "./settings-table"

export const metadata: Metadata = { title: "Portal de mandantes" }

/** Administración › Portal de mandantes: qué información ve cada mandante. Lo que pasa después se sigue en `/mandantes`. */
export default async function PortalSettingsPage() {
  const session = await requirePermission("mandantes:configure").catch(() => redirect("/forbidden"))
  const clients = await listPortalSettings(serviceWorksiteScope(session))
  return (
    <PageContainer>
      <PageHeader
        title="Portal de mandantes"
        description="Elige qué información de la plataforma ve cada mandante. Se actualiza sola: no hay que subir nada."
        breadcrumb={[{ label: "Inicio", href: "/dashboard" }, { label: "Administración", href: "/admin" }, { label: "Portal de mandantes" }]}
      />
      <SettingsTable clients={clients} canPreview={can(session, "mandantes:view")} />
    </PageContainer>
  )
}
