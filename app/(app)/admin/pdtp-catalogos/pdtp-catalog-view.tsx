"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { CatalogTabs, type PdtpTab } from "./catalog-tabs"
import { PdtpActions } from "./pdtp-actions"

type CatalogTabsProps = React.ComponentProps<typeof CatalogTabs>
type PdtpActionsProps = React.ComponentProps<typeof PdtpActions>

const TAB_KEYS: readonly PdtpTab[] = ["activities", "responsibles", "sheets", "programs"]
const toTab = (value: string | null): PdtpTab => TAB_KEYS.find((key) => key === value) ?? "activities"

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
  // La pestaña se guarda en `?tab=` para que volver desde un programa caiga donde se estaba. El estado
  // local hace que el clic responda al tiro (mismo patrón que `compras/[id]/oc-detail-tabs.tsx`).
  const router = useRouter()
  const pathname = usePathname()
  const urlTab = useSearchParams().get("tab")
  const [tab, setTab] = React.useState<PdtpTab>(() => toTab(urlTab))
  React.useEffect(() => { setTab(toTab(urlTab)) }, [urlTab])

  function changeTab(next: PdtpTab) {
    setTab(next)
    router.replace(next === "activities" ? pathname : `${pathname}?tab=${next}`, { scroll: false })
  }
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
      <CatalogTabs tab={tab} onTabChange={changeTab} {...tabsProps} />
    </PageContainer>
  )
}
