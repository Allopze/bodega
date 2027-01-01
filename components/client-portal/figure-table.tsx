"use client"

import { vehicleIdentityParts, VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { cardSurface } from "@/components/ui/card"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { TableCell, TableRow } from "@/components/ui/table"
import type { EquipmentUsage, WorksiteAvailability } from "@/lib/client-portal/operation-view"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import type { WorksitePeople, WorksiteSafety } from "@/lib/services/client-portal/worksite-figures"
import { cn, countOf, formatQty } from "@/lib/utils"

/** Las tablas de cifras del portal: una fila por faena o por equipo, y en el teléfono una tarjeta con lo mismo. */

interface Figure<T> {
  key: string
  label: string
  /** Para ordenar; nulo = sin dato. Sin él, la columna no se ordena. */
  sort?: (row: T) => number | null
  value: (row: T) => string | null
  /** Qué dice cuando no hay dato. */
  none: string
  detail?: (row: T) => string | null
}

function FigureValue<T>({ figure, row }: { figure: Figure<T>; row: T }) {
  const value = figure.value(row)
  const detail = value === null ? null : figure.detail?.(row)
  return (
    <>
      <span className={cn("block text-sm tabular-nums", value === null ? "text-[var(--color-text-subtle)]" : "text-[var(--color-text)]")}>{value ?? figure.none}</span>
      {detail && <span className="block text-xs text-[var(--color-text-muted)]">{detail}</span>}
    </>
  )
}

function FigureTable<T extends { id: string; name: string }>({ caption, nameLabel, rows, figures, identity, emptyTitle, pageSize }: {
  caption: string
  nameLabel: string
  rows: T[]
  figures: Figure<T>[]
  identity?: { cell: (row: T) => React.ReactNode; card: (row: T) => React.ReactNode }
  emptyTitle: string
  pageSize?: number
}) {
  const columns: ColumnDef<T>[] = [
    { key: "name", label: nameLabel, sortable: true },
    ...figures.map((figure): ColumnDef<T> => ({ key: figure.key, label: figure.label, sortable: figure.sort !== undefined, sortValue: figure.sort })),
  ]
  return (
    <DataTable
      caption={caption}
      columns={columns}
      rows={rows}
      searchKeys={["name"]}
      getRowKey={(row) => row.id}
      pageSize={pageSize}
      hideDensityToggle
      explainEmptySearch
      emptyTitle={emptyTitle}
      renderRow={(row) => (
        <TableRow key={row.id}>
          <TableCell>{identity ? identity.cell(row) : <span className="text-sm font-medium text-[var(--color-text)]">{row.name}</span>}</TableCell>
          {figures.map((figure) => <TableCell key={figure.key}><FigureValue figure={figure} row={row} /></TableCell>)}
        </TableRow>
      )}
      renderMobileCard={(row) => (
        <div key={row.id} className={cn(cardSurface(), "space-y-3 p-4")}>
          {identity ? identity.card(row) : <p className="font-medium text-[var(--color-text)]">{row.name}</p>}
          <dl className="grid grid-cols-2 gap-3">
            {figures.map((figure) => (
              <div key={figure.key}>
                <dt className="text-xs text-[var(--color-text-muted)]">{figure.label}</dt>
                <dd><FigureValue figure={figure} row={row} /></dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    />
  )
}

/** Mes o año de la sección, en la URL. El de partida no se escribe. */
export function PeriodSelect({ param, label, value, fallback, options }: {
  param: string
  label: string
  value: string
  fallback: string
  options: Array<{ value: string; label: string }>
}) {
  const { setFilter } = useUrlFilters()
  return (
    <Field label={label} htmlFor={`portal-${param}`} className="w-full sm:w-56">
      <OptionSelect id={`portal-${param}`} value={value} onValueChange={(next) => setFilter(param, next === fallback ? null : next)} options={options} />
    </Field>
  )
}

const oneDecimal = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 1 })
const whole = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 0 })

export function AvailabilityTable({ rows }: { rows: WorksiteAvailability[] }) {
  return (
    <FigureTable
      caption="Disponibilidad por faena" nameLabel="Faena" emptyTitle="Ese mes no hubo equipos asignados"
      rows={rows.map((row) => ({ ...row, id: row.worksiteName, name: row.worksiteName }))}
      figures={[
        { key: "percent", label: "Disponibilidad", sort: (row) => row.percent, value: (row) => (row.percent === null ? null : `${oneDecimal(row.percent)} %`), none: "Sin información", detail: (row) => (row.partial ? "Con parte del mes sin registro" : null) },
        { key: "stoppedDays", label: "Días detenidos", sort: (row) => row.stoppedDays, value: (row) => (row.percent === null ? null : oneDecimal(row.stoppedDays)), none: "Sin información", detail: () => "Suma de todos los equipos" },
        { key: "equipment", label: "Equipos", sort: (row) => row.equipment, value: (row) => whole(row.equipment), none: "0" },
      ]}
    />
  )
}

export function UsageTable({ rows }: { rows: EquipmentUsage[] }) {
  const parts = (row: EquipmentUsage) => ({ code: row.code, plate: row.plate, type: row.typeName })
  return (
    <FigureTable
      caption="Uso de cada equipo" nameLabel="Equipo" emptyTitle="Ese mes no hubo equipos asignados" pageSize={50}
      rows={rows.map((row) => ({ ...row, name: [row.code, row.plate, row.typeName, row.worksiteName].filter(Boolean).join(" ") }))}
      identity={{
        cell: (row) => <VehicleIdentity {...parts(row)} />,
        card: (row) => {
          const { primary, secondary } = vehicleIdentityParts(parts(row))
          return <div><p className="font-mono text-sm font-medium text-[var(--color-text)]">{primary}</p><p className="text-xs text-[var(--color-text-muted)]">{secondary}</p></div>
        },
      }}
      figures={[
        { key: "worksite", label: "Faena", value: (row) => row.worksiteName, none: "" },
        { key: "km", label: "Kilómetros", sort: (row) => row.km, value: (row) => (row.km === null ? null : `${whole(row.km)} km`), none: "Sin medición" },
        { key: "hours", label: "Horas de motor", sort: (row) => row.hours, value: (row) => (row.hours === null ? null : `${whole(row.hours)} h`), none: "Sin medición" },
      ]}
    />
  )
}

const REVIEW = "En revisión"

export function SafetyTable({ rows }: { rows: WorksiteSafety[] }) {
  const [first] = rows
  type Row = WorksiteSafety & { id: string; name: string }
  const rate = (key: "accidentability" | "frequency" | "severity", label: string): Figure<Row> => ({
    key, label, sort: (row) => row.accidents?.rates?.[key] ?? null, none: REVIEW,
    value: (row) => (row.accidents?.rates ? oneDecimal(row.accidents.rates[key]) : null),
  })
  const figures: Figure<Row>[] = [
    ...(first?.accidents ? [
      { key: "accidents", label: "Accidentes con tiempo perdido", sort: (row: Row) => row.accidents?.confirmed?.accidents ?? null, value: (row: Row) => (row.accidents?.confirmed ? whole(row.accidents.confirmed.accidents) : null), none: REVIEW },
      { key: "lostDays", label: "Días perdidos", sort: (row: Row) => row.accidents?.confirmed?.lostDays ?? null, value: (row: Row) => (row.accidents?.confirmed ? whole(row.accidents.confirmed.lostDays) : null), none: REVIEW },
      rate("accidentability", "Accidentabilidad"), rate("frequency", "Frecuencia"), rate("severity", "Gravedad"),
    ] : []),
    ...(first?.trainings ? [{
      key: "trainings", label: "Capacitaciones", sort: (row: Row) => row.trainings?.sessions ?? null, value: (row: Row) => (row.trainings ? whole(row.trainings.sessions) : null), none: "0",
      detail: (row: Row) => (row.trainings?.attendances ? countOf(row.trainings.attendances, "asistencia") : null),
    }] : []),
    ...(first && first.inspections !== null ? [{ key: "inspections", label: "Inspecciones", sort: (row: Row) => row.inspections, value: (row: Row) => (row.inspections === null ? null : whole(row.inspections)), none: "0" }] : []),
  ]
  return <FigureTable caption="Seguridad por faena" nameLabel="Faena" emptyTitle="No hay cifras que mostrar" figures={figures} rows={rows.map((row) => ({ ...row, id: row.worksiteId, name: row.worksiteName }))} />
}

export function PeopleFiguresTable({ rows }: { rows: WorksitePeople[] }) {
  const [first] = rows
  type Row = WorksitePeople & { id: string; name: string }
  const figures: Figure<Row>[] = [
    ...(first && first.headcount !== null ? [{ key: "headcount", label: "Personas en la faena", sort: (row: Row) => row.headcount, value: (row: Row) => whole(row.headcount ?? 0), none: "0" }] : []),
    ...(first?.licenses ? [{
      key: "licenses", label: "Licencias de conducir al día",
      sort: (row: Row) => row.licenses && row.licenses.valid + row.licenses.expiring,
      value: (row: Row) => {
        const { valid, expiring, pending } = row.licenses!
        return valid + expiring + pending === 0 ? null : `${valid + expiring} de ${valid + expiring + pending}`
      },
      none: "Sin conductores registrados",
      detail: (row: Row) => [
        row.licenses!.expiring > 0 && `${row.licenses!.expiring} por vencer`, row.licenses!.pending > 0 && countOf(row.licenses!.pending, "pendiente"),
      ].filter(Boolean).join(", ") || null,
    }] : []),
    ...(first?.course ? [{
      key: "course", label: "Con el curso de prevención vigente", sort: (row: Row) => row.course?.valid ?? null,
      value: (row: Row) => (row.course?.total ? `${row.course.valid} de ${row.course.total}` : null), none: "Sin personas",
    }] : []),
  ]
  return <FigureTable caption="Personal por faena" nameLabel="Faena" emptyTitle="No hay cifras que mostrar" figures={figures} rows={rows.map((row) => ({ ...row, id: row.worksiteId, name: row.worksiteName }))} />
}
