import type { Metadata } from "next"
import { cardSurface } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { formatBytes } from "@/lib/format-bytes"
import { listPublishedReports } from "@/lib/services/client-portal/reports"
import { cn, formatDate } from "@/lib/utils"
import { PortalScreen } from "../_components/portal-screen"
import { requireClientPortal } from "../_components/portal-session"

export const metadata: Metadata = { title: "Informes" }

export default async function PortalReportsPage() {
  const access = await requireClientPortal()
  if (!access.closed) access.visited({ page: "informes" })
  const reports = access.closed ? [] : await listPublishedReports(access.scope.clientIds[0])

  return (
    <PortalScreen access={access} section="/portal/informes" title="Informes" description="Los que Chome te ha publicado, del más nuevo al más antiguo.">
      {reports.length === 0 ? (
        <EmptyState title="Todavía no hay informes" description="Cuando Chome publique uno, lo encontrarás aquí." />
      ) : (
        <ul className={cn(cardSurface(), "divide-y divide-(--color-border)")}>
          {reports.map((report) => (
            <li key={report.id}>
              <a
                href={`/api/portal/informes/${report.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col gap-1 px-5 py-4 hover:bg-(--color-surface-2) sm:flex-row sm:items-center sm:justify-between sm:gap-6"
              >
                <span className="min-w-0">
                  <span className="block font-medium text-(--color-text)">{report.title}</span>
                  <span className="block text-sm break-words text-(--color-text-muted)">{report.fileName} ({formatBytes(report.fileSize)})</span>
                </span>
                <span className="shrink-0 text-sm text-(--color-text-muted) sm:text-right">
                  <span className="block tabular-nums">{formatDate(report.publishedAt)}</span>
                  <span className="block">{report.scopeLabel}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </PortalScreen>
  )
}
