"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useSafeShellHeader, useWorksiteFilterPresence } from "@/components/layout/header-context"
import { PdtpActivityLinksPanel } from "@/components/prevention/pdtp-links/activity-links-panel"
import { PdtpCalculationSheet } from "@/components/prevention/pdtp-links/calculation-sheet"
import { canTakeAction, needsAttention, primaryActionOf, type PdtpActionPermissions, type PdtpPrimaryAction } from "@/components/prevention/pdtp-links/link-actions"
import { PdtpLinkInstrumentSheet, PdtpReplaceDialog, PdtpUnlinkConfirm } from "@/components/prevention/pdtp-links/link-dialogs"
import { PdtpLinkStateBadge } from "@/components/prevention/pdtp-links/link-state-badge"
import { instrumentHeading, programLabel, worksiteScopeLabel } from "@/components/prevention/pdtp-links/labels"
import { Button } from "@/components/ui/button"
import { TouchCheckbox } from "@/components/prevention/pdtp-links/touch-checkbox"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Field } from "@/components/ui/field"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { PanelCloseButton } from "@/components/prevention/pdtp-links/panel-close-button"
import { TableCell, TableRow } from "@/components/ui/table"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { countOf, formatDate, pluralize } from "@/lib/utils"
import { programEditorLink, programFixLink } from "@/lib/prevention/pdtp-readiness-links"
import { CreatePdtpRevisionButton } from "../create-pdtp-revision-button"
import {
  PDTP_LINK_STATES,
  PDTP_LINK_STATE_LABELS,
  PDTP_LINK_STATE_RANK,
  pdtpInstrumentKey,
  worstPdtpLinkState,
  type PdtpActivityLinkOverview,
  type PdtpActivityLinkSummary,
  type PdtpLinkState,
} from "@/lib/services/pdtp/instrument-links-contract"
import { BatchLinkSheet, type BatchActivity } from "./batch-link-sheet"
import type { CenterConnector } from "./link-center-types"

/** Radix no admite `value=""` en un ítem: este centinela es «sin filtro». */
const ANY = "_all"
/** Las actividades sin submódulo de destino (constancia manual o evento del sistema). */
const NO_CONNECTOR = "_none"

const NO_BLOCKING: Record<string, string> = {}

type InstrumentLine = { key: string; label: string; href: string | null; general: boolean }

type ActivityRowVm = {
  /** `DataTable` lo usa como clave de fila. */
  id: string
  overview: PdtpActivityLinkOverview
  n: number
  title: string
  connectorKey: string | null
  connectorLabel: string | null
  state: PdtpLinkState
  attention: boolean
  action: PdtpPrimaryAction | null
  /** Lo que esta persona puede hacer sobre la actividad: decide si la acción se ofrece y si cuenta. */
  perms: PdtpActionPermissions
  instruments: InstrumentLine[]
  responsible: string
  nextDueOn: string | null
  /** Todo lo que el buscador de la barra superior puede encontrar de la fila. */
  search: string
}

/**
 * «Corregir» sobre el contenido de la actividad (responsable, destino, evento): se arregla en el
 * programa, no en su panel. Un vínculo con problemas sí se resuelve en el panel, en cualquier estado.
 */
function isContentFix(overview: PdtpActivityLinkOverview, action: PdtpPrimaryAction | null, gateStatus: string | undefined) {
  if (action?.kind !== "fix") return false
  return !overview.connectorKey
    || overview.accreditationMode === "native_event"
    || (overview.accreditationMode === null && gateStatus !== undefined)
}

/** Dónde se corrige el contenido según el estado del programa; `wait`: en este estado no se puede. */
type ContentFix = { kind: "editor"; href: string } | { kind: "revision" } | { kind: "wait" }

function buildRow(overview: PdtpActivityLinkOverview, perms: PdtpActionPermissions): ActivityRowVm {
  const seen = new Set<string>()
  const instruments: InstrumentLine[] = []
  for (const link of overview.links) {
    const key = pdtpInstrumentKey(link.instrument.ref)
    if (seen.has(key)) continue
    seen.add(key)
    instruments.push({ key, label: instrumentHeading(link.instrument), href: link.instrument.href, general: false })
  }
  for (const binding of overview.catalogBindings) {
    const key = pdtpInstrumentKey(binding.instrument.ref)
    if (seen.has(key)) continue
    seen.add(key)
    instruments.push({ key, label: instrumentHeading(binding.instrument), href: binding.instrument.href, general: true })
  }
  return {
    id: overview.activityId,
    overview,
    n: overview.n,
    title: overview.title,
    connectorKey: overview.connectorKey,
    connectorLabel: overview.connectorLabel,
    state: overview.state,
    attention: needsAttention(overview, perms),
    action: primaryActionOf(overview),
    perms,
    instruments,
    responsible: overview.responsibleDisplay,
    nextDueOn: overview.nextDueOn,
    search: [
      `N°${overview.n}`,
      overview.title,
      overview.connectorLabel,
      PDTP_LINK_STATE_LABELS[overview.state],
      overview.reason,
      overview.responsibleDisplay,
      ...instruments.map((line) => line.label),
    ].filter(Boolean).join(" "),
  }
}

/** El estado de una actividad en una faena concreta; `null` si la actividad no rige ahí. */
function stateForWorksite(overview: PdtpActivityLinkOverview, worksiteId: string): PdtpLinkState | null {
  const entries = overview.byWorksite.filter((entry) => entry.worksiteId === worksiteId || entry.worksiteId === null)
  if (entries.length === 0) return null
  return worstPdtpLinkState(entries.map((entry) => entry.state))
}

type Filters = { attention: boolean; worksite: string; state: string; connector: string; responsible: string }

function applyFilters(rows: ActivityRowVm[], filters: Filters): ActivityRowVm[] {
  return rows.filter((row) => {
    let state = row.state
    if (filters.worksite) {
      const forWorksite = stateForWorksite(row.overview, filters.worksite)
      if (forWorksite === null) return false
      state = forWorksite
    }
    if (filters.state && state !== filters.state) return false
    if (filters.connector) {
      if (filters.connector === NO_CONNECTOR ? row.connectorKey !== null : row.connectorKey !== filters.connector) return false
    }
    if (filters.responsible && row.responsible !== filters.responsible) return false
    if (filters.attention && !row.attention) return false
    return true
  })
}

export function ActivitiesTab({
  programId,
  programYear,
  programVersion,
  overviews,
  connectors,
  programWorksites,
  canManage,
  canLinkAllWorksites,
  manageHint,
  programStatus,
  canRecordManual,
  blockingStatus = NO_BLOCKING,
}: {
  programId: string
  programYear: number
  programVersion: number
  overviews: PdtpActivityLinkOverview[]
  connectors: CenterConnector[]
  programWorksites: Array<{ id: string; name: string }>
  canManage: boolean
  /** Alcance global: sólo así se ofrece vincular «todas las faenas». */
  canLinkAllWorksites: boolean
  manageHint: string | null
  programStatus: string
  /** Tiene los permisos de Constancias; además el programa debe estar activo. */
  canRecordManual: boolean
  /** Por actividad, la brecha que frena el envío o la activación (mismo informe que «Problemas»). */
  blockingStatus?: Record<string, string>
}) {
  const router = useRouter()
  const { getFilter, setFilter, clearFilters } = useUrlFilters()
  const { searchQuery } = useSafeShellHeader()

  const attention = getFilter("atencion") === "1"
  const worksite = getFilter("faena")
  const stateFilter = getFilter("estado")
  const connectorFilter = getFilter("submodulo")
  const responsible = getFilter("responsable")
  const urlActivity = getFilter("actividad")

  const connectorByKey = React.useMemo(() => new Map(connectors.map((connector) => [connector.key, connector])), [connectors])
  const allRows = React.useMemo(
    () => overviews
      .map((overview) => {
        const connector = overview.connectorKey ? connectorByKey.get(overview.connectorKey) : undefined
        return buildRow(overview, {
          canLink: Boolean(connector && connector.canLink && connector.kinds.length > 0),
          // Corregir la configuración se hace en el programa: quien lo administra, y el contenido
          // sólo en borrador (o creando la revisión de uno activo).
          canFix: canManage && (programStatus === "draft" || programStatus === "active"
            || !isContentFix(overview, primaryActionOf(overview), blockingStatus[overview.activityId])),
          canRecordManual: canRecordManual && programStatus === "active",
          // Habilitar: el permiso del módulo del instrumento (el del remedio de «Problemas»).
          canEnable: Boolean(connector?.canEnable),
        })
      })
      .sort((a, b) => PDTP_LINK_STATE_RANK[a.state] - PDTP_LINK_STATE_RANK[b.state] || a.n - b.n),
    [overviews, connectorByKey, canManage, canRecordManual, programStatus, blockingStatus],
  )

  useWorksiteFilterPresence(programWorksites.length > 1)

  /* ── Filtros ─────────────────────────────────────────────────────────── */
  const filters: Filters = { attention, worksite, state: stateFilter, connector: connectorFilter, responsible }
  const rows = React.useMemo(
    () => applyFilters(allRows, filters),
    // `filters` es un objeto nuevo en cada render; sus partes son las dependencias reales.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allRows, attention, worksite, stateFilter, connectorFilter, responsible],
  )
  // El contador de «Requiere tu atención» respeta los otros filtros pero no a sí mismo: si no,
  // al activarlo siempre mostraría el total visible.
  const attentionCount = React.useMemo(
    () => applyFilters(allRows, { ...filters, attention: false }).filter((row) => row.attention).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allRows, worksite, stateFilter, connectorFilter, responsible],
  )

  const stateOptions = React.useMemo(
    () => PDTP_LINK_STATES.filter((state) => allRows.some((row) => row.state === state)),
    [allRows],
  )
  const connectorOptions = React.useMemo(() => {
    const options = connectors
      .filter((connector) => allRows.some((row) => row.connectorKey === connector.key))
      .map((connector) => ({ key: connector.key, label: connector.label }))
    if (allRows.some((row) => row.connectorKey === null)) options.push({ key: NO_CONNECTOR, label: "Sin submódulo" })
    return options
  }, [allRows, connectors])
  const responsibleOptions = React.useMemo(
    () => [...new Set(allRows.map((row) => row.responsible).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es-CL")),
    [allRows],
  )

  const chips: ActiveFilterChip[] = [
    ...(worksite ? [{ key: "faena", label: "Faena", value: worksite, displayValue: programWorksites.find((item) => item.id === worksite)?.name ?? worksite, inBar: programWorksites.some((item) => item.id === worksite) }] : []),
    ...(stateFilter ? [{ key: "estado", label: "Estado", value: stateFilter, displayValue: PDTP_LINK_STATE_LABELS[stateFilter as PdtpLinkState] ?? stateFilter, inBar: stateOptions.includes(stateFilter as PdtpLinkState) }] : []),
    ...(connectorFilter ? [{ key: "submodulo", label: "Submódulo", value: connectorFilter, displayValue: connectorOptions.find((option) => option.key === connectorFilter)?.label ?? connectorFilter }] : []),
    ...(responsible ? [{ key: "responsable", label: "Responsable", value: responsible, displayValue: responsible }] : []),
  ]
  const hasFilters = chips.length > 0 || attention || Boolean(searchQuery.trim())

  /* ── Selección para el lote ──────────────────────────────────────────── */
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [visibleRows, setVisibleRows] = React.useState<ActivityRowVm[]>([])
  const onVisibleRowsChange = React.useCallback((next: ActivityRowVm[]) => setVisibleRows(next), [])
  const selectAllRef = React.useRef<HTMLInputElement>(null)

  // Una acción en lote sólo debe alcanzar lo que se ve: cambiar de filtro suelta la selección.
  React.useEffect(() => { setSelected(new Set()) }, [attention, worksite, stateFilter, connectorFilter, responsible])
  // Y una fila que ya no existe (se recargaron los datos) tampoco puede quedar elegida.
  React.useEffect(() => {
    setSelected((previous) => {
      const ids = new Set(allRows.map((row) => row.id))
      const next = new Set([...previous].filter((id) => ids.has(id)))
      return next.size === previous.size ? previous : next
    })
  }, [allRows])

  // Quien puede vincular en este submódulo: administra el programa y tiene el permiso del destino.
  const canLinkRow = React.useCallback((row: ActivityRowVm) => {
    const connector = row.connectorKey ? connectorByKey.get(row.connectorKey) : undefined
    return Boolean(connector && connector.canLink && connector.kinds.length > 0)
  }, [connectorByKey])
  const canSelect = canLinkRow
  const anyCanLink = React.useMemo(() => connectors.some((connector) => connector.canLink && connector.kinds.length > 0), [connectors])

  // A quién pedírselo cuando no puede vincular: al programa, o al submódulo si lo que falta es el permiso del destino.
  const lackHint = React.useCallback(
    (row: ActivityRowVm) => (canManage && row.connectorLabel ? `Pídeselo a quien administra ${row.connectorLabel}` : "Pídeselo a quien administra el programa"),
    [canManage],
  )

  function contentFixOf(row: ActivityRowVm): ContentFix | null {
    const gate = blockingStatus[row.id]
    if (!canManage || !isContentFix(row.overview, row.action, gate)) return null
    if (programStatus === "active") return { kind: "revision" }
    if (programStatus !== "draft") return { kind: "wait" }
    // Los ejecutores se asignan en «Revisión», no en el formulario de la actividad.
    const href = gate === "executor_required" || gate === "executor_permission_gap"
      ? programEditorLink(programId, row.n, "revision").href
      : programFixLink(programId, row.n, row.id).href
    return { kind: "editor", href }
  }
  /** Lo que se dice donde iría «Registrar constancia»; en un programa sin activar, nada. */
  const manualHint = programStatus === "active" ? "La registra quien ejecuta el programa" : null

  const selectedRows = React.useMemo(() => allRows.filter((row) => selected.has(row.id)), [allRows, selected])
  // Un lote lleva UN instrumento: sólo se mezclan actividades de un mismo submódulo.
  const lockedConnector = selectedRows[0]?.connectorKey ?? null
  const selectableVisible = visibleRows.filter(canSelect)
  const visibleConnectors = new Set(selectableVisible.map((row) => row.connectorKey))
  const canSelectAll = selectableVisible.length > 1 && visibleConnectors.size === 1
  const allVisibleSelected = canSelectAll && selectableVisible.every((row) => selected.has(row.id))

  React.useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selected.size > 0 && !allVisibleSelected
  }, [selected, allVisibleSelected])

  function toggleRow(row: ActivityRowVm) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(row.id)) next.delete(row.id)
      else next.add(row.id)
      return next
    })
  }

  function toggleAllVisible() {
    setSelected((previous) => {
      const next = new Set(previous)
      if (allVisibleSelected) for (const row of selectableVisible) next.delete(row.id)
      else for (const row of selectableVisible) next.add(row.id)
      return next
    })
  }

  /* ── Panel, diálogos y cálculo ───────────────────────────────────────── */
  const [openId, setOpenId] = React.useState<string | null>(urlActivity || null)
  React.useEffect(() => { setOpenId(urlActivity || null) }, [urlActivity])
  const openRow = allRows.find((row) => row.id === openId) ?? null
  const [linking, setLinking] = React.useState<ActivityRowVm | null>(null)
  const [unlinking, setUnlinking] = React.useState<{ row: ActivityRowVm; link: PdtpActivityLinkSummary } | null>(null)
  const [replacing, setReplacing] = React.useState<{ row: ActivityRowVm; link: PdtpActivityLinkSummary } | null>(null)
  const [calcRow, setCalcRow] = React.useState<ActivityRowVm | null>(null)
  // El lote guarda su propia copia de lo elegido: al confirmar, la selección se vacía y la hoja
  // tiene que seguir mostrando el resultado hasta que la persona la cierre.
  const [batch, setBatch] = React.useState<{ connector: CenterConnector; activities: BatchActivity[] } | null>(null)
  const batchApplied = React.useRef(false)

  function openPanel(row: ActivityRowVm) {
    setOpenId(row.id)
    setFilter("actividad", row.id)
  }

  function closePanel() {
    setOpenId(null)
    setFilter("actividad", null)
  }

  const refresh = React.useCallback(() => router.refresh(), [router])

  /* ── Tabla ───────────────────────────────────────────────────────────── */
  const columns: ColumnDef<ActivityRowVm>[] = [
    { key: "title", label: "Actividad", sortable: true, accessor: (row) => row.n },
    { key: "instruments", label: "Instrumento" },
    { key: "state", label: "Estado", sortable: true, accessor: (row) => PDTP_LINK_STATE_RANK[row.state] },
    { key: "responsible", label: "Responsable", sortable: true, accessor: (row) => row.responsible },
    { key: "nextDueOn", label: "Próxima exigencia", sortable: true, accessor: (row) => row.nextDueOn },
    { key: "actions", label: "", toggleable: false, width: "w-px" },
  ]

  function rowActions(row: ActivityRowVm) {
    const canEditLinks = canLinkRow(row) && row.overview.links.length > 0
    const single = row.overview.links.length === 1 ? row.overview.links[0]! : null
    return [
      { label: "Ver cálculo", onSelect: () => setCalcRow(row) },
      {
        label: "Cambiar",
        hidden: !canEditLinks,
        // Con un solo vínculo se cambia directo; con varios, el panel dice cuál.
        onSelect: () => (single ? setReplacing({ row, link: single }) : openPanel(row)),
      },
      { label: "Abrir en el editor", hidden: !canManage, onSelect: () => router.push(programEditorLink(programId, row.n, "actividades").href) },
      {
        label: "Desvincular",
        tone: "danger" as const,
        hidden: !canEditLinks,
        onSelect: () => (single ? setUnlinking({ row, link: single }) : openPanel(row)),
      },
    ]
  }

  function onRowClick(event: React.MouseEvent<HTMLElement>, row: ActivityRowVm) {
    // Los controles de la fila hacen lo suyo; el resto de la fila abre el panel.
    if ((event.target as HTMLElement).closest("a, button, input, label, summary, details, [role='menuitem']")) return
    openPanel(row)
  }

  /** Por qué una casilla no se puede marcar, en texto; `null` si se puede. */
  function lotReason(row: ActivityRowVm): string | null {
    if (!canSelect(row)) return "Esta actividad no admite instrumentos vinculados."
    if (selected.size > 0 && lockedConnector !== null && row.connectorKey !== lockedConnector) {
      return "Un lote lleva actividades de un solo submódulo: quita la selección para elegir de otro."
    }
    return null
  }

  function renderRow(row: ActivityRowVm) {
    const reason = lotReason(row)
    return (
      <TableRow key={row.id} data-selected={selected.has(row.id) || undefined} onClick={(event) => onRowClick(event, row)} className="cursor-pointer">
        <TableCell className="min-w-[17rem] max-w-[26rem] align-top">
          <div className="flex items-start gap-2">
            {anyCanLink && (
              <TouchCheckbox
                labelHidden
                label={`Elegir N°${row.n} ${row.title}`}
                checked={selected.has(row.id)}
                disabled={reason !== null}
                disabledReason={reason}
                title={reason ?? undefined}
                onChange={() => toggleRow(row)}
              />
            )}
            <div className="min-w-0">
              <p className="flex items-baseline gap-2">
                <span className="font-mono text-xs tabular-nums text-[var(--color-text-subtle)]">N°{row.n}</span>
                {/* Con puntero táctil (tablet) el título es un blanco de 44 px de alto, como en la tarjeta móvil. */}
                <button
                  type="button"
                  className="text-left font-medium text-[var(--color-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                  onClick={() => openPanel(row)}
                >
                  <span className="line-clamp-3 break-words">{row.title}</span>
                </button>
              </p>
              {row.connectorLabel && <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">{row.connectorLabel}</p>}
            </div>
          </div>
        </TableCell>
        <TableCell className="max-w-[16rem] align-top">
          <InstrumentLines lines={row.instruments} empty={row.connectorKey ? "Sin instrumento" : "—"} />
        </TableCell>
        <TableCell className="max-w-[18rem] align-top">
          <StateCell row={row} />
        </TableCell>
        <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{row.responsible || "—"}</TableCell>
        <TableCell nowrap className="align-top text-sm text-[var(--color-text-muted)]">{row.nextDueOn ? formatDate(row.nextDueOn) : "—"}</TableCell>
        <TableCell className="align-top">
          <div className="flex items-center justify-end gap-1">
            <PrimaryAction row={row} programId={programId} fix={contentFixOf(row)} manualHint={manualHint} lackHint={lackHint(row)} onLink={() => setLinking(row)} onOpen={openPanel} />
            <RowActions label={`actividad N°${row.n} ${row.title}`} actions={rowActions(row)} />
          </div>
        </TableCell>
      </TableRow>
    )
  }

  function renderMobileCard(row: ActivityRowVm) {
    const selectable = canSelect(row)
    const reason = lotReason(row)
    return (
      <ResponsiveDataListCard
        key={row.id}
        headingLevel={2}
        title={
          // `min-h-11`: el título es el blanco principal de la tarjeta y mide 44 px de alto.
          <button type="button" className="flex min-h-11 w-full items-center text-left" onClick={() => openPanel(row)}>
            <span className="line-clamp-2 whitespace-normal break-words">
              <span className="mr-2 font-mono text-xs tabular-nums text-[var(--color-text-subtle)]">N°{row.n}</span>
              {row.title}
            </span>
          </button>
        }
        // Lo que el estado significa, en 1–2 líneas: sin esto la tarjeta decía «Configuración inválida» sin su razón.
        description={(
          <>
            {row.connectorLabel && <span className="block">{row.connectorLabel}</span>}
            <span className="mt-0.5 line-clamp-2 block text-[var(--color-text)]">{row.overview.reason}</span>
          </>
        )}
        status={<PdtpLinkStateBadge state={row.state} />}
        actions={
          <>
            {selectable && (
              <span className="mr-auto">
                <TouchCheckbox
                  label="Elegir"
                  aria-label={`Elegir N°${row.n} ${row.title}`}
                  checked={selected.has(row.id)}
                  disabled={reason !== null}
                  disabledReason={reason}
                  onChange={() => toggleRow(row)}
                />
              </span>
            )}
            {selectable && reason && <span className="w-full text-xs text-[var(--color-text-muted)]">{reason}</span>}
            <PrimaryAction row={row} programId={programId} fix={contentFixOf(row)} manualHint={manualHint} lackHint={lackHint(row)} onLink={() => setLinking(row)} onOpen={openPanel} />
            <RowActions label={`actividad N°${row.n} ${row.title}`} actions={rowActions(row)} />
          </>
        }
      >
        <ResponsiveDataListField label="Instrumento">
          <InstrumentLines lines={row.instruments} empty={row.connectorKey ? "Sin instrumento" : "—"} />
        </ResponsiveDataListField>
        <ResponsiveDataListField label="Próxima exigencia">{row.nextDueOn ? formatDate(row.nextDueOn) : "—"}</ResponsiveDataListField>
      </ResponsiveDataListCard>
    )
  }

  /* ── Pieza ───────────────────────────────────────────────────────────── */
  const panelConnector = openRow?.connectorKey ? connectorByKey.get(openRow.connectorKey) : undefined
  const panelFix = openRow ? contentFixOf(openRow) : null
  const batchConnector = lockedConnector ? connectorByKey.get(lockedConnector) : undefined

  function openBatch() {
    if (!batchConnector) return
    batchApplied.current = false
    setBatch({ connector: batchConnector, activities: selectedRows.map((row) => ({ activityId: row.id, label: `N°${row.n} ${row.title}` })) })
  }

  function closeBatch() {
    setBatch(null)
    if (batchApplied.current) setSelected(new Set())
  }
  const linkingConnector = linking?.connectorKey ? connectorByKey.get(linking.connectorKey) : undefined
  const unlinkedLabel = (row: ActivityRowVm) => `N°${row.n} ${row.title}`

  // Estado y faena a la vista; submódulo y responsable, en la hoja (con su chip).
  const secondaryCount = [connectorFilter, responsible].filter(Boolean).length
  const toolbar = (
    <>
      <ListingToolbar
        views={
          <ListingViews
            ariaLabel="Qué actividades mostrar"
            onSelect={(key) => setFilter("atencion", key === "atencion" ? "1" : null)}
            views={[
              { key: "todos", label: "Todos", active: !attention },
              { key: "atencion", label: "Requiere tu atención", count: attentionCount, countTone: "signal", active: attention },
            ]}
          />
        }
        activeChips={chips}
        activeCount={secondaryCount}
        hasActiveFilters={chips.length > 0}
        onRemoveChip={(key) => setFilter(key, null)}
        onClearAll={() => clearFilters(["pestana", "atencion"])}
        overflowTitle="Filtros de actividades"
        overflowFilters={connectorOptions.length > 1 || responsibleOptions.length > 1 ? (
          <>
            {connectorOptions.length > 1 && (
              <Field label="Submódulo">
                <Select value={connectorFilter || ANY} onValueChange={(value) => setFilter("submodulo", value)}>
                  <SelectTrigger aria-label="Filtrar por submódulo"><SelectValue placeholder="Submódulo" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY}>Todos los submódulos</SelectItem>
                    {connectorOptions.map((option) => <SelectItem key={option.key} value={option.key}>{option.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            )}
            {responsibleOptions.length > 1 && (
              <Field label="Responsable">
                <Select value={responsible || ANY} onValueChange={(value) => setFilter("responsable", value)}>
                  <SelectTrigger aria-label="Filtrar por responsable"><SelectValue placeholder="Responsable" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY}>Todos los responsables</SelectItem>
                    {responsibleOptions.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </>
        ) : undefined}
      >
        {programWorksites.length > 1 && (
          <Select value={worksite || ANY} onValueChange={(value) => setFilter("faena", value)}>
            <SelectTrigger aria-label="Filtrar por faena"><SelectValue placeholder="Faena" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Todas las faenas</SelectItem>
              {programWorksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={stateFilter || ANY} onValueChange={(value) => setFilter("estado", value)}>
          <SelectTrigger aria-label="Filtrar por estado"><SelectValue placeholder="Estado" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Todos los estados</SelectItem>
            {stateOptions.map((state) => <SelectItem key={state} value={state}>{PDTP_LINK_STATE_LABELS[state]}</SelectItem>)}
          </SelectContent>
        </Select>
      </ListingToolbar>

      {anyCanLink && canSelectAll && (
        <div className="mb-3">
          <TouchCheckbox
            ref={selectAllRef}
            checked={allVisibleSelected}
            onChange={toggleAllVisible}
            label={<span className="text-xs text-[var(--color-text-subtle)]">Elegir las {selectableVisible.length} de esta página</span>}
          />
        </div>
      )}

      {selected.size > 0 && batchConnector && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-chrome)] px-4 py-2">
          <span className="text-sm font-medium text-[var(--color-text)]">
            {countOf(selected.size, "actividad", "actividades")} {pluralize(selected.size, "elegida", "elegidas")} de {batchConnector.label}
          </span>
          <p className="w-full text-xs text-[var(--color-text-muted)]">
            Un lote lleva actividades de un solo submódulo: las de otro quedan deshabilitadas mientras haya una elegida.
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={openBatch}>Vincular en lote</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Quitar selección</Button>
          </div>
        </div>
      )}
    </>
  )

  return (
    <div>
      <p role="status" aria-live="polite" className="sr-only">
        Mostrando {rows.length} de {allRows.length} actividades.
      </p>

      <DataTable
        toolbar={toolbar}
        caption="Actividades del programa y los instrumentos que las acreditan"
        columns={columns}
        rows={rows}
        searchKeys={["search"]}
        getRowKey={(row) => row.id}
        pageSize={25}
        renderRow={renderRow}
        renderMobileCard={renderMobileCard}
        onVisibleRowsChange={onVisibleRowsChange}
        explainEmptySearch
        emptyTitle={attention ? "Nada requiere tu atención" : allRows.length === 0 ? "Este programa no tiene actividades activas" : "No hay actividades con estos filtros"}
        emptyDescription={attention
          ? "Todas las actividades tienen su instrumento vinculado o están esperando a alguien más."
          : allRows.length === 0 ? "Carga el catálogo en el editor del programa para poder vincular instrumentos." : "Prueba con otro filtro o quítalos."}
        emptyAction={hasFilters ? <Button type="button" variant="secondary" size="sm" onClick={() => clearFilters(["pestana"])}>Limpiar filtros</Button> : undefined}
      />

      {/* Panel de la actividad: estado, instrumentos y qué hacer con cada uno. */}
      <Sheet open={Boolean(openRow)} onOpenChange={(open) => { if (!open) closePanel() }}>
        <SheetContent stableHeight className="sm:max-w-xl">
          {openRow && (
            <>
              <SheetHeader>
                <div className="min-w-0">
                  <SheetTitle>N°{openRow.n} · {openRow.title}</SheetTitle>
                  <SheetDescription>{openRow.connectorLabel ? `${openRow.connectorLabel} · ` : ""}Programa {programLabel(programYear, programVersion)}</SheetDescription>
                </div>
                <PanelCloseButton />
              </SheetHeader>
              <SheetBody>
                <PdtpActivityLinksPanel
                  activityId={openRow.id}
                  connectorKey={panelConnector?.key ?? null}
                  kinds={panelConnector?.kinds ?? []}
                  programWorksites={programWorksites}
                  canManage={Boolean(panelConnector?.canLink)}
                  manageHint={canManage && panelConnector ? `Pídeselo a quien administra ${panelConnector.label}.` : manageHint}
                  canRecordManual={canRecordManual && programStatus === "active"}
                  onChanged={refresh}
                />
              </SheetBody>
              <SheetFooter>
                <Button type="button" variant="secondary" onClick={() => setCalcRow(openRow)}>Ver cálculo</Button>
                {panelFix ? (
                  <ContentFixAction fix={panelFix} programId={programId} context={`N°${openRow.n} ${openRow.title}`} />
                ) : canManage && (
                  <Button asChild variant="ghost">
                    <Link href={programEditorLink(programId, openRow.n, "actividades").href}>Abrir en el editor</Link>
                  </Button>
                )}
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

      {calcRow && (
        <PdtpCalculationSheet
          open
          onOpenChange={(open) => { if (!open) setCalcRow(null) }}
          activityId={calcRow.id}
          worksiteId={worksite || null}
          year={programYear}
        />
      )}

      {linking && linkingConnector && (
        <PdtpLinkInstrumentSheet
          open
          onOpenChange={(open) => { if (!open) setLinking(null) }}
          activityId={linking.id}
          activityLabel={unlinkedLabel(linking)}
          connectorKey={linkingConnector.key}
          kinds={linkingConnector.kinds}
          programWorksites={programWorksites}
          expectedFingerprint={linking.overview.fingerprint}
          canLinkAllWorksites={canLinkAllWorksites}
          createHref={linkingConnector.createHref}
          createLabel={linkingConnector.createLabel ?? undefined}
          onLinked={refresh}
          onRefresh={refresh}
        />
      )}

      {unlinking && (
        <PdtpUnlinkConfirm
          open
          onOpenChange={(open) => { if (!open) setUnlinking(null) }}
          linkId={unlinking.link.linkId}
          targetLabel={`«${unlinking.link.instrument.name}» de la actividad ${unlinkedLabel(unlinking.row)}`}
          expectedFingerprint={unlinking.row.overview.fingerprint}
          onDone={refresh}
          onRefresh={refresh}
        />
      )}

      {replacing && replacing.row.connectorKey && connectorByKey.get(replacing.row.connectorKey) && (
        <PdtpReplaceDialog
          open
          onOpenChange={(open) => { if (!open) setReplacing(null) }}
          linkId={replacing.link.linkId}
          current={replacing.link.instrument}
          targetLabel={unlinkedLabel(replacing.row)}
          connectorKey={replacing.row.connectorKey}
          kinds={connectorByKey.get(replacing.row.connectorKey)!.kinds}
          expectedFingerprint={replacing.row.overview.fingerprint}
          onDone={refresh}
          onRefresh={refresh}
        />
      )}

      {batch && (
        <BatchLinkSheet
          open
          onOpenChange={(open) => { if (!open) closeBatch() }}
          activities={batch.activities}
          connector={batch.connector}
          programWorksites={programWorksites}
          canLinkAllWorksites={canLinkAllWorksites}
          existingFor={(activityId) => allRows.find((row) => row.id === activityId)?.instruments.filter((line) => !line.general).map((line) => line.label) ?? []}
          onStale={refresh}
          onDone={() => {
            batchApplied.current = true
            refresh()
          }}
        />
      )}
    </div>
  )
}

/** Hasta dos instrumentos con su código; el resto se resume. Un código con pantalla propia es un enlace. */
function InstrumentLines({ lines, empty }: { lines: InstrumentLine[]; empty: string }) {
  if (lines.length === 0) return <span className="text-sm text-[var(--color-text-subtle)]">{empty}</span>
  const shown = lines.slice(0, 2)
  return (
    <ul className="space-y-0.5 text-sm">
      {shown.map((line) => (
        <li key={line.key} title={line.label}>
          {/* Dos líneas: en el teléfono un nombre de instrumento no cabe en una y se cortaba sin aviso. */}
          {line.href
            ? (
              <Link href={line.href} className="text-[var(--color-primary-ink)] hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                <span className="line-clamp-2 break-words">{line.label}</span>
              </Link>
            )
            : <span className="line-clamp-2 break-words text-[var(--color-text)]">{line.label}</span>}
          {line.general && <>{" "}<span className="ml-1.5 text-xs text-[var(--color-text-subtle)]">general</span></>}
        </li>
      ))}
      {lines.length > shown.length && (
        <li className="text-xs text-[var(--color-text-subtle)]" title={lines.slice(2).map((line) => line.label).join(", ")}>
          y {lines.length - shown.length} más
        </li>
      )}
    </ul>
  )
}

/** El estado agregado y, si la actividad rige en varias faenas, el detalle bajo un plegable. */
function StateCell({ row }: { row: ActivityRowVm }) {
  const entries = row.overview.byWorksite
  return (
    <div>
      <PdtpLinkStateBadge state={row.state} />
      <p className="mt-1 line-clamp-2 text-xs text-[var(--color-text-muted)]" title={row.overview.reason}>{row.overview.reason}</p>
      {entries.length > 1 && (
        <details className="mt-1">
          <summary className="inline-flex min-h-6 cursor-pointer select-none items-center text-xs text-[var(--color-primary-ink)] pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
            Por faena ({entries.length})
          </summary>
          <ul className="mt-1 space-y-1">
            {entries.map((entry) => (
              <li key={`${entry.activityId}:${entry.worksiteId ?? "all"}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="text-[var(--color-text)]">{worksiteScopeLabel(entry.worksiteName)}</span>
                <PdtpLinkStateBadge state={entry.state} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/** «Corregir» el contenido: el editor en borrador, una revisión si está activo. */
function ContentFixAction({ fix, programId, context }: { fix: ContentFix; programId: string; context: string }) {
  if (fix.kind === "revision") return <CreatePdtpRevisionButton sourceProgramId={programId} label="Crear revisión" />
  if (fix.kind === "wait") {
    return <span className="max-w-40 text-right text-xs text-[var(--color-text-muted)]">Se corrige con el programa en borrador</span>
  }
  return (
    <Button asChild size="sm" variant="secondary">
      <Link href={fix.href} aria-label={`Corregir · ${context}`}>Corregir</Link>
    </Button>
  )
}

/**
 * UNA acción visible por fila (TB3), la que resuelve lo que la fila señala. Qué acción es y si le
 * corresponde a quien mira lo decide el servidor; aquí sólo se pinta. Sin permiso: sin botón y
 * con la frase de a quién pedírselo.
 */
function PrimaryAction({
  row,
  programId,
  fix,
  manualHint,
  lackHint,
  onLink,
  onOpen,
}: {
  row: ActivityRowVm
  programId: string
  /** Sólo en un «Corregir» de contenido. */
  fix: ContentFix | null
  manualHint: string | null
  /** Lo que se dice cuando quien mira no puede resolver la acción. */
  lackHint: string
  onLink: () => void
  onOpen: (row: ActivityRowVm) => void
}) {
  const action = row.action
  if (!action) return null
  const context = `N°${row.n} ${row.title}`

  if (action.kind === "request") {
    return <span className="max-w-40 text-right text-xs text-[var(--color-text-muted)]">{action.text}</span>
  }
  if (fix) return <ContentFixAction fix={fix} programId={programId} context={context} />
  if (action.kind === "manual" && !canTakeAction(action, row.perms)) {
    return manualHint ? <span className="max-w-40 text-right text-xs text-[var(--color-text-muted)]">{manualHint}</span> : null
  }
  // Una acción que esta persona no puede resolver (vincular, corregir, habilitar) no se ofrece: sólo
  // el estado, su motivo y a quién pedírselo. Antes abría un panel de sólo lectura.
  if (!canTakeAction(action, row.perms)) {
    return <span className="max-w-40 text-right text-xs text-[var(--color-text-muted)]">{lackHint}</span>
  }
  if (action.kind === "link") {
    return (
      <Button type="button" size="sm" variant="secondary" onClick={onLink} aria-label={`${action.label} · ${context}`}>
        {action.label}
      </Button>
    )
  }
  if (action.kind === "enable") {
    return action.href
      ? (
        <Button asChild size="sm" variant="secondary">
          <Link href={action.href} aria-label={`${action.label} · ${context}`}>{action.label}</Link>
        </Button>
      )
      : <Button type="button" size="sm" variant="secondary" onClick={() => onOpen(row)} aria-label={`${action.label} · ${context}`}>{action.label}</Button>
  }
  if (action.kind === "fix") {
    return <Button type="button" size="sm" variant="secondary" onClick={() => onOpen(row)} aria-label={`${action.label} · ${context}`} title={action.message}>{action.label}</Button>
  }
  return (
    <Button asChild size="sm" variant="ghost">
      <Link href={action.href} aria-label={`${action.label} · ${context}`}>{action.label}</Link>
    </Button>
  )
}
