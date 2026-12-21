import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { countRateLimitRecords, listRateLimitRecords } from "@/lib/services/rate-limit"
import { PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { RateLimitList } from "./rate-limit-list"

export const metadata: Metadata = { title: "Seguridad y bloqueos" }

export default async function SecurityPage() {
  let session
  try {
    session = await requirePermission("admin:security")
  } catch {
    redirect("/forbidden")
  }

  const [rows, total] = await Promise.all([
    listRateLimitRecords(500),
    countRateLimitRecords(),
  ])

  return (
    <PageContainer>
      <PageHeader
        title="Seguridad y bloqueos"
        description="Revisa los bloqueos por intentos fallidos de acceso y de formularios públicos, y libéralos a mano."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Seguridad y bloqueos" },
        ]}
      />
      <AdminSectionNav session={session} href="/admin/seguridad" />
      <RateLimitList
        rows={rows.map((r) => ({
          key: r.key,
          count: r.count,
          successCount: r.successCount,
          lockUntil: r.lockUntil,
          updatedAt: r.updatedAt,
        }))}
        total={total}
      />
    </PageContainer>
  )
}
