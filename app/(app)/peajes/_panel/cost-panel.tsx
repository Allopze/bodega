"use client"

import * as React from "react"
import Link from "next/link"
import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { DataTable } from "@/components/ui/data-table"
import { RankedList } from "@/components/ui/ranked-list"
import { Table, TableBody, TableCaption, TableCell, TableCellNum, TableFooter, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import type { CostNote } from "@/lib/fleet/tolls/costs"
import {
  groupBy,
  pick,
  plateParts,
  plazasFinding,
  share,
  sitesFinding,
  total,
  vehiclesFinding,
  type CostData,
} from "@/lib/fleet/tolls/cost-view"
import { useScrollEdges } from "@/lib/hooks/use-scroll-edges"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { cn, formatCLP, formatQty, MONTH_NAMES } from "@/lib/utils"
import { DayColumns } from "./day-columns"
import { RoadMap } from "./road-map"

const TOP_PLAZAS = 9
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** La placa del vehículo, como se la ve en la calle: es lo que trae cada cobro. */
function Plate({ plate }: { plate: string }) {
  const parts = plateParts(plate)
  return (
    <span className="inline-flex min-h-7 min-w-[5.5rem] shrink-0 items-center justify-center gap-1 rounded-[var(--radius-xs)] border-2 border-[var(--color-rule)] bg-[var(--color-surface)] px-1.5 text-sm leading-none font-semibold tracking-wide whitespace-nowrap text-[var(--color-text)]">
      {parts ? (
        <>
          {parts[0]}
          <span aria-hidden className="size-1 rounded-full bg-[var(--color-rule)]" />
          {parts[1]}
        </>
      ) : (
        plate
      )}
    </span>
  )
}

function Heading({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <h2 className="font-display text-xl font-semibold tracking-tight text-balance text-[var(--color-text)] md:text-2xl">{children}</h2>
      {sub && <p className="mt-1 text-sm text-[var(--color-text-muted)]">{sub}</p>}
    </div>
  )
}

export function CostPanel({
  data,
  notes,
  initialSite,
  status,
  vehicleLinks,
}: {
  data: CostData
  notes: CostNote[]
  /** Faena pedida en la dirección, si tiene cobros este mes. */
  initialSite: string
  /** Desde cuándo son los datos. */
  status: string
  vehicleLinks: boolean
}) {
  useWorksiteFilterPresence()
  const { setFilter } = useUrlFilters()
  const { attach, style: scrollStyle } = useScrollEdges<HTMLDivElement>()
  const found = data.sites.findIndex((s) => s.id === initialSite)
  const [site, setSite] = React.useState<number | null>(found < 0 ? null : found)
  // Al cambiar de mes la misma faena puede quedar en otra posición, o no tener cobros.
  const [shown, setShown] = React.useState(data)
  if (shown !== data) {
    setShown(data)
    setSite(found < 0 ? null : found)
  }
  const select = (next: number | null) => {
    setSite(next)
    setFilter("faena", next === null ? "" : data.sites[next]!.id)
  }

  const monthName = MONTH_NAMES[Number(data.month.slice(5)) - 1]!
  const year = data.month.slice(0, 4)
  const whole = React.useMemo(() => groupBy(data.rows, () => 0)[0]!, [data])
  const rows = React.useMemo(() => pick(data, site), [data, site])
  const sum = groupBy(rows, () => 0)[0]!
  const vehicles = React.useMemo(() => {
    const plazas = Map.groupBy(rows, (row) => row[1])
    return groupBy(rows, (row) => row[1]).map((slice) => {
      const own = plazas.get(slice.key)!
      const best = groupBy(own, (row) => row[2])[0]!
      const vehicle = data.vehicles[slice.key]!
      return {
        ...slice,
        ...vehicle,
        name: vehicle.code ?? plateParts(vehicle.plate)?.join("-") ?? vehicle.plate,
        sites: groupBy(own, (row) => row[0]).map((g) => data.sites[g.key]!.name).join(", "),
        plaza: data.plazas[best.key]!.name,
        plazaShare: share(best.amount, slice.amount),
      }
    })
  }, [data, rows])
  const plazas = groupBy(rows, (row) => row[2]).filter((slice) => slice.amount > 0)
  const days = React.useMemo(() => {
    const byDay = new Map(groupBy(rows, (row) => row[3]).map((g) => [g.key, g]))
    return Array.from({ length: data.days }, (_, i) => byDay.get(i + 1) ?? { passes: 0, amount: 0 })
  }, [data, rows])
  const siteName = site === null ? null : data.sites[site]!.name
  const plazaLabel = (key: number) => data.plazas[key]!.name
  const plazaDetail = (key: number) => {
    const operator = data.operators[data.plazas[key]!.operator]!
    return operator === plazaLabel(key) ? undefined : operator
  }
  const rest = plazas.slice(TOP_PLAZAS)

  return (
    <div className="space-y-10 pb-8 md:space-y-14">
      <section aria-labelledby="peajes-hallazgo" className="rounded-[var(--radius-xl)] bg-[var(--color-primary)] px-4 py-6 text-white md:px-10 md:py-9">
        <h2 id="peajes-hallazgo" className="font-display text-2xl leading-tight font-bold tracking-tight text-balance md:text-3xl">
          {capitalize(monthName)} costó {formatCLP(whole.amount)} en peajes. {sitesFinding(data)}
        </h2>
        <p className="mt-3 max-w-[80ch] text-sm text-[var(--color-primary-tint)] md:text-base">
          El ancho de cada camino es el dinero que va de la autopista a la faena. Cada vehículo en movimiento representa unas 10 pasadas.
          Elige una faena para seguir su gasto.
        </p>
        <div className="mt-6 md:mt-8">
          {whole.amount > 0 && <RoadMap data={data} site={site} onSelect={select} />}
        </div>
        <p className="mt-2 text-xs text-[var(--color-primary-tint)]">{status}</p>
      </section>

      <div className="space-y-10 md:space-y-14">
        {/* Pegado arriba mientras se baja: todo lo que sigue responde a la faena elegida aquí. */}
        <div className="sticky top-0 z-20 -mx-4 !mb-0 border-b border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-2 md:mx-0 md:px-0">
          <div ref={attach} style={scrollStyle} role="group" aria-label="Faena" className="flex gap-1 overflow-x-auto p-0.5">
            {[null, ...data.sites.keys()].map((key) => (
              <button
                key={key ?? "todas"}
                type="button"
                aria-pressed={site === key}
                onClick={() => select(key)}
                className={cn(
                  "min-h-11 shrink-0 cursor-pointer rounded-[var(--radius)] px-3 text-sm font-medium whitespace-nowrap text-[var(--color-text)] transition-colors sm:min-h-9",
                  "hover:bg-[var(--color-primary-tint)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]",
                  "aria-pressed:bg-[var(--color-primary)] aria-pressed:text-white",
                )}
              >
                {key === null ? "Todas las faenas" : data.sites[key]!.name}
              </button>
            ))}
          </div>
        </div>

        <section aria-labelledby="peajes-cifra" className="grid gap-8 pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:gap-14">
          <div>
            <h2 id="peajes-cifra" className="font-display text-xl font-semibold tracking-tight text-[var(--color-text)] md:text-2xl">
              {siteName ? `${siteName} gastó` : data.sites.length === 1 ? `${data.sites[0]!.name} gastó` : "Todas las faenas gastaron"}
            </h2>
            <p className="font-display mt-1 text-3xl leading-none font-bold tracking-tight text-[var(--color-primary)] tabular-nums">{formatCLP(sum.amount)}</p>
            <p className="mt-2 text-sm text-[var(--color-text-muted)]">
              {siteName ? `${share(sum.amount, whole.amount)} del gasto de ${monthName} de ${year}` : `en ${monthName} de ${year}`}
            </p>
            <dl className="mt-6 text-base">
              {[
                ["Pasadas", formatQty(sum.passes)],
                ["Vehículos con pasadas", formatQty(vehicles.length)],
                ["Promedio por vehículo", formatCLP(Math.round(sum.amount / vehicles.length))],
                ["Promedio por pasada", formatCLP(Math.round(sum.amount / sum.passes))],
              ].map(([term, value]) => (
                <div key={term} className="flex justify-between gap-4 border-t border-[var(--color-border-strong)] py-2">
                  <dt className="text-[var(--color-text-muted)]">{term}</dt>
                  <dd className="font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <DayColumns month={data.month} monthName={monthName} days={days} />
        </section>

        <section className="space-y-4">
          <Heading sub={siteName ? `Vehículos de ${siteName} con pasadas en ${monthName}.` : `Vehículos con pasadas en ${monthName}, de mayor a menor gasto.`}>
            {vehiclesFinding(vehicles, (key) => vehicles.find((v) => v.key === key)!.name)}
          </Heading>
          <DataTable
            key={site ?? "todas"}
            caption="Gasto en peajes por vehículo"
            rows={vehicles}
            searchKeys={["plate", "code", "detail", "sites", "plaza"]}
            getRowKey={(row) => String(row.key)}
            pageSize={10}
            hideDensityToggle
            scrollHint
            explainEmptySearch
            columns={[
              { key: "name", label: "Vehículo", sortable: true },
              { key: "passes", label: "Pasadas", numeric: true, sortable: true },
              { key: "plaza", label: "Plaza con más gasto", sortable: true },
              { key: "amount", label: "Gasto", sortable: true, width: "w-[38%]" },
            ]}
            renderRow={(row) => (
              <TableRow key={row.key}>
                <TableCell>
                  <span className="flex items-center gap-3">
                    <Plate plate={row.plate} />
                    <span className="min-w-0">
                      <VehicleIdentity
                        code={row.code ?? (row.id ? null : "Sin registro")}
                        plate={row.code || !row.id ? null : row.plate}
                        type={row.detail}
                        href={vehicleLinks && row.id ? `/flota/${row.id}` : null}
                      />
                      {site === null && <span className="block text-xs text-[var(--color-text-muted)]">{row.sites}</span>}
                    </span>
                  </span>
                </TableCell>
                <TableCellNum>{formatQty(row.passes)}</TableCellNum>
                <TableCell nowrap>{row.amount > 0 ? `${row.plaza}, ${row.plazaShare}` : row.plaza}</TableCell>
                <TableCell>
                  <span className="flex min-w-56 items-center gap-2.5">
                    <span aria-hidden className="h-4 min-w-0.5 rounded-r-[var(--radius-xs)] bg-[var(--color-chart-1)]" style={{ width: `calc((100% - 6.5rem) * ${vehicles[0]!.amount ? row.amount / vehicles[0]!.amount : 0})` }} />
                    <span className="font-semibold tabular-nums">{formatCLP(row.amount)}</span>
                  </span>
                </TableCell>
              </TableRow>
            )}
          />
        </section>

        {plazas.length > 0 && (
          <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:gap-14">
            <Heading sub="Con los dos sentidos sumados.">{plazasFinding(plazas, plazaLabel)}</Heading>
            <RankedList
              ariaLabel="Gasto por plaza de peaje"
              format="clp"
              order="input"
              limit={TOP_PLAZAS + 1}
              items={[
                ...plazas.slice(0, TOP_PLAZAS).map((slice) => ({ key: String(slice.key), label: plazaLabel(slice.key), detail: plazaDetail(slice.key), value: slice.amount })),
                ...(rest.length ? [{ key: "otras", label: rest.length === 1 ? "Otra plaza" : `Otras ${rest.length} plazas`, value: total(rest) }] : []),
              ]}
            />
          </section>
        )}

        {data.sites.length > 1 && <SiteMatrix data={data} site={site} />}
      </div>

      <section aria-labelledby="peajes-antes" className="rounded-[var(--radius-xl)] bg-[var(--color-rule)] px-4 py-7 text-white md:px-10 md:py-9">
        <h2 id="peajes-antes" className="font-display text-xl font-semibold tracking-tight md:text-2xl">Antes de usar estas cifras</h2>
        <ul className="mt-6 grid gap-x-14 gap-y-6 md:grid-cols-2">
          {notes.map((note) => (
            <li key={note.title}>
              <h3 className="font-semibold text-[var(--color-accent)]">{note.title}</h3>
              <p className="mt-1 max-w-[62ch] text-sm text-white/85">
                {note.body}
                {note.href && (
                  <>
                    {" "}
                    <Link href={note.href} className="font-semibold text-white underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]">
                      {note.action}
                    </Link>
                  </>
                )}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function SiteMatrix({ data, site }: { data: CostData; site: number | null }) {
  const cells = new Map(groupBy(data.rows, (row) => row[0] * data.operators.length + data.plazas[row[2]]!.operator).map((g) => [g.key, g.amount]))
  const bySite = new Map(groupBy(data.rows, (row) => row[0]).map((g) => [g.key, g.amount]))
  const byOperator = new Map(groupBy(data.rows, (row) => data.plazas[row[2]]!.operator).map((g) => [g.key, g.amount]))
  const operators = data.operators.flatMap((name, key) => (byOperator.get(key) ? [{ name, key }] : []))
  const whole = [...bySite.values()].reduce((a, b) => a + b, 0)
  const money = (amount: number) => (amount ? formatCLP(amount) : <span className="text-[var(--color-text-faint)]">$0</span>)
  return (
    <section className="space-y-4">
      <Heading>Gasto de cada faena por autopista</Heading>
      <TableRoot scrollHint data-sticky-col="true">
        <Table>
          <TableCaption className="sr-only">Gasto de cada faena por autopista</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 z-10">Faena</TableHead>
              {operators.map(({ name, key }) => (
                <TableHead key={key} className="text-right">{name}</TableHead>
              ))}
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Parte</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.sites.map(({ id, name }, key) => (
              <TableRow key={id} data-selected={site === key || undefined}>
                <TableCell nowrap className={cn("sticky left-0 z-10 font-medium", site === key && "!bg-[var(--color-primary-tint)]")}>{name}</TableCell>
                {operators.map((operator) => (
                  <TableCellNum key={operator.key}>{money(cells.get(key * data.operators.length + operator.key) ?? 0)}</TableCellNum>
                ))}
                <TableCellNum className="font-semibold">{money(bySite.get(key) ?? 0)}</TableCellNum>
                <TableCellNum>{share(bySite.get(key) ?? 0, whole)}</TableCellNum>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="sticky left-0 z-10 bg-[var(--color-surface)] font-semibold">Total</TableCell>
              {operators.map(({ key }) => (
                <TableCellNum key={key} className="font-semibold">{formatCLP(byOperator.get(key) ?? 0)}</TableCellNum>
              ))}
              <TableCellNum className="font-semibold">{formatCLP(whole)}</TableCellNum>
              <TableCellNum className="font-semibold">100%</TableCellNum>
            </TableRow>
          </TableFooter>
        </Table>
      </TableRoot>
    </section>
  )
}
