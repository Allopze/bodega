"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowRight, ArrowsLeftRight, ClockCounterClockwise, LinkBreak, Eye, Plus } from "@phosphor-icons/react"
import { getPdtpActivityLinkOverviewAction } from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { RowActions } from "@/components/ui/row-actions"
import { Skeleton } from "@/components/ui/skeleton"
import {
  PDTP_ACCREDITATION_MODE_LABELS,
  type PdtpActivityLinkOverview,
  type PdtpActivityLinkSummary,
  type PdtpInstrumentKind,
} from "@/lib/services/pdtp/instrument-links-contract"
import { instrumentNoun, withDefiniteArticle } from "@/lib/prevention/pdtp/accreditation-preview"
import { PdtpInstrumentCard } from "./instrument-card"
import { PdtpLinkStateBadge } from "./link-state-badge"
import { primaryActionOf, type PdtpPrimaryAction } from "./link-actions"
import {
  LINK_ORIGIN_LABELS,
  canLinkAllOf,
  lowerKind,
  validityLabel,
  worksiteScopeLabel,
} from "./labels"
import {
  PdtpLinkInstrumentSheet,
  PdtpReplaceDialog,
  PdtpUnlinkConfirm,
} from "./link-dialogs"
import { PdtpReconciliationSheet } from "./reconciliation-sheet"
import { useActionData } from "./use-action-data"

type Props = {
  activityId: string
  connectorKey: string | null
  kinds: readonly PdtpInstrumentKind[]
  programWorksites: Array<{ id: string; name: string }>
  canManage: boolean
  /**
   * A quién pedírselo cuando no puede vincular. Sin darlo, «a quien administra el
   * programa»; `null`, nada: quien mira ya administra el programa (lo que falta se
   * corrige en el editor, no se le pide a nadie).
   */
  manageHint?: string | null
  /** Puede registrar constancias y el programa las recibe: sin eso no se ofrece «Registrar constancia». */
  canRecordManual?: boolean
  onChanged?: () => void
}

/**
 * Lo que une a una actividad del PDTP con los instrumentos que la acreditan, visto desde la
 * actividad: en qué estado está (por faena, sólo si importa), qué instrumentos tiene vinculados
 * y qué se puede hacer con cada uno.
 *
 * Es el lado PDTP de la vinculación; el lado del submódulo es `ProgramaPreventivoSection`. Los
 * dos llaman a las mismas acciones de servidor, así que un vínculo hecho desde cualquiera de los
 * dos se ve igual en el otro.
 *
 * Sin permiso para vincular el panel sigue mostrando el estado, los instrumentos y «Ver», y dice
 * a quién pedírselo: nunca un botón gris sin explicación.
 */
export function PdtpActivityLinksPanel({
  activityId,
  connectorKey,
  kinds,
  programWorksites,
  canManage,
  manageHint,
  canRecordManual = false,
  onChanged,
}: Props) {
  const router = useRouter()
  const overview = useActionData<PdtpActivityLinkOverview>(
    () => getPdtpActivityLinkOverviewAction(activityId),
    [activityId],
  )
  const [linkOpen, setLinkOpen] = React.useState(false)
  const [unlinking, setUnlinking] = React.useState<PdtpActivityLinkSummary | null>(null)
  const [replacing, setReplacing] = React.useState<PdtpActivityLinkSummary | null>(null)
  const [reconciling, setReconciling] = React.useState<PdtpActivityLinkSummary | null>(null)

  const data = overview.data
  const canLink = canManage && connectorKey !== null && kinds.length > 0
  const noun = instrumentNoun(kinds)
  const activityLabel = data ? `N°${data.n} ${data.title}` : "la actividad"

  function changed() {
    overview.reload()
    onChanged?.()
  }

  // Se abre siempre con «Todas las faenas» (salvo a quien no puede vincular todas): una faena
  // suelta propuesta por la fila dejaba la actividad a medias sin que nadie lo pidiera.

  if (overview.status === "error" && !data) {
    return (
      <div role="alert" className="rounded-[var(--radius-lg)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-4 text-sm text-[var(--color-danger-ink)]">
        <p>{overview.message}</p>
        <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={overview.reload}>Reintentar</Button>
      </div>
    )
  }

  if (!data) {
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <span className="sr-only">Cargando las vinculaciones de la actividad…</span>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    )
  }

  const action = primaryActionOf(data)
  const showWorksiteDetail = data.byWorksite.length > 1
  const noLinks = data.links.length === 0 && data.catalogBindings.length === 0

  return (
    <div className="space-y-5" aria-busy={overview.status === "loading"}>
      {overview.status === "error" && (
        <div role="alert" className="rounded-[var(--radius-md)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] px-3 py-2 text-sm text-[var(--color-danger-ink)]">
          {overview.message}{" "}
          <button type="button" className="underline" onClick={overview.reload}>Reintentar</button>
        </div>
      )}

      {/* Estado: una palabra, su razón y lo que sigue. */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PdtpLinkStateBadge state={data.state} />
          {canLink && (
            <Button
              type="button"
              size="sm"
              variant={action?.kind === "link" ? "primary" : "secondary"}
              onClick={() => setLinkOpen(true)}
            >
              <Plus size={14} aria-hidden />
              Vincular {noun}
            </Button>
          )}
        </div>
        <p className="mt-2 text-sm text-[var(--color-text)]">{data.reason}</p>
        <PrimaryActionLine action={action?.kind === "manual" && !canRecordManual ? null : action} />
        {!canManage && manageHint !== null && (
          <p className="mt-2 text-xs text-[var(--color-text-muted)]">
            {manageHint ?? "Pídeselo a quien administra el programa."}
          </p>
        )}
      </div>

      {showWorksiteDetail && (
        <details className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2">
          <summary className="inline-flex min-h-6 cursor-pointer select-none items-center text-sm font-medium text-[var(--color-text)] pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
            Estado por faena ({data.byWorksite.length})
          </summary>
          <ul className="mt-2 divide-y divide-[var(--color-border)]">
            {data.byWorksite.map((entry) => (
              <li key={`${entry.activityId}:${entry.worksiteId ?? "all"}`} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2">
                <div className="min-w-0">
                  <p className="text-sm text-[var(--color-text)]">{worksiteScopeLabel(entry.worksiteName)}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">{entry.reason}</p>
                </div>
                <PdtpLinkStateBadge state={entry.state} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Instrumentos vinculados. */}
      <section aria-labelledby={`${activityId}-links-title`}>
        <h3 id={`${activityId}-links-title`} className="mb-2 text-sm font-semibold text-[var(--color-text)]">
          Lo que la demuestra
        </h3>
        {connectorKey === null || kinds.length === 0 ? (
          <EmptyState
            compact
            align="start"
            title="Esta actividad no necesita elegir nada"
            description={data.accreditationMode
              ? `Se acredita ${PDTP_ACCREDITATION_MODE_LABELS[data.accreditationMode].toLocaleLowerCase("es-CL")}.`
              : "Su destino no tiene cursos, plantillas ni planes que elegir."}
          />
        ) : noLinks ? (
          <EmptyState
            compact
            align="start"
            title={`Falta elegir ${withDefiniteArticle(noun)}`}
            description={`Mientras tanto, lo que se registre en ${data.connectorLabel ?? "su módulo"} no cuenta para esta actividad.`}
          />
        ) : null}

        {data.links.length > 0 && (
          <ul className="space-y-2">
            {data.links.map((link) => (
              <li key={link.linkId} className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
                <PdtpInstrumentCard instrument={link.instrument} showLinkCount={false} showEvent>
                  <RowActions
                    label={`vínculo ${link.instrument.name}`}
                    actions={[
                      {
                        label: `Ver ${lowerKind(link.instrument.kindLabel)}`,
                        icon: <Eye size={15} />,
                        hidden: !link.instrument.href,
                        onSelect: () => { if (link.instrument.href) router.push(link.instrument.href) },
                      },
                      {
                        // Verlo lo puede cualquiera que vea el vínculo; contarlos lo decide el servidor.
                        label: "Revisar registros anteriores",
                        icon: <ClockCounterClockwise size={15} />,
                        hidden: link.validUntil !== null,
                        onSelect: () => setReconciling(link),
                      },
                      { label: "Cambiar", icon: <ArrowsLeftRight size={15} />, hidden: !canLink, onSelect: () => setReplacing(link) },
                      { label: "Desvincular", icon: <LinkBreak size={15} />, tone: "danger", hidden: !canManage, onSelect: () => setUnlinking(link) },
                    ]}
                  />
                </PdtpInstrumentCard>
                <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                  {worksiteScopeLabel(link.worksiteName)} · {validityLabel(link.validFrom, link.validUntil)} · {LINK_ORIGIN_LABELS[link.origin]}
                  {link.createdByName ? ` · ${link.createdByName}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Vínculos generales de catálogo: aplican a todo programa con esta actividad. Sólo lectura. */}
      {data.catalogBindings.length > 0 && (
        <section aria-labelledby={`${activityId}-catalog-title`}>
          <h3 id={`${activityId}-catalog-title`} className="text-sm font-semibold text-[var(--color-text)]">
            Vínculos generales del catálogo
          </h3>
          <p className="mb-2 text-xs text-[var(--color-text-muted)]">
            Rigen en todo programa que tenga esta actividad y se editan en el submódulo del instrumento.
          </p>
          <ul className="space-y-2">
            {data.catalogBindings.map((binding) => (
              <li key={binding.bindingId} className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                <PdtpInstrumentCard instrument={binding.instrument} showLinkCount={false} showEvent>
                  {binding.instrument.href && (
                    <Button asChild size="sm" variant="ghost">
                      <Link href={binding.instrument.href} aria-label={`Ver ${binding.instrument.name}`}>
                        Ver <ArrowRight size={14} aria-hidden />
                      </Link>
                    </Button>
                  )}
                </PdtpInstrumentCard>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canLink && (
        <PdtpLinkInstrumentSheet
          open={linkOpen}
          onOpenChange={setLinkOpen}
          activityId={activityId}
          activityLabel={activityLabel}
          connectorKey={connectorKey!}
          kinds={kinds}
          programWorksites={programWorksites}
          expectedFingerprint={data.fingerprint}
          canLinkAllWorksites={canLinkAllOf(data)}
          onLinked={changed}
          onRefresh={overview.reload}
        />
      )}

      {unlinking && (
        <PdtpUnlinkConfirm
          open
          onOpenChange={(open) => { if (!open) setUnlinking(null) }}
          linkId={unlinking.linkId}
          targetLabel={`«${unlinking.instrument.name}» de la actividad ${activityLabel}`}
          expectedFingerprint={data.fingerprint}
          onDone={changed}
          onRefresh={overview.reload}
        />
      )}

      {reconciling && (
        <PdtpReconciliationSheet
          open
          onOpenChange={(open) => { if (!open) setReconciling(null) }}
          linkId={reconciling.linkId}
          targetLabel={`${reconciling.instrument.name} en ${activityLabel}`}
          onApplied={changed}
        />
      )}

      {replacing && connectorKey && (
        <PdtpReplaceDialog
          open
          onOpenChange={(open) => { if (!open) setReplacing(null) }}
          linkId={replacing.linkId}
          current={replacing.instrument}
          targetLabel={activityLabel}
          connectorKey={connectorKey}
          kinds={kinds}
          expectedFingerprint={data.fingerprint}
          onDone={changed}
          onRefresh={overview.reload}
        />
      )}
    </div>
  )
}

/**
 * Lo que sigue, bajo el estado, cuando no es «vincular» (ese botón ya está arriba): ir a
 * habilitar el instrumento, registrar la constancia o a quién pedírselo. Es la misma acción
 * que la fila del Centro ofrece como botón.
 */
function PrimaryActionLine({ action }: { action: PdtpPrimaryAction | null }) {
  if (!action || action.kind === "link" || action.kind === "fix") return null
  if (action.kind === "request") {
    return <p className="mt-2 text-sm text-[var(--color-text-muted)]">{action.text}</p>
  }
  const href = action.href
  if (!href) return null
  return (
    <div className="mt-3">
      <Button asChild variant="secondary">
        <Link href={href}>{action.label}<ArrowRight size={14} aria-hidden /></Link>
      </Button>
    </div>
  )
}
