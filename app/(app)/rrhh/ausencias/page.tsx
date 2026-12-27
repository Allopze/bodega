import { redirect } from "next/navigation"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { requireAnyPermission } from "@/lib/auth/can"

export const metadata = { title: "Ausencias" }

export default async function HrAbsencesPage() {
  await requireAnyPermission(["rrhh:absences:manage", "rrhh:absences:approve"]).catch(() => redirect("/forbidden"))
  return <PageContainer><PageHeader title="Ausencias" /></PageContainer>
}
