import type { Metadata } from "next"
import { SectionView } from "@/components/client-portal/section-view"
import { PortalScreen } from "../_components/portal-screen"
import { requirePortalSection } from "../_components/portal-session"

export const metadata: Metadata = { title: "Disponibilidad y uso" }

export default async function PortalOperationPage({ searchParams }: { searchParams: Promise<{ mes?: string; anio?: string }> }) {
  const [access, query] = await Promise.all([requirePortalSection("operacion"), searchParams])
  return (
    <PortalScreen access={access} section="operacion" title="Disponibilidad y uso" description="De los equipos asignados a tus contratos.">
      {!access.closed && <SectionView section="operacion" scope={access.scope} blocks={access.blocks} query={query} />}
    </PortalScreen>
  )
}
