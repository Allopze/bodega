"use client"

import { useState } from "react"
import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { OptionSelect } from "@/components/ui/option-select"
import { DataTable } from "@/components/ui/data-table"
import { TableCell, TableCellNum, TableRow } from "@/components/ui/table"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { formatDate, formatCLP } from "@/lib/utils"
import { categories, operators } from "@/lib/fleet/tolls/options"
import type { Filters, Line, summary } from "@/lib/fleet/tolls/report"
import { configureTolls } from "./actions"

const views = [
  ["", "Por faena"],
  ["vehiculos", "Por vehículo"],
  ["concesionarias", "Por concesionaria"],
  ["pasadas", "Pasadas GPS"],
  ["conciliacion", "Conciliación"],
  ["configuracion", "Configuración"],
] as const
const options = (items: readonly string[]) => items.map((value) => ({ label: value, value }))
export function TollFilters({
  filters,
  sites,
  plates,
  manage,
  mode,
}: {
  filters: Filters
  sites: { id: string; name: string }[]
  plates: string[]
  manage: boolean
  mode: string
}) {
  useWorksiteFilterPresence()
  const { setFilter, isPending } = useUrlFilters()
  const select = (
    key: "faena" | "cuenta" | "patente" | "estado",
    empty: string,
    items: { label: string; value: string }[],
  ) => (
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
    <div className="space-y-3" aria-busy={isPending}>
      <nav aria-label="Vistas de peajes" className="flex gap-5 overflow-x-auto border-b">
        {views
          .filter(([key]) => manage || key !== "configuracion")
          .map(([key, title]) => (
            <button
              type="button"
              key={key}
              aria-current={mode === key ? "page" : undefined}
              onClick={() => setFilter("vista", key)}
              className="shrink-0 cursor-pointer border-b-2 border-transparent py-3 text-sm text-muted-foreground aria-[current=page]:border-primary aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
            >
              {title}
            </button>
          ))}
      </nav>
      {mode !== "configuracion" && (
        <div className="flex flex-wrap gap-2">
          {select(
            "faena",
            "Todas las faenas",
            sites.map((s) => ({ label: s.name, value: s.id })),
          )}
          {select(
            "cuenta",
            "Todas las concesionarias",
            Object.entries(operators).map(([value, [label]]) => ({ value, label })),
          )}
          {select("patente", "Todas las patentes", options(plates))}
          {select(
            "estado",
            "Todos los estados",
            options(["Coincide", "Diferencia", "Solo GPS", "Solo concesionaria", "Pendiente"]),
          )}
        </div>
      )}
    </div>
  )
}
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
const empty = {
  emptyTitle: "Sin pasadas para esta selección",
  emptyDescription: "Revisa el período, los filtros y la cobertura de los puntos de cobro.",
  scrollHint: true,
  stickyFirstColumn: true,
  pageSize: 40,
}
export function TollTable({
  showMap,
  mode,
  groups,
  lines,
}: {
  mode: string
  showMap: boolean
  groups: ReturnType<typeof summary>
  lines: Line[]
}) {
  const { setFilter } = useUrlFilters()
  if (mode !== "pasadas" && mode !== "conciliacion")
    return (
      <DataTable
        {...empty}
        caption="Resumen de costos de peajes"
        rows={groups}
        searchKeys={["name"]}
        columns={[
          {
            key: "name",
            label: mode === "vehiculos" ? "Patente" : mode === "concesionarias" ? "Concesionaria" : "Faena",
            sortable: true,
          },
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
      {...empty}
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
          <TableCell className="font-mono">{r.plate}</TableCell>
          <TableCell>
            {formatDate(r.day)}
            <br />
            {r.time || "Sin hora"}
          </TableCell>
          <TableCell>{r.site || "Sin asignar"}</TableCell>
          <TableCell>
            <details>
              <summary className="min-h-11 cursor-pointer py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">{r.point}</summary>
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
              {showMap && r.passageId && (
                <button
                  className="block cursor-pointer underline"
                  type="button"
                  onClick={() => setFilter("cruce", r.passageId)}
                >
                  Ver cruce en mapa
                </button>
              )}
              {r.chargeTime && <p>Hora del cobro · {r.chargeTime}</p>}
              {r.revision && <p>Revisión {r.revision}</p>}
            </details>
          </TableCell>
          <TableCellNum>{clp(r.estimate)}</TableCellNum>
          <TableCellNum>{clp(r.charge)}</TableCellNum>
          <TableCell>
            <span>{r.status}</span>
            <div className="text-xs text-muted-foreground">
              {r.revision ? (r.official ? "Definitivo" : "Preliminar") : r.rule}
            </div>
          </TableCell>
        </TableRow>
      )}
    />
  )
}

function Upload({ catalog, version }: { catalog?: string; version: string }) {
  const [state, action, pending, , done] = useFormAction(configureTolls)
  const kind = catalog ? "catalog" : "batch"
  return (
    <form action={action} className="space-y-3 border-t py-4">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="version" value={version} />
      {catalog && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">Ver catálogo vigente y reglas por punto</summary>
          <p className="text-sm">Orden de importes por categoría · {categories.join(" · ")}</p>
          <pre className="max-h-80 overflow-auto text-xs">{catalog}</pre>
        </details>
      )}
      <Field
        label={catalog ? "Catálogo de puntos y tarifas" : "Lote preliminar de peajes"}
        htmlFor={kind}
        helper={
          catalog
            ? "La publicación reemplaza el catálogo completo y recalcula los cruces disponibles. Verifica ubicaciones y vigencias antes de publicar."
            : "Archivo JSON v2 del extractor. Los cierres definitivos llegan por la integración HTTPS."
        }
        error={!state.ok ? state.message : undefined}
      >
        <Input id={kind} name="file" type="file" accept=".json" required />
      </Field>
      <SubmitButton label={catalog ? "Publicar catálogo" : "Importar cobros"} pending={pending} done={done} />
    </form>
  )
}

export function Settings({
  vehicles,
  today,
  selected,
  version,
  catalog,
}: {
  vehicles: { id: string; plate: string; profiles: { since: string; category: string; payment: string }[] }[]
  today: string
  selected: string
  version: string
  catalog: string
}) {
  const [state, action, pending, , done] = useFormAction(configureTolls)
  const [id, setId] = useState(selected)
  const vehicle = vehicles.find((v) => v.id === id)
  return (
    <div className="max-w-4xl space-y-4">
      <form action={action} className="space-y-3">
        <input name="kind" type="hidden" value="profile" />
        <h2 className="font-semibold">Perfil tarifario del equipo</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Patente" htmlFor="vehicleId">
            <OptionSelect
              id="vehicleId"
              name="vehicleId"
              options={vehicles.map((v) => ({ value: v.id, label: v.plate }))}
              value={id}
              onValueChange={setId}
              placeholder="Selecciona un equipo"
            />
          </Field>
          <Field label="Categoría" htmlFor="category">
            <OptionSelect
              id="category"
              name="category"
              options={options(categories)}
              placeholder="Selecciona la categoría"
            />
          </Field>
          <Field label="Modalidad" htmlFor="payment">
            <OptionSelect
              id="payment"
              name="payment"
              options={options(["TAG", "Manual"])}
              placeholder="Selecciona la modalidad"
            />
          </Field>
          <Field label="Vigente desde" htmlFor="since">
            <Input type="date" name="since" id="since" required defaultValue={today} />
          </Field>
        </div>
        {vehicle && (
          <p className="text-sm">
            {vehicle.profiles
              .map((p) => formatDate(p.since) + " · " + p.category + " · " + p.payment)
              .join(" / ") || "Sin perfil registrado"}
          </p>
        )}
        {!state.ok && state.message && <p role="alert">{state.message}</p>}
        <SubmitButton label="Guardar perfil" pending={pending} done={done} />
      </form>
      <Upload version={version} />
      <Upload version={version} catalog={catalog} />
    </div>
  )
}
