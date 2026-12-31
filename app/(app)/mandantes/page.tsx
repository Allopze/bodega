import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { can, requirePermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { listClientOverviews } from "@/lib/services/client-portal/overview"
import { OverviewTable } from "./_components/overview-table"

export const metadata: Metadata = { title: "Mandantes" }

export default async function MandantesPage() {
  const session = await requirePermission("mandantes:view").catch(() => redirect("/forbidden"))
  const clients = await listClientOverviews(serviceWorksiteScope(session))

  return (
    <PageContainer>
      <PageHeader
        title="Mandantes"
        description="Qué ve cada mandante en su portal y qué le han publicado."
        breadcrumb={[{ label: "Inicio", href: "/dashboard" }, { label: "Mandantes" }]}
      />
      <OverviewTable
        clients={clients}
        emptyAction={can(session, "admin:worksites") ? <Button asChild><Link href="/admin/faenas">Ir a Faenas</Link></Button> : undefined}
      />
    </PageContainer>
  )
}
