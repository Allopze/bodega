import { redirect } from "next/navigation"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { requirePermission } from "@/lib/auth/can"

export const metadata = { title: "Traslado desde Talana" }

export default async function HrTransferPage() {
  await requirePermission("rrhh:transfer:manage").catch(() => redirect("/forbidden"))
  return <PageContainer><PageHeader title="Traslado desde Talana" /></PageContainer>
}
