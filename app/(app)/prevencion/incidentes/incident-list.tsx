"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import Link from "next/link"
import { navTransition } from "@/lib/navigation/transition-types"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StageTabs } from "@/components/ui/stage-tabs"
import { TableCell, TableRow } from "@/components/ui/table"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { formatDateTime } from "@/lib/utils"
import {
  INCIDENT_EVENT_LABELS,
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_STATUS_LABELS,
  incidentStatusBadgeVariant,
} from "@/lib/prevention/incidents"
import {
  buildIncidentStatusTabs,
  parseIncidentCondition,
  parseIncidentStatusView,
  type IncidentCondition,
  type IncidentStatusCounts,
} from "@/lib/prevention/incident-list-filters"
import type { IncidentStatus } from "@/lib/services/prevention-incidents"

type IncidentListItem = {
  id: string
  code: string
  /** Código aleatorio previo a la renumeración: se busca por él, pero no se muestra en la tabla. */
  legacyCode?: string | null
  worksiteId: string
  worksiteName: string
  companyName: string
  eventType: string
  status: string
  occurredAt: string
  knownAt: string
  location: string
  actualSeverity: string
  potentialSeverity: string
  isFatalOrSerious: boolean
  hasOverdueNotifications: boolean
  operationsSuspended: boolean
  /** Qué falta, en infinitivo, decidido en el servidor (TB3). `null` si no queda nada. */
  nextAction: string | null
  nextActionDetail: string | null
  nextActionUrgent: boolean
  /** Personas del incidente sin sexo registrado (INC-05); 0 si está cerrado. */
  peopleWithoutSex?: number
  /** Hora de los avisos inmediatos ya hechos a la autoridad. */
  noticeTimes: string[]
  source: string
  version: number
}

interface Props {
  incidents: IncidentListItem[]
  worksites: Array<{ id: string; name: string }>
  /** Condiciones que cruzan los estados; cuentan con el estado elegido (lo que la lista mostraría al activarlas). */
  counts: { overdueNotifications: number; fatalOrSerious: number }
  /** Contadores de las pestañas de estado: con los demás filtros aplicados y sin el de estado. */
  statusCounts: IncidentStatusCounts
  canReport: boolean
  indicatorContext?: string
  /** El período que el servidor aplicó de verdad: uno fuera de rango en la dirección se ignora y no lleva chip. */
  period: { year?: number; monthFrom?: number; monthTo?: number }
}

const COLUMNS = [
  { key: "code", label: "Código / evento", sortable: true },
  { key: "worksiteName", label: "Faena y empresa", sortable: true },
  { key: "occurredAt", label: "Ocurrencia", sortable: true },
  { key: "actualSeverity", label: "Gravedad", sortable: true },
  { key: "status", label: "Estado", sortable: true },
  { key: "nextAction", label: "Qué falta", sortable: false },
]

function NextActionCell({ incident }: { incident: Pick<IncidentListItem, "nextAction" | "nextActionDetail" | "nextActionUrgent" | "noticeTimes" | "isFatalOrSerious" | "operationsSuspended"> }) {
  return (
    <div className="space-y-1">
      {incident.isFatalOrSerious && incident.operationsSuspended && <MetaBadge meta={{ label: "Operación suspendida", variant: "danger" }} />}
      {incident.nextAction
        ? <p className={incident.nextActionUrgent ? "text-sm font-medium text-[var(--color-danger-ink)]" : "text-sm"}>{incident.nextAction}</p>
        : <p className="text-sm text-[var(--color-text-subtle)]">Nada pendiente</p>}
      {incident.nextActionDetail && <p className="text-xs text-[var(--color-text-subtle)]">{incident.nextActionDetail}</p>}
      {incident.noticeTimes.length > 0 && <p className="text-xs text-[var(--color-text-subtle)]">Avisado · {incident.noticeTimes.join(" · ")}</p>}
    </div>
  )
}

export function IncidentList({ incidents, worksites, counts, statusCounts, canReport, indicatorContext, period }: Props) {
  useWorksiteFilterPresence()
  const { getFilter, setFilters, clearFilters: clearUrlFilters } = useUrlFilters()
  // Regla A5: el estado son las pestañas (`?status=`) y las tarjetas son condiciones que
  // cruzan los estados (`?quick=overdue|fatal`, que sigue en la URL para que el tablero
  // pueda aterrizar aquí). La página resuelve todos los filtros en el servidor: `incidents`
  // llega ya recortado y la tabla sólo suma el buscador de la barra superior.
  const status = parseIncidentStatusView(getFilter("status"))
  const condition = parseIncidentCondition(getFilter("quick"))
  const eventType = getFilter("eventType") || "all"
  const worksiteId = getFilter("worksiteId") || "all"
  // «Sin filtros» se decide por la URL, no por el resultado: una lista vacía por un
  // filtro no es «aún no hay incidentes».
  const hayFiltroActivo = Boolean(status || condition || eventType !== "all" || worksiteId !== "all"
    || ["year", "monthFrom", "monthTo", "indicator"].some((key) => getFilter(key)))
  const sinDatos = incidents.length === 0 && !hayFiltroActivo
  const rows = incidents.map((incident) => ({
    ...incident,
    eventTypeLabel: INCIDENT_EVENT_LABELS[incident.eventType] ?? incident.eventType,
  }))

  const metrics: Array<{ key: IncidentCondition; label: string; value: number; detail: string }> = [
    { key: "overdue", label: "Plazos atrasados", value: counts.overdueNotifications, detail: "DIAT/DIEP/autoridad" },
    { key: "fatal", label: "Fatal o grave", value: counts.fatalOrSerious, detail: "Operación suspendida" },
  ]

  const EVENT_LABELS = INCIDENT_EVENT_LABELS as Record<string, string>
  // `inBar`: tipo de evento y faena se leen en su select de la barra y no se repiten bajo ella.
  const activeChips: ActiveFilterChip[] = []
  if (eventType !== "all") activeChips.push({ key: "eventType", label: "Tipo de evento", value: eventType, displayValue: EVENT_LABELS[eventType] ?? eventType, inBar: true })
  if (worksiteId !== "all") {
    const ws = worksites.find((w) => w.id === worksiteId)
    if (ws) activeChips.push({ key: "worksiteId", label: "Faena", value: worksiteId, displayValue: ws.name, inBar: true })
  }
  // El período que llega por URL sin indicador no tiene banner ni control: su chip es la única forma de quitarlo.
  const { year, monthFrom, monthTo } = period
  if (!indicatorContext && (year || monthFrom || monthTo)) {
    const months = monthFrom || monthTo ? `meses ${monthFrom ?? 1}-${monthTo ?? 12}` : ""
    activeChips.push({ key: "periodo", label: "Período", value: `${year ?? ""}|${monthFrom ?? ""}|${monthTo ?? ""}`, displayValue: [year, months].filter(Boolean).join(" · ") })
  }
  function handleRemoveChip(key: string) {
    if (key === "periodo") setFilters({ year: null, monthFrom: null, monthTo: null })
    else setFilters({ [key]: null })
  }

  return (
    <div className="space-y-4">
      {indicatorContext && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-info-line)] bg-[var(--color-info-tint)] px-4 py-3 text-sm"><p><strong>Drill-down canónico:</strong> {indicatorContext}</p><Button asChild size="sm" variant="ghost"><Link href="/prevencion/incidentes">Quitar filtro</Link></Button></div>}
      <div className="grid grid-cols-2 overflow-hidden border-y border-[var(--color-border)]">
        {metrics.map((metric) => (
          <button key={metric.key} type="button" onClick={() => setFilters({ quick: condition === metric.key ? null : metric.key })} aria-pressed={condition === metric.key} className="border-r border-[var(--color-border)] px-4 py-3 text-left hover:bg-[var(--color-surface-2)] aria-pressed:bg-[var(--color-primary-tint)]">
            <span className="text-eyebrow">{metric.label}</span>
            <span className="mt-1 block font-mono text-xl font-semibold tabular-nums">{metric.value}</span>
            <span className="text-xs text-[var(--color-text-subtle)]">{metric.detail}</span>
          </button>
        ))}
      </div>

      <DataTable
        toolbar={
          <ListingToolbar
            views={<StageTabs tabs={buildIncidentStatusTabs(statusCounts)} ariaLabel="Estado de los incidentes" param="status" />}
            activeChips={activeChips}
            onRemoveChip={handleRemoveChip}
            // El estado no es un filtro (son las vistas): limpiar no cambia de vista.
            onClearAll={() => clearUrlFilters(["status"])}
            hasActiveFilters={eventType !== "all" || worksiteId !== "all" || Boolean(condition)}
          >
            <Select value={eventType} onValueChange={(value) => setFilters({ eventType: value === "all" ? null : value })}>
              <SelectTrigger className="w-64" aria-label="Tipo de evento"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Todos los eventos</SelectItem>{Object.entries(INCIDENT_EVENT_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={worksiteId} onValueChange={(value) => setFilters({ worksiteId: value === "all" ? null : value })}>
              <SelectTrigger className="w-52" aria-label="Faena"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Todas las faenas</SelectItem>{worksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>)}</SelectContent>
            </Select>
          </ListingToolbar>
        }
        caption="Incidentes y denuncias"
        columns={COLUMNS}
        rows={rows}
        searchKeys={["code", "legacyCode", "companyName", "worksiteName", "location", "eventTypeLabel"]}
        emptyTitle={sinDatos ? "Aún no hay incidentes canónicos" : "No hay incidentes con estos filtros"}
        emptyDescription={sinDatos ? "Registra aquí los eventos ocurridos en tus faenas: reporte, triage, investigación y CAPA quedan trazados desde el primer registro." : "Ajusta filtros o el buscador superior."}
        emptyAction={sinDatos && canReport ? <Button asChild><Link href="/prevencion/incidentes/reportar">Reportar incidente</Link></Button> : <Button type="button" variant="secondary" onClick={() => clearUrlFilters()}>Ver todos</Button>}
        renderMobileCard={(incident) => {
          return (
            <ResponsiveDataListCard
              title={<Link href={`/prevencion/incidentes/${incident.id}`} transitionTypes={navTransition("avanzar")} className="hover:underline">{incident.code}</Link>}
              description={INCIDENT_EVENT_LABELS[incident.eventType] ?? incident.eventType}
              status={(
                <div className="flex flex-col items-end gap-1">
                  <MetaBadge meta={{ label: `${INCIDENT_STATUS_LABELS[incident.status as IncidentStatus] ?? incident.status}`, variant: incidentStatusBadgeVariant(incident.status) }} />
                  {incident.hasOverdueNotifications && <MetaBadge meta={{ label: "Aviso atrasado", variant: "danger" }} />}
                </div>
              )}
            >
              <ResponsiveDataListField label="Ocurrió">
                {formatDateTime(incident.occurredAt)}
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Gravedad">
                <MetaBadge meta={{ label: `${INCIDENT_SEVERITY_LABELS[incident.actualSeverity] ?? incident.actualSeverity}`, variant: incident.isFatalOrSerious ? "danger" : "default" }} />
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Qué falta">
                <NextActionCell incident={incident} />
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        }}
        renderRow={(incident) => {
          return (
            <TableRow key={incident.id}>
              <TableCell><Link href={`/prevencion/incidentes/${incident.id}`} transitionTypes={navTransition("avanzar")} className="font-mono text-xs font-semibold text-[var(--color-primary-ink)] hover:underline">{incident.code}</Link><p className="mt-1 text-xs text-[var(--color-text-subtle)]">{INCIDENT_EVENT_LABELS[incident.eventType] ?? incident.eventType}</p></TableCell>
              <TableCell><p className="font-medium">{incident.worksiteName}</p><p className="text-xs text-[var(--color-text-subtle)]">{incident.companyName}</p></TableCell>
              <TableCell><p className="tabular-nums">{formatDateTime(incident.occurredAt)}</p><p className="max-w-56 truncate text-xs text-[var(--color-text-subtle)]">{incident.location}</p></TableCell>
              <TableCell><MetaBadge meta={{ label: `${INCIDENT_SEVERITY_LABELS[incident.actualSeverity] ?? incident.actualSeverity}`, variant: incident.isFatalOrSerious ? "danger" : "default" }} /><p className="mt-1 text-xs text-[var(--color-text-subtle)]">Potencial {INCIDENT_SEVERITY_LABELS[incident.potentialSeverity] ?? incident.potentialSeverity}</p></TableCell>
              <TableCell><MetaBadge meta={{ label: `${INCIDENT_STATUS_LABELS[incident.status as IncidentStatus] ?? incident.status}`, variant: incidentStatusBadgeVariant(incident.status) }} />{incident.hasOverdueNotifications && <p className="mt-1 text-xs font-medium text-[var(--color-danger-ink)]">Aviso atrasado</p>}</TableCell>
              <TableCell><NextActionCell incident={incident} /></TableCell>
            </TableRow>
          )
        }}
      />
    </div>
  )
}
