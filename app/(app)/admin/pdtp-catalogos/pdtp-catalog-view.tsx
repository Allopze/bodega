"use client"

import * as React from "react"
import { PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { CatalogTabs, type PdtpTab } from "./catalog-tabs"
import { PdtpActions } from "./pdtp-actions"

type CatalogTabsProps = React.ComponentProps<typeof CatalogTabs>
type PdtpActionsProps = React.ComponentProps<typeof PdtpActions>

/**
 * La vista de Catálogos PDTP. Vive en el cliente porque el botón de alta del
 * encabezado depende de la pestaña abierta («Nueva actividad», «Nuevo
 * responsable», «Nueva hoja»): el encabezado y las pestañas comparten ese
 * estado (app/AGENTS.md, regla 5: el disparador sube al componente de página
 * que renderiza `PageHeader`).
 */
export function PdtpCatalogView({
  actionProps,
  tabsProps,
}: {
  actionProps: Omit<PdtpActionsProps, "tab">
  tabsProps: Omit<CatalogTabsProps, "tab" | "onTabChange">
}) {
  const [tab, setTab] = React.useState<PdtpTab>("activities")
  return (
    <PageContainer>
      <PageHeader
        title="Catálogos PDTP"
        description="Administra actividades preventivas reutilizables, responsables y estructura de los programas anuales."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Catálogos PDTP" },
        ]}
        actions={<PdtpActions tab={tab} {...actionProps} />}
      />
      <CatalogTabs tab={tab} onTabChange={setTab} {...tabsProps} />
    </PageContainer>
  )
}
