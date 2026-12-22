"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Plus } from "@phosphor-icons/react"
import { searchPdtpInstrumentsAction } from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import { PdtpInstrumentCard } from "@/components/prevention/pdtp-links/instrument-card"
import { PdtpLinkActivitySheet } from "@/components/prevention/pdtp-links/link-dialogs"
import { PdtpLinkStateBadge } from "@/components/prevention/pdtp-links/link-state-badge"
import { instrumentHeading, instrumentWorksitesText, linkStateOfInstrument, lowerKind } from "@/components/prevention/pdtp-links/labels"
import { settle } from "@/components/prevention/pdtp-links/use-action-data"
import { Button } from "@/components/ui/button"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { TableCell, TableRow } from "@/components/ui/table"
import { countOf } from "@/lib/utils"
import { linkCenterLink } from "@/lib/prevention/pdtp-readiness-links"
import {
  pdtpInstrumentKey,
  type PdtpActivityLinkOverview,
  type PdtpInstrumentSummary,
  type PdtpLinkState,
} from "@/lib/services/pdtp/instrument-links-contract"
import type { CenterConnector } from "./link-center-types"

type ActivityRef = {
  activityId: string
  n: number
  title: string
  /** Faenas del vínculo; vacío = todas. */
  worksites: string[]
  general: boolean
  state: PdtpLinkState
}

type InstrumentGroup = {
  id: string
  instrument: PdtpInstrumentSummary
  activities: ActivityRef[]
  /** Actividades de este instrumento con la configuración inválida. */
  invalid: number
  search: string
}

/** Los instrumentos vinculados en el programa, cada uno con las actividades que acredita. */
function groupByInstrument(overviews: PdtpActivityLinkOverview[]): InstrumentGroup[] {
  const groups = new Map<string, { instrument: PdtpInstrumentSummary; byActivity: Map<string, ActivityRef> }>()

  function add(instrument: PdtpInstrumentSummary, overview: PdtpActivityLinkOverview, worksite: string | null, general: boolean) {
    const key = pdtpInstrumentKey(instrument.ref)
    const group = groups.get(key) ?? { instrument, byActivity: new Map<string, ActivityRef>() }
    const entry = group.byActivity.get(overview.activityId) ?? {
      activityId: overview.activityId,
      n: overview.n,
      title: overview.title,
      worksites: [],
      general,
      state: overview.state,
    }
    if (worksite) entry.worksites.push(worksite)
    group.byActivity.set(overview.activityId, entry)
    groups.set(key, group)
  }

  for (const overview of overviews) {
    for (const link of overview.links) add(link.instrument, overview, link.worksiteName, false)
    for (const binding of overview.catalogBindings) add(binding.instrument, overview, null, true)
  }

  return [...groups.entries()]
    .map(([key, group]): InstrumentGroup => {
      const activities = [...group.byActivity.values()].sort((a, b) => a.n - b.n)
      return {
        id: key,
        instrument: group.instrument,
        activities,
        invalid: activities.filter((activity) => activity.state === "invalid").length,
        search: [
          instrumentHeading(group.instrument),
          group.instrument.kindLabel,
          ...activities.map((activity) => `N°${activity.n} ${activity.title}`),
        ].join(" "),
      }
    })
    .sort((a, b) => a.instrument.kindLabel.localeCompare(b.instrument.kindLabel, "es-CL")
      || instrumentHeading(a.instrument).localeCompare(instrumentHeading(b.instrument), "es-CL"))
}

export function InstrumentsTab({
  programId,
  programYear,
  overviews,
  connectors,
  programWorksites,
  canManage,
  canLinkAllWorksites,
}: {
  programId: string
  programYear: number
  overviews: PdtpActivityLinkOverview[]
  connectors: CenterConnector[]
  programWorksites: Array<{ id: string; name: string }>
  canManage: boolean
  /** Alcance global: sólo así se ofrece vincular «todas las faenas». */
  canLinkAllWorksites: boolean
}) {
  const router = useRouter()
  const groups = React.useMemo(() => groupByInstrument(overviews), [overviews])
  const linkedKeys = React.useMemo(() => new Set(groups.map((group) => group.id)), [groups])
  const [linkTarget, setLinkTarget] = React.useState<PdtpInstrumentSummary | null>(null)
  const refresh = React.useCallback(() => router.refresh(), [router])

  const columns: ColumnDef<InstrumentGroup>[] = [
    { key: "instrument", label: "Instrumento", sortable: true, accessor: (group) => instrumentHeading(group.instrument) },
    { key: "activities", label: "Actividades que acredita" },
    { key: "state", label: "Estado" },
    { key: "actions", label: "", toggleable: false, width: "w-px" },
  ]

  // Se puede vincular en los submódulos donde quien mira tiene el permiso del destino.
  const linkableConnectors = React.useMemo(
    () => new Set(connectors.filter((connector) => connector.canLink).map((connector) => connector.key)),
    [connectors],
  )
  const canLinkInstrument = (instrument: PdtpInstrumentSummary) => canManage && linkableConnectors.has(instrument.connectorKey)

  function rowActions(group: InstrumentGroup) {
    const { instrument } = group
    return [
      { label: `Ver ${lowerKind(instrument.kindLabel)}`, hidden: !instrument.href, onSelect: () => { if (instrument.href) router.push(instrument.href) } },
      { label: "Vincular actividad", hidden: !canLinkInstrument(instrument) || instrument.status !== "usable", onSelect: () => setLinkTarget(instrument) },
    ]
  }

  function primary(group: InstrumentGroup) {
    const { instrument } = group
    if (instrument.status !== "usable" && instrument.href) {
      return (
        <Button asChild size="sm" variant="secondary">
          <Link href={instrument.href} aria-label={`Habilitar ${instrument.name}`}>Habilitar</Link>
        </Button>
      )
    }
    if (!canLinkInstrument(instrument)) return null
    return (
      <Button type="button" size="sm" variant="secondary" onClick={() => setLinkTarget(instrument)} aria-label={`Vincular actividad a ${instrument.name}`}>
        Vincular actividad
      </Button>
    )
  }

  function renderRow(group: InstrumentGroup) {
    const { instrument } = group
    return (
      <TableRow key={group.id}>
        <TableCell className="max-w-[22rem] align-top">
          <p className="flex flex-wrap items-baseline gap-x-2">
            {instrument.code && <span className="font-mono text-xs text-[var(--color-text-subtle)]">{instrument.code}</span>}
            <span className="font-medium text-[var(--color-text)]">{instrument.name}</span>
            {instrument.versionLabel && <span className="text-xs text-[var(--color-text-subtle)]">{instrument.versionLabel}</span>}
          </p>
          <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">
            {[instrument.kindLabel, instrumentWorksitesText(instrument.worksiteNames)].filter(Boolean).join(" · ")}
          </p>
        </TableCell>
        <TableCell className="max-w-[26rem] align-top">
          <ActivityList programId={programId} activities={group.activities} />
        </TableCell>
        <TableCell className="max-w-[18rem] align-top">
          <InstrumentState group={group} />
        </TableCell>
        <TableCell className="align-top">
          <div className="flex items-center justify-end gap-1">
            {primary(group)}
            <RowActions label={`instrumento ${instrument.name}`} actions={rowActions(group)} />
          </div>
        </TableCell>
      </TableRow>
    )
  }

  function renderMobileCard(group: InstrumentGroup) {
    const { instrument } = group
    return (
      <ResponsiveDataListCard
        key={group.id}
        headingLevel={2}
        title={instrumentHeading(instrument)}
        description={instrument.kindLabel}
        status={<PdtpLinkStateBadge state={linkStateOfInstrument(instrument.status)} />}
        actions={
          <>
            {primary(group)}
            <RowActions label={`instrumento ${instrument.name}`} actions={rowActions(group)} />
          </>
        }
      >
        <ResponsiveDataListField label="Actividades" className="col-span-2">
          <ActivityList programId={programId} activities={group.activities} />
        </ResponsiveDataListField>
      </ResponsiveDataListCard>
    )
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="linked-instruments-title">
        <h2 id="linked-instruments-title" className="mb-1 text-sm font-semibold text-[var(--color-text)]">
          Vinculados en este programa
        </h2>
        <p className="mb-3 text-xs text-[var(--color-text-muted)]">
          Cada instrumento con las actividades del programa que acredita. Ábrelas para cambiar o desvincular.
        </p>
        <DataTable
          caption="Instrumentos vinculados en el programa y las actividades que acreditan"
          columns={columns}
          rows={groups}
          searchKeys={["search"]}
          getRowKey={(group) => group.id}
          pageSize={25}
          renderRow={renderRow}
          renderMobileCard={renderMobileCard}
          explainEmptySearch
          emptyTitle="Todavía no hay instrumentos vinculados"
          // «Abajo» sólo existe si hay un submódulo con instrumentos y quien mira puede vincularlos.
          emptyDescription={`Vincula un curso, una plantilla, un plan o un tipo de documento a una actividad, desde la pestaña «Por actividad»${canManage && connectors.some((connector) => connector.canLink && connector.kinds.length > 0) ? " o desde los instrumentos disponibles de abajo" : ""}.`}
        />
      </section>

      <AvailableInstruments
        connectors={connectors.filter((connector) => connector.kinds.length > 0)}
        linkedKeys={linkedKeys}
        canManage={canManage}
        onLink={setLinkTarget}
      />

      {linkTarget && (
        <PdtpLinkActivitySheet
          open
          onOpenChange={(open) => { if (!open) setLinkTarget(null) }}
          instrument={linkTarget.ref}
          instrumentLabel={instrumentHeading(linkTarget)}
          kindLabel={linkTarget.kindLabel}
          eventLabel={linkTarget.eventLabel}
          enablementHint={linkTarget.status !== "usable" ? linkTarget.enablementHint : null}
          defaultYear={programYear}
          canLinkAllWorksites={canLinkAllWorksites}
          programWorksites={programWorksites}
          onLinked={refresh}
          onRefresh={refresh}
        />
      )}
    </div>
  )
}

/** Hasta tres actividades; el resto bajo un plegable. Cada una lleva a su panel en «Por actividad». */
function ActivityList({ programId, activities }: { programId: string; activities: ActivityRef[] }) {
  const visible = activities.slice(0, 3)
  const hidden = activities.slice(3)
  const item = (activity: ActivityRef) => (
    <li key={activity.activityId} className="text-sm">
      <Link
        href={linkCenterLink(programId, activity.activityId).href}
        replace
        scroll={false}
        className="text-[var(--color-primary-ink)] hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center pointer-coarse:gap-1"
      >
        <span className="font-mono text-xs tabular-nums">N°{activity.n}</span> {activity.title}
      </Link>
      {" "}
      <span className="ml-1.5 text-xs text-[var(--color-text-subtle)]">
        {activity.general ? "general" : activity.worksites.length > 0 ? [...new Set(activity.worksites)].join(", ") : "todas las faenas"}
      </span>
    </li>
  )
  return (
    <>
      <ul className="space-y-0.5">{visible.map(item)}</ul>
      {hidden.length > 0 && (
        <details className="mt-1">
          <summary className="inline-flex min-h-6 cursor-pointer select-none items-center text-xs text-[var(--color-primary-ink)] pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
            y {hidden.length} más
          </summary>
          <ul className="mt-1 space-y-0.5">{hidden.map(item)}</ul>
        </details>
      )}
    </>
  )
}

/** El instrumento puede acreditar, o falta habilitarlo; y si alguna de sus actividades quedó mal configurada, se dice. */
function InstrumentState({ group }: { group: InstrumentGroup }) {
  const { instrument } = group
  return (
    <div>
      <PdtpLinkStateBadge state={linkStateOfInstrument(instrument.status)} />
      {instrument.status !== "usable" && (
        <p className="mt-1 text-xs text-[var(--color-warning-ink)]">{instrument.enablementHint ?? instrument.statusLabel}</p>
      )}
      {group.invalid > 0 && (
        <p className="mt-1 text-xs text-[var(--color-danger-ink)]">
          {countOf(group.invalid, "actividad con la configuración inválida", "actividades con la configuración inválida")}
        </p>
      )}
    </div>
  )
}

const PAGE_SIZE = 20
const SEARCH_DEBOUNCE_MS = 250

type AvailableState = {
  items: PdtpInstrumentSummary[]
  page: number
  hasMore: boolean
  status: "loading" | "ready" | "loading-more" | "error"
  message: string
}

/**
 * Los instrumentos de cada submódulo que el programa aún no usa. Es la otra puerta de entrada de
 * la vinculación: quien ya preparó el curso o la plantilla lo encuentra aquí y lo lleva a una
 * actividad sin pasar por ella. Busca en el servidor (hay cientos) y no repite los ya vinculados.
 */
function AvailableInstruments({
  connectors,
  linkedKeys,
  canManage,
  onLink,
}: {
  connectors: CenterConnector[]
  linkedKeys: ReadonlySet<string>
  canManage: boolean
  onLink: (instrument: PdtpInstrumentSummary) => void
}) {
  // El botón «Vincular» sólo se ofrece donde quien mira puede hacerlo en ese submódulo.
  const canLinkIn = (key: string | undefined) => canManage && Boolean(connectors.find((candidate) => candidate.key === key)?.canLink)
  const [connectorKey, setConnectorKey] = React.useState(connectors[0]?.key ?? "")
  const [query, setQuery] = React.useState("")
  const [state, setState] = React.useState<AvailableState>({ items: [], page: 1, hasMore: false, status: "loading", message: "" })
  const requestId = React.useRef(0)
  const connector = connectors.find((candidate) => candidate.key === connectorKey) ?? connectors[0]
  const activeKey = connector?.key

  const request = React.useCallback(async (page: number, mode: "replace" | "append") => {
    if (!activeKey) return
    const id = ++requestId.current
    setState((previous) => ({
      ...previous,
      status: mode === "append" ? "loading-more" : "loading",
      message: "",
      items: mode === "replace" ? [] : previous.items,
    }))
    const result = await settle(() => searchPdtpInstrumentsAction({
      connectorKey: activeKey,
      query: query.trim() || undefined,
      page,
      pageSize: PAGE_SIZE,
    }))
    if (id !== requestId.current) return
    if (!result.ok) {
      setState((previous) => ({ ...previous, status: "error", message: result.message }))
      return
    }
    setState((previous) => ({
      items: mode === "append" ? [...previous.items, ...result.data.items] : result.data.items,
      page: result.data.page,
      hasMore: result.data.hasMore,
      status: "ready",
      message: "",
    }))
  }, [activeKey, query])

  React.useEffect(() => {
    const timer = window.setTimeout(() => { void request(1, "replace") }, query.trim() ? SEARCH_DEBOUNCE_MS : 0)
    return () => window.clearTimeout(timer)
  }, [request, query])
  React.useEffect(() => () => { requestId.current += 1 }, [])

  if (connectors.length === 0 || !connector) return null

  const available = state.items.filter((instrument) => !linkedKeys.has(pdtpInstrumentKey(instrument.ref)))
  const loading = state.status === "loading"

  return (
    <section aria-labelledby="available-instruments-title" className="space-y-3">
      <div>
        <h2 id="available-instruments-title" className="text-sm font-semibold text-[var(--color-text)]">Disponibles sin actividad</h2>
        <p className="text-xs text-[var(--color-text-muted)]">
          Instrumentos de {connector.label} que este programa todavía no usa.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {connectors.length > 1 && (
          <SegmentedControl
            ariaLabel="Submódulo de los instrumentos disponibles"
            items={connectors.map((candidate) => ({
              key: candidate.key,
              label: candidate.label,
              active: candidate.key === connector.key,
              onClick: () => setConnectorKey(candidate.key),
            }))}
          />
        )}
        <Input
          type="search"
          className="sm:max-w-xs"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={`Buscar instrumento disponible de ${connector.label}`}
          placeholder="Código o nombre"
        />
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {loading ? "Buscando…" : state.status === "error" ? "" : `${available.length} instrumentos disponibles`}
      </p>

      {state.status === "error" && (
        <div role="alert" className="rounded-[var(--radius-lg)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-3 text-sm text-[var(--color-danger-ink)]">
          <p>{state.message}</p>
          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => { void request(1, "replace") }}>Reintentar</Button>
        </div>
      )}

      {loading && <p aria-hidden className="py-4 text-sm text-[var(--color-text-subtle)]">Buscando…</p>}

      {state.status === "ready" && available.length === 0 && (
        <EmptyState
          compact
          align="start"
          title={query.trim() ? `Sin resultados para «${query.trim()}»` : "Todos los instrumentos de este submódulo ya tienen actividad"}
          description={query.trim() ? "Prueba con otro código o con parte del nombre." : "Cuando crees uno nuevo aparecerá aquí."}
          action={connector.createHref
            ? (
              <Button asChild size="sm" variant="secondary">
                <Link href={connector.createHref}>
                  <Plus size={14} aria-hidden />
                  {connector.createLabel ?? "Crear instrumento"}
                </Link>
              </Button>
            )
            : undefined}
        />
      )}

      {available.length > 0 && (
        <ul className="grid gap-2 lg:grid-cols-2">
          {available.map((instrument) => (
            <li key={pdtpInstrumentKey(instrument.ref)} className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
              <PdtpInstrumentCard instrument={instrument} showLinkCount={false}>
                {canLinkIn(connector.key) && (
                  <Button type="button" size="sm" variant="secondary" onClick={() => onLink(instrument)} aria-label={`Vincular ${instrument.name} a una actividad`}>
                    Vincular
                  </Button>
                )}
              </PdtpInstrumentCard>
            </li>
          ))}
        </ul>
      )}

      {state.hasMore && (
        <div className="flex justify-center">
          <Button type="button" size="sm" variant="secondary" loading={state.status === "loading-more"} onClick={() => { void request(state.page + 1, "append") }}>
            Cargar más
          </Button>
        </div>
      )}
    </section>
  )
}
