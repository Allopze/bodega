"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ArrowsLeftRight, ClockCounterClockwise, Eye, LinkBreak, Plus } from "@phosphor-icons/react"
import { getPdtpInstrumentLinksAction } from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { RowActions } from "@/components/ui/row-actions"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { pdtpProgramStatusLabel } from "@/lib/prevention/pdtp"
import { linkCenterLink } from "@/lib/prevention/pdtp-readiness-links"
import type {
  PdtpActivityLinkSummary,
  PdtpCatalogBindingSummary,
  PdtpInstrumentRef,
  PdtpInstrumentSummary,
} from "@/lib/services/pdtp/instrument-links-contract"
import { PdtpLinkStateBadge } from "./link-state-badge"
import {
  LINK_ORIGIN_LABELS,
  canLinkAllOf,
  kindOfInstrument,
  ownWorksiteOf,
  linkStateOfInstrument,
  programLabel,
  validityLabel,
  worksiteScopeLabel,
} from "./labels"
import { PdtpLinkActivitySheet, PdtpReplaceDialog, PdtpUnlinkConfirm } from "./link-dialogs"
import { PdtpReconciliationSheet } from "./reconciliation-sheet"
import { useActionData } from "./use-action-data"

type InstrumentLinksData = {
  links: PdtpActivityLinkSummary[]
  catalogBindings: PdtpCatalogBindingSummary[]
  /** El instrumento mismo, aunque todavía no tenga vínculos (estado, qué
   *  falta para habilitarlo, cuándo aporta). */
  instrument?: PdtpInstrumentSummary | null
  canManage: boolean
  manageHint: string | null
}

type Props = {
  instrument: PdtpInstrumentRef
  /** «Inducción de seguridad (CUR-012)»: cómo se llama el instrumento en su propia pantalla. */
  instrumentLabel: string
  /** «Curso», «Plantilla de inspección»: el tipo, en singular. */
  kindLabel: string
  /**
   * El editor nativo de los vínculos generales de catálogo (p. ej. el diálogo de «Acreditación
   * PDTP» de una plantilla). Esos vínculos siguen existiendo: aquí se listan de sólo lectura y
   * el editor existente queda a mano, para que nada se pierda al sumar el vínculo por actividad.
   */
  catalogEditor?: React.ReactNode
  className?: string
}

/** Programas recientes primero; dentro de uno, por número de actividad. */
function byProgramThenNumber(a: PdtpActivityLinkSummary, b: PdtpActivityLinkSummary): number {
  return b.programYear - a.programYear || b.programVersion - a.programVersion || a.activityN - b.activityN
}

/**
 * «Programa preventivo»: lo que un instrumento (un curso, una plantilla, un plan, un tipo de
 * documento) acredita en el programa de trabajo, visto desde el submódulo.
 *
 * Es el lado del submódulo de la vinculación; el lado del PDTP es `PdtpActivityLinksPanel`. Las
 * dos pantallas llaman a las mismas acciones, así que quien prepara el curso puede dejarlo
 * vinculado sin salir de él y quien planifica el programa lo ve desde su actividad.
 *
 * Los vínculos por actividad (con faena y vigencia) se administran aquí. Los vínculos generales
 * de catálogo, anteriores a este modelo, se muestran de sólo lectura junto a su editor.
 */
export function ProgramaPreventivoSection({ instrument, instrumentLabel, kindLabel, catalogEditor, className }: Props) {
  const router = useRouter()
  const headingId = React.useId()
  const state = useActionData<InstrumentLinksData>(
    () => getPdtpInstrumentLinksAction(instrument),
    [instrument.sourceType, instrument.sourceId, instrument.eventType],
  )
  const [linkOpen, setLinkOpen] = React.useState(false)
  const [unlinking, setUnlinking] = React.useState<PdtpActivityLinkSummary | null>(null)
  const [replacing, setReplacing] = React.useState<PdtpActivityLinkSummary | null>(null)
  const [reconciling, setReconciling] = React.useState<PdtpActivityLinkSummary | null>(null)

  const data = state.data
  const links = React.useMemo(() => [...(data?.links ?? [])].sort(byProgramThenNumber), [data?.links])
  const sample = data?.instrument ?? data?.links[0]?.instrument ?? data?.catalogBindings[0]?.instrument ?? null
  const canManage = data?.canManage ?? false

  function viewActivity(link: PdtpActivityLinkSummary) {
    router.push(linkCenterLink(link.programId, link.activityId).href)
  }

  return (
    <section aria-labelledby={headingId} className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={headingId} className="text-sm font-semibold text-[var(--color-text)]">Programa preventivo</h2>
          <p className="text-xs text-[var(--color-text-muted)]">
            Actividades del programa de trabajo que se acreditan con este instrumento.
          </p>
        </div>
        {canManage && (
          <Button type="button" size="sm" onClick={() => setLinkOpen(true)}>
            <Plus size={14} aria-hidden />
            Vincular actividad
          </Button>
        )}
      </div>

      {state.status === "error" && !data && (
        <div role="alert" className="rounded-[var(--radius-lg)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-3 text-sm text-[var(--color-danger-ink)]">
          <p>{state.message}</p>
          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={state.reload}>Reintentar</Button>
        </div>
      )}

      {!data && state.status !== "error" && (
        <div role="status" aria-busy="true" className="space-y-2">
          <span className="sr-only">Cargando el programa preventivo…</span>
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      )}

      {data && (
        <>
          {state.status === "error" && (
            <p role="alert" className="text-sm text-[var(--color-danger-ink)]">
              {state.message}{" "}
              <button type="button" className="underline" onClick={state.reload}>Reintentar</button>
            </p>
          )}

          {links.length === 0 && data.catalogBindings.length === 0 && (
            <EmptyState
              compact
              align="start"
              title="Todavía no acredita ninguna actividad"
              description="Vincúlalo a una actividad del programa de trabajo para que sus registros cuenten para el cumplimiento."
            />
          )}

          {links.length > 0 && (
            <ul className="space-y-2">
              {links.map((link) => (
                <li key={link.linkId} className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="font-mono text-xs text-[var(--color-text-subtle)]">N°{link.activityN}</span>
                        <span className="text-sm font-medium text-[var(--color-text)]">{link.activityTitle}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                        {programLabel(link.programYear, link.programVersion)} · {pdtpProgramStatusLabel(link.programStatus)}
                        {" · "}{worksiteScopeLabel(link.worksiteName)}
                        {" · "}{validityLabel(link.validFrom, link.validUntil)}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                        <PdtpLinkStateBadge state={linkStateOfInstrument(link.instrument.status)} />
                        <span>{LINK_ORIGIN_LABELS[link.origin]}</span>
                      </p>
                      {link.instrument.status !== "usable" && link.instrument.enablementHint && (
                        <p className="mt-1 text-xs text-[var(--color-warning-ink)]">{link.instrument.enablementHint}</p>
                      )}
                    </div>
                    <RowActions
                      label={`vínculo con la actividad N°${link.activityN}`}
                      actions={[
                        { label: "Ver actividad", icon: <Eye size={15} />, onSelect: () => viewActivity(link) },
                        {
                          // Verlo lo puede cualquiera que vea el vínculo; contarlos lo decide el servidor.
                          label: "Revisar registros anteriores",
                          icon: <ClockCounterClockwise size={15} />,
                          hidden: link.validUntil !== null,
                          onSelect: () => setReconciling(link),
                        },
                        { label: "Cambiar", icon: <ArrowsLeftRight size={15} />, hidden: !canManage, onSelect: () => setReplacing(link) },
                        { label: "Desvincular", icon: <LinkBreak size={15} />, tone: "danger", hidden: !canManage, onSelect: () => setUnlinking(link) },
                      ]}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}

          {!canManage && (
            <p className="text-xs text-[var(--color-text-muted)]">
              {data.manageHint ?? "Pídeselo a quien administra el programa."}
            </p>
          )}

          {(data.catalogBindings.length > 0 || catalogEditor) && (
            <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-medium text-[var(--color-text)]">Vínculos generales del catálogo</h3>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Rigen en todo programa que tenga la actividad.{catalogEditor ? " Se editan con el botón de la derecha." : ""}
                  </p>
                </div>
                {catalogEditor}
              </div>
              {data.catalogBindings.length > 0 && (
                <ul className="space-y-1.5">
                  {data.catalogBindings.map((binding) => (
                    <li key={binding.bindingId} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[var(--radius-md)] bg-[var(--color-surface-2)] px-3 py-2 text-sm">
                      <span className="font-mono text-xs text-[var(--color-text-subtle)]">{binding.catalogCode}</span>
                      <span className="text-[var(--color-text)]">{binding.catalogTitle}</span>
                      <MetaBadge meta={{ label: "General", variant: "neutral" }} size="sm" />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}

      {canManage && (
        <PdtpLinkActivitySheet
          open={linkOpen}
          onOpenChange={setLinkOpen}
          instrument={instrument}
          instrumentLabel={instrumentLabel}
          kindLabel={kindLabel}
          eventLabel={sample?.eventLabel ?? null}
          enablementHint={sample && sample.status !== "usable" ? sample.enablementHint : null}
          canLinkAllWorksites={canLinkAllOf(data)}
          ownWorksite={ownWorksiteOf(data)}
          onLinked={state.reload}
          onRefresh={state.reload}
        />
      )}

      {unlinking && (
        <PdtpUnlinkConfirm
          open
          onOpenChange={(open) => { if (!open) setUnlinking(null) }}
          linkId={unlinking.linkId}
          targetLabel={`«${instrumentLabel}» de la actividad N°${unlinking.activityN} ${unlinking.activityTitle}`}
          onDone={state.reload}
          onRefresh={state.reload}
        />
      )}

      {reconciling && (
        <PdtpReconciliationSheet
          open
          onOpenChange={(open) => { if (!open) setReconciling(null) }}
          linkId={reconciling.linkId}
          targetLabel={`${instrumentLabel} en N°${reconciling.activityN} ${reconciling.activityTitle}`}
          onApplied={state.reload}
        />
      )}

      {replacing && (
        <PdtpReplaceDialog
          open
          onOpenChange={(open) => { if (!open) setReplacing(null) }}
          linkId={replacing.linkId}
          current={replacing.instrument}
          targetLabel={`N°${replacing.activityN} ${replacing.activityTitle}`}
          connectorKey={replacing.instrument.connectorKey}
          kinds={[kindOfInstrument(replacing.instrument)]}
          onDone={state.reload}
          onRefresh={state.reload}
        />
      )}
    </section>
  )
}
