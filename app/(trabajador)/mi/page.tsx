import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"

export const metadata = { title: "Mis vacaciones y permisos" }

export default async function MyHrPage() {
  await requirePermission("rrhh:self:use").catch(() => redirect("/forbidden"))
  return <main><h1>Mis vacaciones y permisos</h1></main>
}
