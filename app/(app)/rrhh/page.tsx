import { redirect } from "next/navigation"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { requirePermission } from "@/lib/auth/can"

export const metadata = { title: "Personas" }

export default async function HrPeoplePage() {
  await requirePermission("rrhh:people:manage").catch(() => redirect("/forbidden"))
  return <PageContainer><PageHeader title="Personas" /></PageContainer>
}
