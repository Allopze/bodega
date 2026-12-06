import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Callout } from "@/components/ui/callout"
import { ExportButton } from "@/components/ui/export-button"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { NewScheduleDialog } from "@/components/mantencion/jefatura/pautas/new-schedule-dialog"
import { SchedulesTable } from "@/components/mantencion/jefatura/pautas/schedules-table"
import { can, requirePermission } from "@/lib/auth/can"
import { plural } from "@/lib/mantencion/format"
import { equipmentScope, viewerFromSession } from "@/lib/services/mantencion/access"
import { countActiveEquipmentWithoutSchedule, listSchedules } from "@/lib/services/mantencion/schedules"
import { exportSchedulesAction } from "./actions"

export const metadata: Metadata = { title: "Pautas" }
export const dynamic = "force-dynamic"

export default async function SchedulesPage() {
  let session
  try {
    session = await requirePermission("mant:schedules:manage")
  } catch {
    redirect("/forbidden")
  }
  // El aviso cuenta con la misma definición y alcance que la lista a la que enlaza (UI-PAU-8).
  const scope = equipmentScope(viewerFromSession(session))
  const [rows, withoutSchedule] = await Promise.all([listSchedules(), countActiveEquipmentWithoutSchedule(scope)])
  return (
    <PageContainer>
      <PageHeader
        title="Pautas"
        description="Qué revisa el mecánico en cada intervalo."
        breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Pautas" }]}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {can(session, "mant:export") && <ExportButton action={exportSchedulesAction} />}
            <NewScheduleDialog schedules={rows.map((row) => ({ id: row.id, name: row.name, unit: row.unit }))} />
          </div>
        )}
      />
      <div className="flex flex-col gap-4">
        {withoutSchedule > 0 && (
          <Callout tone="warning" title={`${plural(withoutSchedule, "equipo activo está", "equipos activos están")} sin pauta`}>
            El mecánico no podrá registrarles una mantención preventiva.{" "}
            <Link href="/mantencion/equipos?pauta=sin" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2 sm:min-h-0">Ver equipos sin pauta</Link>
          </Callout>
        )}
        <SchedulesTable rows={rows} />
      </div>
    </PageContainer>
  )
}
