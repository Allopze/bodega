"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/ui/data-table"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { OptionSelect } from "@/components/ui/option-select"
import { TableCell, TableCellNum, TableRow } from "@/components/ui/table"
import { plateParts, plazaName } from "@/lib/fleet/tolls/cost-view"
import { operators } from "@/lib/fleet/tolls/options"
import type { Filters, Line, summary } from "@/lib/fleet/tolls/report"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { formatCLP, formatDate } from "@/lib/utils"

const STATUSES = ["Coincide", "Diferencia", "Solo GPS", "Solo concesionaria", "Pendiente"]
const options = (items: readonly string[]) => items.map((value) => ({ label: value, value }))

export function TollFilters({ filters, sites, plates }: { filters: Filters; sites: { id: string; name: string }[]; plates: string[] }) {
  useWorksiteFilterPresence()
  const { setFilter, isPending } = useUrlFilters()
  const select = (key: "faena" | "cuenta" | "patente" | "estado", empty: string, items: { label: string; value: string }[]) => (
    <OptionSelect
      className="w-full sm:w-48"
      aria-label={empty}
      emptyLabel={empty}
      options={items}
      value={filters[key]}
      onValueChange={(v) => setFilter(key, v)}
    />
  )
  return (
    <div aria-busy={isPending}>
      <ListingToolbar>
        {select("faena", "Todas las faenas", sites.map((s) => ({ label: s.name, value: s.id })))}
        {select("cuenta", "Todas las concesionarias", Object.entries(operators).map(([value, [label]]) => ({ value, label })))}
        {select("patente", "Todas las patentes", options(plates))}
        {select("estado", "Todos los estados", options(STATUSES))}
      </ListingToolbar>
    </div>
  )
}

/** Las tarifas del MOP traen centavos; los cobros, no. */
function clp(n: number | null) {
  return n === null
    ? "—"
    : Number.isInteger(n)
      ? formatCLP(n)
      : "$" + new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
}
const amounts = [
  { key: "estimate", label: "Estimado GPS" },
  { key: "charge", label: "Cobros recibidos" },
].map((c) => ({ ...c, numeric: true, sortable: true }))
const shared = {
  emptyTitle: "Sin pasadas para esta selección",
  emptyDescription: "Revisa el período, los filtros y la cobertura de los puntos de cobro.",
  scrollHint: true,
  stickyFirstColumn: true,
  explainEmptySearch: true,
  pageSize: 40,
}
const GROUP_LABELS = { faenas: "Faena", vehiculos: "Patente", concesionarias: "Concesionaria" }

export function TollTable({
  showMap,
  grouped,
  groups,
  lines,
  filtersBar,
}: {
  grouped: keyof typeof GROUP_LABELS | null
  showMap: boolean
  groups: ReturnType<typeof summary>
  lines: Line[]
  /** La barra de filtros: va en la tabla para compartir fila con sus controles. */
  filtersBar: React.ReactNode
}) {
  const { setFilter } = useUrlFilters()
  if (grouped)
    return (
      <DataTable
        {...shared}
        toolbar={filtersBar}
        caption="Resumen de peajes conciliados"
        rows={groups}
        searchKeys={["name"]}
        getRowKey={(r) => r.name}
        columns={[
          { key: "name", label: GROUP_LABELS[grouped], sortable: true },
          { key: "passes", label: "Pasadas GPS", numeric: true, sortable: true },
          ...amounts,
          { key: "difference", label: "Diferencia conciliada", numeric: true, sortable: true },
          { key: "pending", label: "Pendientes", numeric: true, sortable: true },
        ]}
        renderRow={(r) => (
          <TableRow key={r.name}>
            <TableCell className="font-medium">{r.name}</TableCell>
            <TableCellNum>{r.passes}</TableCellNum>
            <TableCellNum>{clp(r.estimate)}</TableCellNum>
            <TableCellNum>{clp(r.charge)}</TableCellNum>
            <TableCellNum>{clp(r.difference)}</TableCellNum>
            <TableCellNum>{r.pending}</TableCellNum>
          </TableRow>
        )}
      />
    )
  return (
    <DataTable
      {...shared}
      toolbar={filtersBar}
      caption="Detalle de pasadas y cobros"
      rows={lines}
      searchKeys={["plate", "point", "site", "operator", "status"]}
      columns={[
        { key: "plate", label: "Patente", sortable: true },
        { key: "day", label: "Fecha y hora", sortable: true },
        { key: "site", label: "Faena", sortable: true },
        { key: "point", label: "Punto de cobro", sortable: true },
        ...amounts,
        { key: "status", label: "Estado", sortable: true },
      ]}
      renderRow={(r, i) => (
        <TableRow key={i}>
          <TableCell nowrap className="font-mono">{r.plate}</TableCell>
          <TableCell nowrap>
            {formatDate(r.day)}
            <span className="block text-xs text-[var(--color-text-muted)]">{r.time || "Sin hora"}</span>
          </TableCell>
          <TableCell>{r.site || "Sin faena"}</TableCell>
          <TableCell>
            <details>
              <summary className="min-h-11 cursor-pointer py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
                {plazaName(r.point)}
              </summary>
              {plazaName(r.point) !== r.point && <p>En el cobro: {r.point}</p>}
              <p>
                {r.operator} · {r.direction || "Sin sentido informado"}
              </p>
              {r.provider && (
                <p>
                  {r.provider} · Confianza {r.confidence.toLowerCase()} · {r.category || "Sin categoría"}
                </p>
              )}
              {r.source && (
                <a href={r.source} className="underline" target="_blank" rel="noreferrer">
                  Fuente · {r.rule}
                </a>
              )}
              {r.chargeTime && <p>Hora del cobro · {r.chargeTime}</p>}
              {r.misreadPlate && <p>La concesionaria leyó mal la patente: cobró {plateParts(r.misreadPlate)?.join("-") ?? r.misreadPlate}</p>}
              {r.billedCategory && <p>Cobrado como {r.billedCategory.toLowerCase()}</p>}
              {r.revision && <p>Revisión {r.revision}</p>}
              {showMap && r.passageId && (
                <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setFilter("cruce", r.passageId)}>
                  Ver el cruce en el mapa
                </Button>
              )}
            </details>
          </TableCell>
          <TableCellNum>{clp(r.estimate)}</TableCellNum>
          <TableCellNum>{clp(r.charge)}</TableCellNum>
          <TableCell nowrap>
            {r.status === "Diferencia" ? <Badge variant="warning">Diferencia</Badge> : r.status === "Pendiente" ? <Badge variant="signal">Pendiente</Badge> : r.status}
            <span className="block text-xs text-[var(--color-text-muted)]">{r.revision ? (r.official ? "Definitivo" : "Preliminar") : r.rule}</span>
          </TableCell>
        </TableRow>
      )}
    />
  )
}
