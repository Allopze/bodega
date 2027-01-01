import type { Metadata } from "next"
import { SectionView } from "@/components/client-portal/section-view"
import { PortalScreen } from "../_components/portal-screen"
import { requirePortalSection } from "../_components/portal-session"

export const metadata: Metadata = { title: "Seguridad" }

export default async function PortalSafetyPage({ searchParams }: { searchParams: Promise<{ mes?: string; anio?: string }> }) {
  const [access, query] = await Promise.all([requirePortalSection("seguridad"), searchParams])
  return (
    <PortalScreen access={access} section="seguridad" title="Seguridad" description="Cifras de Chome en tus faenas.">
      {!access.closed && <SectionView section="seguridad" scope={access.scope} blocks={access.blocks} query={query} />}
    </PortalScreen>
  )
}
