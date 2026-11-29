import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { ScheduleEditor } from "@/components/mantencion/jefatura/pautas/schedule-editor"
import { can, requirePermission } from "@/lib/auth/can"
import { equipmentScope, viewerFromSession } from "@/lib/services/mantencion/access"
import { listAssignCandidates } from "@/lib/services/mantencion/schedule-assign"
import { loadScheduleEditor } from "@/lib/services/mantencion/schedules"

export const metadata: Metadata = { title: "Pauta" }
export const dynamic = "force-dynamic"

export default async function ScheduleEditorPage({ params }: { params: Promise<{ id: string }> }) {
  let session
  try {
    session = await requirePermission("mant:schedules:manage")
  } catch {
    redirect("/forbidden")
  }
  const { id } = await params
  // Alcance por faena de quien mira (UI-PAU-2): el editor y la lista de asignación sólo cuentan equipos de sus faenas.
  const scope = equipmentScope(viewerFromSession(session))
  const [model, assign] = await Promise.all([loadScheduleEditor(id, scope), listAssignCandidates(id, scope)])
  if (!model || !assign) notFound()
  return <ScheduleEditor model={model} candidates={assign.candidates} canExport={can(session, "mant:export")} />
}
