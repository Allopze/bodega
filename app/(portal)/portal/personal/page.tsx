import type { Metadata } from "next"
import { SectionView } from "@/components/client-portal/section-view"
import { PortalScreen } from "../_components/portal-screen"
import { requirePortalSection } from "../_components/portal-session"

export const metadata: Metadata = { title: "Personal" }

export default async function PortalStaffPage({ searchParams }: { searchParams: Promise<{ mes?: string; anio?: string }> }) {
  const [access, query] = await Promise.all([requirePortalSection("personal"), searchParams])
  return (
    <PortalScreen access={access} section="personal" title="Personal" description="La gente de Chome en tus faenas, hoy.">
      {!access.closed && <SectionView section="personal" scope={access.scope} blocks={access.blocks} query={query} />}
    </PortalScreen>
  )
}
