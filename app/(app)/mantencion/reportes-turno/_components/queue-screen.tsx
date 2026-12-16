"use client"

import * as React from "react"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { StageTabs, type StageTab } from "@/components/ui/stage-tabs"
import { formatDate } from "@/lib/utils"
import type { IntakePageStatus, IntakePageSummary } from "@/lib/services/prevention-inspections/paper-intake-types"
import { QUEUE_TABS, pageImageUrl, pageNotices, pageTitle, registeredNotices, reviewHref } from "../_lib/queue"
import { ReaderSettingsDialog, type ReaderSettingsView } from "./reader-settings-dialog"
import { UploadDialog } from "./upload-dialog"

/** Cuántas filas se pintan por pestaña: la cola de pendientes es corta y las otras dos crecen sin tope. */
const MAX_ROWS = 200

function PageRow({ page, showWorksite, status }: { page: IntakePageSummary; showWorksite: boolean; status: IntakePageStatus }) {
  const notices = status === "pending" ? pageNotices(page) : status === "registered" ? registeredNotices(page) : []
  return (
    <li>
      <Link
        href={reviewHref(page.id)}
        className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-[var(--color-surface-2)] focus-visible:bg-[var(--color-surface-2)] focus-visible:outline-none"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- ruta autorizada por sesión; no pasa por el optimizador */}
        <img
          src={pageImageUrl(page.id)}
          alt=""
          loading="lazy"
          className="h-14 w-10 shrink-0 rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] object-cover object-top"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[var(--color-text)]">{pageTitle(page)}</p>
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-[var(--color-text-subtle)]">
            {status === "registered" && page.run ? (
              <>
                <span className="font-mono tabular-nums text-[var(--color-text)]">{page.run.code}</span>
                {page.run.subjectLabel && <span>{page.run.subjectLabel}</span>}
                {page.run.scheduledFor && <span>{formatDate(page.run.scheduledFor)}</span>}
              </>
            ) : status === "discarded" ? (
              <span>{page.discardedReason ?? "Sin motivo registrado"}</span>
            ) : (
              <>
                {page.suggestedDate && <span>Fecha sugerida {formatDate(page.suggestedDate)}</span>}
                {page.folio && <span>N° impreso <span className="font-mono tabular-nums">{page.folio}</span></span>}
              </>
            )}
            {showWorksite && <span>{page.worksiteName}</span>}
            <span>Subido {formatDate(page.uploadedAt)}</span>
          </p>
        </div>
        {notices.length > 0 && (
          <div className="flex shrink-0 flex-wrap justify-end gap-1">
            {notices.map((notice) => <Badge key={notice.key} variant={notice.tone}>{notice.label}</Badge>)}
          </div>
        )}
      </Link>
    </li>
  )
}

const EMPTY_COPY: Record<IntakePageStatus, { title: string; description: string }> = {
  pending: {
    title: "No hay reportes por revisar",
    description: "Sube el PDF de CamScanner con los reportes en papel del día y aparecerán aquí, una página por reporte.",
  },
  registered: { title: "Todavía no se registra ningún reporte desde papel", description: "Los reportes que registres desde la cola quedan aquí con su inspección." },
  discarded: { title: "No hay páginas descartadas", description: "Las páginas que no son un reporte, duplicadas o ilegibles aparecen aquí con su motivo." },
}

/**
 * La cola de «Reportes de turno»: lo que se subió del papel, en tres pestañas. Pendientes abre la lista
 * (es el trabajo por hacer); «Subir reportes» es la acción primaria de la página.
 */
export function QueueScreen({ pages, status, counts, worksites, readerSettings = null }: {
  /** Las páginas de la pestaña activa. */
  pages: IntakePageSummary[]
  status: IntakePageStatus
  counts: Record<IntakePageStatus, number>
  worksites: { id: string; name: string }[]
  /** Sólo para `admin:config`: quién lee la letra del encabezado. */
  readerSettings?: ReaderSettingsView | null
}) {
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const tabs: StageTab[] = QUEUE_TABS.map((tab) => ({
    value: tab.value,
    label: tab.label,
    count: counts[tab.status],
    countTone: tab.status === "pending" && counts.pending > 0 ? "signal" : undefined,
  }))
  const shown = pages.slice(0, MAX_ROWS)
  const showWorksite = new Set(pages.map((page) => page.worksiteId)).size > 1
  const empty = EMPTY_COPY[status]

  return (
    <PageContainer>
      <PageHeader
        title="Reportes de turno"
        description="Los reportes de equipo en papel, subidos y listos para registrar."
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {readerSettings && <ReaderSettingsDialog settings={readerSettings} />}
            <Button type="button" variant="primary" onClick={() => setUploadOpen(true)}>Subir reportes</Button>
          </div>
        )}
      />
      <div className="space-y-3">
        <StageTabs tabs={tabs} ariaLabel="Estado de las páginas" param="estado" historyMode="replace" />
        {shown.length === 0 ? (
          <EmptyState
            title={empty.title}
            description={empty.description}
            action={status === "pending" ? <Button type="button" variant="primary" onClick={() => setUploadOpen(true)}>Subir reportes</Button> : undefined}
          />
        ) : (
          <>
            <ul aria-label="Páginas" className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
              {shown.map((page) => <PageRow key={page.id} page={page} showWorksite={showWorksite} status={status} />)}
            </ul>
            {pages.length > MAX_ROWS && (
              <p className="text-xs text-[var(--color-text-subtle)]">Se muestran las primeras {MAX_ROWS} de {pages.length} páginas.</p>
            )}
          </>
        )}
      </div>
      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} worksites={worksites} />
    </PageContainer>
  )
}
