"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import * as React from "react"
import Link from "next/link"
import { DataTable } from "@/components/ui/data-table"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { TableCell, TableRow } from "@/components/ui/table"
import { MetaBadge } from "@/components/states/state-badge"
import { PriorityBadge } from "@/components/ui/priority-badge"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select"
import type { listActionsByProgram } from "@/lib/services/prevention-pdtp"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { PDTP_ACTION_STATUS_LABELS, pdtpActionStatusVariant, pdtpPriorityPresentation } from "@/lib/prevention/pdtp"
import { formatDate, formatDateSafe } from "@/lib/utils"

type ActionRow = Awaited<ReturnType<typeof listActionsByProgram>>[number]

// Orden y rótulos del Anexo 15 ("Seguimiento y Control de Inspecciones /
// Observaciones"): Fecha · AREA · Desviación Detectada · Medidas
// Correctivas · Responsable Mejora · Fecha Ejecución MC · Status.
// Sin la columna N°: `item.n` numera dentro de cada ejecución (casi siempre 1);
// el número que se reconoce es el de la actividad, y va en «Actividad».
const COLUMNS = [
  { key: "fecha", label: "Fecha", width: "w-28" },
  { key: "hallazgo", label: "Hallazgo" },
  { key: "accion", label: "Medidas correctivas" },
  { key: "activity", label: "Actividad" },
  { key: "worksite", label: "Faena" },
  { key: "responsable", label: "Responsable" },
  { key: "plazo", label: "Plazo" },
  { key: "prioridad", label: "Prioridad" },
  { key: "estado", label: "Estado" },
]

export function AccionesTable({ items, activityLabelById, worksiteNameById, worksites, filters, programId }: {
  items: ActionRow[]
  activityLabelById: Record<string, string>
  worksiteNameById: Record<string, string>
  worksites: Array<{ id: string; name: string }>
  filters: { estado?: string; prioridad?: string; worksiteId?: string; soloVencidas: boolean }
  canManage: boolean
  canVerify: boolean
  programId: string
}) {
  useWorksiteFilterPresence()
  const { setFilter, setFilters } = useUrlFilters()

  // Los cuatro criterios se leen en su select: los chips sólo habilitan «Limpiar filtros», que no toca
  // `programa`, `anio` ni la vista guardada de la tabla (`pdtp_*`).
  const activeChips: ActiveFilterChip[] = [
    ["estado", "Estado", filters.estado],
    ["prioridad", "Prioridad", filters.prioridad],
    ["faena", "Faena", filters.worksiteId],
    ["vencidas", "Vencimiento", filters.soloVencidas ? "1" : undefined],
  ].flatMap(([key, label, value]) => (value ? [{ key: key!, label: label!, value, displayValue: value, inBar: true }] : []))

  const rows = items.map((item) => ({
    ...item,
    activity: activityLabelById[item.activityId] ?? item.activityId,
    worksite: worksiteNameById[item.worksiteId] ?? item.worksiteId,
  }))

  const toolbar = (
    <ListingToolbar
      activeChips={activeChips}
      onClearAll={() => setFilters({ estado: null, prioridad: null, faena: null, vencidas: null })}
    >
        <Select value={filters.estado ?? "__all"} onValueChange={(v) => setFilter("estado", v === "__all" ? null : v)}>
          <SelectTrigger aria-label="Filtrar por estado" className="w-44"><SelectValue placeholder="Estado" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all">Todos los estados</SelectItem>
            <SelectItem value="abiertas">Sin completar</SelectItem>
            {Object.entries(PDTP_ACTION_STATUS_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filters.prioridad ?? "__all"} onValueChange={(v) => setFilter("prioridad", v === "__all" ? null : v)}>
          <SelectTrigger aria-label="Filtrar por prioridad" className="w-36"><SelectValue placeholder="Prioridad" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all">Toda prioridad</SelectItem>
            <SelectItem value="alta">Alta</SelectItem>
            <SelectItem value="media">Media</SelectItem>
            <SelectItem value="baja">Baja</SelectItem>
          </SelectContent>
        </Select>

        <Select value={filters.worksiteId ?? "__all"} onValueChange={(v) => setFilter("faena", v === "__all" ? null : v)}>
          <SelectTrigger aria-label="Filtrar por faena" className="w-48"><SelectValue placeholder="Faena" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all">Todas las faenas</SelectItem>
            {worksites.map((w) => (
              <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filters.soloVencidas ? "1" : "0"} onValueChange={(v) => setFilter("vencidas", v === "1" ? "1" : null)}>
          <SelectTrigger aria-label="Filtrar por vencimiento" className="w-52"><SelectValue placeholder="Vencimiento" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="0">Cualquier vencimiento</SelectItem>
            <SelectItem value="1">Solo vencidas</SelectItem>
          </SelectContent>
        </Select>
    </ListingToolbar>
  )

  return (
      <DataTable
        toolbar={toolbar}
        caption="Acciones correctivas PDTP"
        enableColumnToggle
        viewKey="pdtp"
        stickyFirstColumn
        columns={COLUMNS}
        rows={rows}
        searchKeys={["hallazgo", "accion", "responsable", "activity", "worksite"]}
        explainEmptySearch
        emptyTitle="Sin acciones"
        emptyDescription={filters.estado || filters.prioridad || filters.worksiteId || filters.soloVencidas
          ? "No hay acciones correctivas que coincidan con los filtros."
          : "Todavía no hay acciones por hallazgo en este programa. Se agregan desde la verificación de una actividad."}
        renderRow={(item) => {
          return (
            <TableRow key={item.id}>
              <TableCell nowrap className="text-xs text-(--color-text-muted)">
                {formatDateSafe(item.createdAt)}
              </TableCell>
              <TableCell className="min-w-[12rem]">
                <Link
                  href={`/prevencion/pdtp/${programId}/ejecucion/${item.executionId}`}
                  className="font-medium text-(--color-text) hover:underline"
                >
                  {item.hallazgo}
                </Link>
              </TableCell>
              <TableCell title={item.accion} className="min-w-[10rem] max-w-64 text-xs text-(--color-text-muted)">
                <span className="line-clamp-3">{item.accion}</span>
              </TableCell>
              <TableCell title={item.activity} className="min-w-[10rem] text-xs text-(--color-text-muted)"><span className="line-clamp-3">{item.activity}</span></TableCell>
              <TableCell className="text-xs text-(--color-text-muted)">{item.worksite}</TableCell>
              <TableCell>{item.responsable}</TableCell>
              <TableCell nowrap>{formatDate(item.plazo)}</TableCell>
              <TableCell><PriorityBadge {...pdtpPriorityPresentation(item.prioridad)} /></TableCell>
              <TableCell>
                <MetaBadge meta={{ label: `${item.vencida ? "Vencida" : PDTP_ACTION_STATUS_LABELS[item.estado as keyof typeof PDTP_ACTION_STATUS_LABELS] ?? item.estado}`, variant: pdtpActionStatusVariant(item.estado, item.vencida) }} />
              </TableCell>
            </TableRow>
          )
        }}
        /* A-1: un prevencionista revisa las CAPA pendientes en faena, no en
           escritorio. En 390px la tabla de 8 columnas ocultaba plazo, prioridad
           y estado — justo lo que hace falta para priorizar. */
        renderMobileCard={(item) => {
          return (
            <Link
              href={`/prevencion/pdtp/${programId}/ejecucion/${item.executionId}`}
              className="block rounded-[var(--radius-lg)] border border-(--color-border) bg-(--color-surface) p-4 transition-colors duration-(--duration-fast) hover:bg-(--color-primary-tint)"
            >
              <div className="flex items-start justify-between gap-3">
                <p title={item.hallazgo} className="line-clamp-3 min-w-0 flex-1 text-sm font-medium text-(--color-text)">{item.hallazgo}</p>
                <MetaBadge meta={{ label: `${item.vencida ? "Vencida" : PDTP_ACTION_STATUS_LABELS[item.estado as keyof typeof PDTP_ACTION_STATUS_LABELS] ?? item.estado}`, variant: pdtpActionStatusVariant(item.estado, item.vencida) }} />
              </div>
              <p title={item.activity} className="mt-0.5 line-clamp-2 text-xs text-(--color-text-muted)">{item.activity}</p>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                <dt className="text-(--color-text-subtle)">Plazo</dt>
                <dd className="text-right font-mono tabular-nums text-(--color-text)">{formatDate(item.plazo)}</dd>
                <dt className="text-(--color-text-subtle)">Responsable</dt>
                <dd className="truncate text-right text-(--color-text)">{item.responsable}</dd>
                <dt className="text-(--color-text-subtle)">Faena</dt>
                <dd className="truncate text-right text-(--color-text)">{item.worksite}</dd>
              </dl>
              <div className="mt-2">
                <PriorityBadge {...pdtpPriorityPresentation(item.prioridad)} />
              </div>
            </Link>
          )
        }}
      />
  )
}
