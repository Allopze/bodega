import type { ReactNode } from "react"
import Link from "next/link"
import { navTransition } from "@/lib/navigation/transition-types"
import { CaretDown, CaretUp, CaretUpDown, Warning } from "@phosphor-icons/react/dist/ssr"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { Button } from "@/components/ui/button"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { executorText, formatReading, plural, recordKindText } from "@/lib/mantencion/format"
import type { RecordListRow } from "@/lib/services/mantencion/records-query"
import { RECORD_ALERT_ACTION, RECORD_ALERT_LABEL, RECORD_ROW_ALERTS, recordDetailHref, type RecordSortKey, type SortDirection } from "@/lib/services/mantencion/records-filters"
import { formatDate } from "@/lib/utils"
import { RecordStatusBadges } from "../shared/record-badges"
import { RecordOwnNote, RecordSelectCheckbox } from "./record-selection"

interface SortableColumn {
  key: RecordSortKey
  label: string
}

const SORTABLE: Record<string, SortableColumn> = {
  folio: { key: "folio", label: "Folio" },
  fecha: { key: "fecha", label: "Fecha" },
  faena: { key: "faena", label: "Faena" },
  equipo: { key: "equipo", label: "Equipo" },
  lectura: { key: "lectura", label: "Lectura" },
  alerta: { key: "alerta", label: "Alerta" },
}

/** Lo que pide atención va en tono de señal (nunca rojo: el rojo es de lo anulado); lo resuelto, apagado. */
const ATTENTION = "font-medium text-[var(--color-signal-ink)]"
const QUIET = "text-[var(--color-text-muted)]"

/** Lo que de otra faena se lee, sin acciones (UI-REG-7). */
const READ_ONLY_NOTE = "De otra faena: sólo lectura"

/** Las alertas de un registro vigente, con el rótulo del filtro «Alerta». Un anulado ya no pide revisión: no alerta. */
export function recordAlertLabels(row: Pick<RecordListRow, "status" | "alerts">): string[] {
  if (row.status === "anulado") return []
  return RECORD_ROW_ALERTS.filter(([key]) => row.alerts[key]).map(([, filter]) => RECORD_ALERT_LABEL[filter])
}

/**
 * La columna «Alerta»: lo que hay que mirar antes de dar el registro por revisado, en el naranja de lo pendiente, con
 * ícono y texto (nunca sólo color). Sin alertas la celda queda en blanco: así lo que sí alerta salta a la vista.
 * Dice la acción que la resuelve (TB3); el estado de la alerta queda en el `title` y en el nombre accesible.
 */
export function RecordAlertCell({ row }: { row: Pick<RecordListRow, "status" | "alerts"> }) {
  if (row.status === "anulado") return <span className="sr-only">Sin alertas</span>
  const tags = RECORD_ROW_ALERTS.filter(([key]) => row.alerts[key]).map(([, filter]) => ({ state: RECORD_ALERT_LABEL[filter], action: RECORD_ALERT_ACTION[filter] }))
  if (tags.length === 0) return <span className="sr-only">Sin alertas</span>
  return (
    <span className="flex items-start gap-1.5 text-sm font-medium text-[var(--color-signal-ink)]">
      <Warning size={14} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
      <span className="flex flex-col gap-0.5">
        {tags.map((tag) => (
          <span key={tag.state} title={tag.state}>
            {tag.action}
            <span className="sr-only">: {tag.state}</span>
          </span>
        ))}
      </span>
    </span>
  )
}

/**
 * Estado de un registro en lo mínimo que decide qué hacer con él: UNA línea
 * principal —cómo salió el trabajo— y, como mucho, una secundaria con lo que
 * requiere atención o ya se resolvió (sin actualizar, observado —con respuesta
 * o esperando al mecánico—, revisado). Las alertas tienen su propia columna
 * («Alerta», `RecordAlertCell`): aquí competían con «Fuera de taller». La revisión
 * «Pendiente» no se pinta: es lo normal y las pestañas ya cuentan lo que falta.
 *
 * La línea principal dice el resultado del trabajo, nunca el estado de la OT
 * («Cerrada» y «Por recibir» son del ciclo de la orden, UI-REG-24): una correctiva
 * que ya no está en taller dice «Fuera de taller». Una correctiva hecha con una OT que
 * sigue «En taller» dice «En taller · OT-…»: el taller lo retiene la orden y el registro no
 * lo dice (F63, D30); sin eso, la columna decía «Fuera de taller» con el equipo en taller.
 */
export function RecordState({ row }: { row: RecordListRow }) {
  if (row.status === "anulado") {
    return (
      <div className="flex flex-col items-start gap-1">
        {/* El mismo «Anulado» que el detalle y la OT: un solo tono (SIM-TRV-4). */}
        <RecordStatusBadges status={row.status} review={row.review} />
        <span className={`text-xs ${QUIET}`}>No cuenta en el Panel</span>
      </div>
    )
  }

  let primary: ReactNode
  if (row.kind === "P") {
    primary = row.notDoneCount > 0
      ? <span className={ATTENTION}>{plural(row.notDoneCount, "ítem no realizado", "ítems no realizados")}</span>
      : <span className={QUIET}>Completa</span>
  } else if (row.workshop) {
    const days = row.workshop.daysStopped
    primary = <span className={ATTENTION}>En taller · {days ? plural(days, "día", "días") : "desde hoy"}</span>
  } else if (row.workOrder?.inWorkshop) {
    primary = <span className={ATTENTION}>En taller · {row.workOrder.folio}</span>
  } else {
    primary = <span className={QUIET}>Fuera de taller</span>
  }

  const notes: ReactNode[] = []
  if (row.workshop?.stale) notes.push(<span key="stale" className={ATTENTION}>Sin actualizar</span>)
  if (row.review === "observado") {
    // Dice de quién es el turno: con respuesta es de jefatura (revisar) y va en señal; sin ella es del mecánico y no
    // pide nada a quien mira la lista.
    notes.push(<span key="review" className={row.lastObservationAnswered ? ATTENTION : QUIET}>Observado · {row.lastObservationAnswered ? "con respuesta" : "espera al mecánico"}</span>)
  }
  if (row.review === "revisado") notes.push(<span key="review" className="font-medium text-[var(--color-success-ink)]">Revisado</span>)

  return (
    <div className="flex flex-col gap-0.5">
      <span>{primary}</span>
      {notes.length > 0 && (
        <span className={`text-xs ${QUIET}`}>
          {notes.map((note, index) => (
            <span key={index}>{index > 0 && " · "}{note}</span>
          ))}
        </span>
      )}
    </div>
  )
}

function ExecutorLine({ row }: { row: RecordListRow }) {
  if (row.executorKind === "yo") return null
  return (
    <div className="text-xs text-[var(--color-text-muted)]">
      {executorText({ executorKind: row.executorKind, registeredByName: row.registeredByName, executorName: row.executorName })}
    </div>
  )
}

/** El equipo como en Equipos y en la OT: código primero, tipo y patente debajo (UI-TRV-2). */
function equipmentIdentity(row: RecordListRow) {
  const { equipment } = row
  return (
    <VehicleIdentity
      code={equipment.code}
      plate={equipment.noPlate ? "Sin patente" : equipment.plate}
      type={equipment.type}
    />
  )
}

/**
 * Lista de «Registros». Es un componente de servidor. En escritorio, una tabla
 * cuyos encabezados ordenables son enlaces que cambian `orden`/`dir` en la URL
 * (`replace`, sin mover el scroll) —el orden lo resuelve la base, igual que la
 * paginación—. Bajo `md`, la misma lista como tarjetas con una acción de 44 px:
 * una tabla de ocho columnas en 390 px sólo dejaba ver Folio, Fecha y Faena.
 * Ambas quedan en el DOM (ver «Locators in this repository» de AGENTS.md).
 *
 * Con `selectable` (quien puede revisar), cada registro que admite revisión lleva una casilla
 * —columna en la tabla, esquina de la tarjeta—: la selección vive en `RecordSelectionProvider`,
 * que envuelve la lista, y las dos casillas de una misma fila marcan lo mismo. Lo de otra faena
 * se lee con «De otra faena: sólo lectura» y sin casilla; lo propio, con «Lo registraste tú» (`RecordOwnNote`).
 *
 * Cada enlace al detalle lleva `?lista=` con los filtros y el orden de la lista,
 * para que el detalle ofrezca anterior y siguiente dentro de ella.
 */
export function RecordsTable({
  rows,
  sort,
  dir,
  sortHref,
  listQuery,
  selectable = false,
}: {
  rows: RecordListRow[]
  sort: RecordSortKey
  dir: SortDirection
  /** URL de la misma lista ordenada por esa columna (alterna el sentido si ya estaba activa). */
  sortHref: (key: RecordSortKey) => string
  /** Los filtros y el orden de la lista, para que el detalle sepa de dónde se llegó. */
  listQuery: string
  /** Dibuja las casillas para elegir registros (requiere `RecordSelectionProvider` sobre la lista). */
  selectable?: boolean
}) {
  const header = (column: SortableColumn) => {
    const active = sort === column.key
    const Icon = !active ? CaretUpDown : dir === "asc" ? CaretUp : CaretDown
    return (
      <TableHead key={column.key} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}>
        <Link href={sortHref(column.key)} replace scroll={false} className="inline-flex items-center gap-1 hover:text-[var(--color-text)]">
          {column.label}
          <Icon size={12} aria-hidden weight={active ? "bold" : "regular"} />
          <span className="sr-only">{active ? `, orden ${dir === "asc" ? "ascendente" : "descendente"}` : ", ordenar"}</span>
        </Link>
      </TableHead>
    )
  }

  return (
    <>
      <ul aria-label="Registros de mantención como tarjetas" className="grid gap-3 md:hidden">
        {rows.map((row) => {
          const folio = row.folio ?? "Sin folio"
          return (
            <li key={row.id}>
              <ResponsiveDataListCard
                headingLevel={2}
                title={<span className="font-mono text-sm font-semibold">{folio}</span>}
                // La casilla dibuja 16 px, pero su `<label>` mide 44 × 44 para elegirla con el pulgar; el margen negativo
                // lo compensa para que la tarjeta no crezca.
                status={selectable ? <span className="-m-3.5 flex [&>label]:size-11 [&>label]:justify-center"><RecordSelectCheckbox row={row} folio={folio} /></span> : undefined}
                description={(
                  <>
                    <span className="whitespace-nowrap font-mono tabular-nums">{formatDate(row.workDate)}</span> · {row.worksiteName}
                    {!row.canAct && <span className={`block text-xs ${QUIET}`}>{READ_ONLY_NOTE}</span>}
                    <RecordOwnNote row={row} />
                  </>
                )}
                actions={(
                  <Button asChild variant="secondary" size="sm" className="w-full">
                    <Link href={recordDetailHref(row.id, listQuery)} transitionTypes={navTransition("avanzar")} aria-label={`Ver el registro ${folio}`}>Ver el registro</Link>
                  </Button>
                )}
              >
                {recordAlertLabels(row).length > 0 && (
                  <ResponsiveDataListField label="Alerta" className="col-span-2"><RecordAlertCell row={row} /></ResponsiveDataListField>
                )}
                <ResponsiveDataListField label="Equipo">{equipmentIdentity(row)}</ResponsiveDataListField>
                <ResponsiveDataListField label="Tipo"><span className="text-[var(--color-text)]">{recordKindText(row.kind, row.intervalValue, row.unit)}</span></ResponsiveDataListField>
                <ResponsiveDataListField label="Hecho por">
                  <span className="text-[var(--color-text)]">{row.executorName}</span>
                  <ExecutorLine row={row} />
                </ResponsiveDataListField>
                <ResponsiveDataListField label="Lectura"><span className="whitespace-nowrap font-mono text-sm tabular-nums text-[var(--color-text)]">{formatReading(row.reading, row.unit)}</span></ResponsiveDataListField>
                <ResponsiveDataListField label="Resultado del trabajo" className="col-span-2"><RecordState row={row} /></ResponsiveDataListField>
              </ResponsiveDataListCard>
            </li>
          )
        })}
      </ul>

      <TableRoot scrollHint className="hidden md:block" aria-label="Registros de mantención">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {selectable && <TableHead className="w-10"><span className="sr-only">Elegir</span></TableHead>}
              {header(SORTABLE.folio!)}
              {header(SORTABLE.alerta!)}
              {header(SORTABLE.fecha!)}
              {header(SORTABLE.faena!)}
              {header(SORTABLE.equipo!)}
              <TableHead>Tipo</TableHead>
              <TableHead>Hecho por</TableHead>
              {header(SORTABLE.lectura!)}
              <TableHead>Resultado del trabajo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} className={row.status === "anulado" ? "bg-[var(--color-surface-2)]/60" : undefined}>
                {selectable && <TableCell><RecordSelectCheckbox row={row} folio={row.folio ?? "sin folio"} /></TableCell>}
                <TableCell className="whitespace-nowrap">
                  <Link
                    href={recordDetailHref(row.id, listQuery)}
                    transitionTypes={navTransition("avanzar")}
                    className="font-mono text-sm font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline"
                    aria-label={`Ver el registro ${row.folio ?? "sin folio"}`}
                  >
                    {row.folio ?? "Sin folio"}
                  </Link>
                  <RecordOwnNote row={row} />
                </TableCell>
                <TableCell className="min-w-36"><RecordAlertCell row={row} /></TableCell>
                <TableCell className="whitespace-nowrap font-mono text-sm tabular-nums">{formatDate(row.workDate)}</TableCell>
                <TableCell>
                  {row.worksiteName}
                  {!row.canAct && <span className={`block text-xs ${QUIET}`}>{READ_ONLY_NOTE}</span>}
                </TableCell>
                <TableCell>{equipmentIdentity(row)}</TableCell>
                <TableCell className="whitespace-nowrap">{recordKindText(row.kind, row.intervalValue, row.unit)}</TableCell>
                <TableCell>
                  <div>{row.executorName}</div>
                  <ExecutorLine row={row} />
                </TableCell>
                <TableCell className="whitespace-nowrap font-mono text-sm tabular-nums">{formatReading(row.reading, row.unit)}</TableCell>
                <TableCell><RecordState row={row} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>
    </>
  )
}
