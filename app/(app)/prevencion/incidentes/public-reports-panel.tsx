/**
 * INC-001: el buzón del canal público, visible donde se tría.
 *
 * Un canal de reporte que nadie mira no es un canal. Muestra lo que llegó sin
 * triar y, a quien tiene el permiso de triage, las dos salidas: abrir el
 * incidente formal o descartar con motivo (antes no había ninguna y el buzón
 * sólo crecía). Los reportes anónimos no traen —ni pueden traer— nada que
 * identifique a quien los envió.
 */
import { MetaBadge } from "@/components/states/state-badge"
import type { WorksiteScope } from "@/lib/auth/scope"
import {
  INCIDENT_REPORT_CATEGORY_LABELS,
  listPublicIncidentReports,
} from "@/lib/services/prevention-incident-reports"
import { listIncidentRoster } from "@/lib/services/prevention-incident-people"
import { PublicReportActions } from "./public-report-actions"
import { cardSurface } from "@/components/ui/card"
import { cn } from "@/lib/utils"

export async function PublicIncidentReportsPanel({ scope, canTriage, canConvert }: { scope: WorksiteScope; canTriage: boolean; canConvert: boolean }) {
  const reports = await listPublicIncidentReports({ scope, status: "pending", limit: 20 })
  if (reports.length === 0) return null
  // FR-26: al abrir el incidente se pueden indicar las personas, del padrón de la faena del reporte.
  const roster = canConvert && canTriage ? await listIncidentRoster([...new Set(reports.map((report) => report.worksiteId))]) : []

  return (
    <section className={cn(cardSurface(), "p-4")}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Reportes del canal del trabajador</h2>
        <MetaBadge meta={{ label: String(reports.length), variant: "warning" }} dot />
        <span className="text-sm text-[var(--color-text-muted)]">sin triar</span>
      </div>
      <ul className="mt-3 space-y-2">
        {reports.map((report) => (
          <li key={report.id} className="text-sm">
            <span className="font-medium">{report.code}</span>
            {" · "}
            {INCIDENT_REPORT_CATEGORY_LABELS[report.category] ?? report.category}
            {" · "}
            {report.occurredAt}
            {" · "}
            {report.isAnonymous ? "anónimo" : report.reporterName}
            {/* Quien reportó sin identificarse sólo conserva este código como acuse:
                el anterior a la serie RPT-AAAA-NNNN sigue siendo el que tiene en mano. */}
            {report.legacyCode && <p className="text-xs text-[var(--color-text-subtle)]">Código anterior: {report.legacyCode}</p>}
            <p className="text-xs text-[var(--color-text-muted)]">{report.location} — {report.narrative}</p>
            {canTriage && <PublicReportActions reportId={report.id} reportCode={report.code} occurredAt={report.occurredAt} canConvert={canConvert} roster={roster.filter((worker) => worker.worksiteId === report.worksiteId)} />}
          </li>
        ))}
      </ul>
    </section>
  )
}
