import Link from "next/link"
import { ArrowDown, ArrowUp, CaretUpDown } from "@phosphor-icons/react/dist/ssr"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { Button } from "@/components/ui/button"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableCellNum, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { formatHours } from "@/lib/mantencion/format"
import {
  HISTORY_SOURCE_LABELS, NO_EQUIPMENT_KEY, groupHistoryRows, historyHref, historyReadingText, withHistoryList, type HistoryParams, type HistorySort,
} from "@/lib/mantencion/history-view"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import type { MaintenanceHistoryRow } from "@/lib/services/mantencion/maintenance-work"
import { formatDate } from "@/lib/utils"
import { ActionTypeBadge } from "./action-type-badge"
import { responsibleText, workshopText } from "./history-format"
import { HistoryPreviewButton } from "./history-preview"

const WARNING_TEXT = "text-xs text-[var(--color-warning-ink)]"
/** La nota que aclara la columna «Días en taller» (la estadía completa), visible bajo la lista en escritorio y en móvil. */
const DAYS_NOTE_ID = "historial-dias-en-taller"

/** Lo que dice la fila de «sin equipo» o «sin faena»: la acción que lo resuelve (`Identificar`), y el estado en el `title`. */
function ReviewNotes({ row }: { row: MaintenanceHistoryRow }) {
  const { detail } = row
  if (!detail.unlinkedEquipment && !detail.unlinkedWorksite && !detail.qualityNotes) return null
  return (
    <>
      {detail.unlinkedEquipment && <span className={`block ${WARNING_TEXT}`} title="Equipo sin identificar">Identificar equipo</span>}
      {detail.unlinkedWorksite && <span className={`block ${WARNING_TEXT}`} title="Faena sin identificar">Identificar faena</span>}
      {detail.qualityNotes && <span className={`line-clamp-1 ${WARNING_TEXT}`} title={detail.qualityNotes}>Observación de calidad: {detail.qualityNotes}</span>}
    </>
  )
}

const DASH = "—"

/**
 * El equipo como `VehicleIdentity` (código, tipo y patente) si está vinculado y el servidor trae su código o su patente;
 * si no, el texto original del formulario, que es lo único que se sabe del trabajo.
 */
function EquipmentName({ row, href }: { row: MaintenanceHistoryRow; href: string | null }) {
  if (!row.vehicleId || (!row.vehicleCode && !row.vehiclePlate)) return <span className="block font-semibold text-[var(--color-text)]">{row.equipmentLabel}</span>
  return <VehicleIdentity code={row.vehicleCode} plate={row.vehiclePlate} type={row.vehicleType} href={href} />
}

/**
 * Cabecera ordenable: un enlace a la misma lista con otro orden (el orden va en la URL y lo aplica el servidor sobre
 * todas las filas, no sólo las de la página). Con agrupación activa el orden lo manda el grupo y la cabecera es texto.
 * Como en Registros, la flecha se ve siempre y el texto oculto dice si está activa (UI-HIS-7).
 */
function SortHead({ label, sort, params, sortable, className, align, describedBy }: {
  label: string; sort: HistorySort; params: HistoryParams; sortable: boolean; className?: string; align?: "end"
  /** Id de la nota que aclara la columna: la cabecera la anuncia (`aria-describedby`), no sólo un tooltip. */
  describedBy?: string
}) {
  const active = params.sort === sort
  const ariaSort = active && sortable ? (params.dir === "asc" ? "ascending" : "descending") : "none"
  if (!sortable) return <TableHead className={className} title="El orden lo define la agrupación">{label}</TableHead>
  const nextDir = active ? (params.dir === "asc" ? "desc" : "asc") : sort === "fecha" ? "desc" : "asc"
  const Icon = active ? (params.dir === "asc" ? ArrowUp : ArrowDown) : CaretUpDown
  const state = active ? (params.dir === "asc" ? ", orden ascendente" : ", orden descendente") : ", ordenar"
  return (
    <TableHead aria-sort={ariaSort} className={className} aria-describedby={describedBy}>
      <Link href={historyHref(params, { sort, dir: nextDir })} replace scroll={false} className={`inline-flex items-center gap-1 hover:underline ${align === "end" ? "justify-end" : ""}`}>
        {label}
        <Icon size={12} weight="bold" aria-hidden />
        <span className="sr-only">{state}</span>
      </Link>
    </TableHead>
  )
}

interface RowProps {
  row: MaintenanceHistoryRow
  params: HistoryParams
  canOpenFicha: boolean
}

/**
 * Celdas de la tabla de escritorio: `px-3` en vez de `px-4`. Con siete columnas, ese margen es lo que deja a «Trabajo» sus
 * 28rem a 1440 px sin empujar «Ver el trabajo» fuera de la vista (crítica P2, 2026-12-01).
 */
const CELL = "px-3 align-top"
/** Cabecera que puede partir en dos líneas («Días en / taller») en vez de ensanchar su columna. */
const WRAP_HEAD = "px-3 whitespace-normal"

function DesktopRow({ row, params, canOpenFicha }: RowProps) {
  const detailHref = withHistoryList(row.detail.href, params)
  const reading = historyReadingText(row.detail)
  const responsible = responsibleText(row)
  return (
    <TableRow>
      {/* Cuándo y con qué lectura: la lectura del día va bajo la fecha (era una columna aparte). */}
      <TableCell className={CELL}>
        <span className="block whitespace-nowrap tabular-nums">{formatDate(row.date)}</span>
        <span className="block whitespace-nowrap text-xs text-[var(--color-text-muted)]">{HISTORY_SOURCE_LABELS[row.source]}</span>
        {reading && (
          <span className="block whitespace-nowrap font-mono text-xs tabular-nums text-[var(--color-text-muted)]">
            <span className="sr-only">Lectura: </span>{reading}
          </span>
        )}
      </TableCell>
      <TableCell className={CELL}>
        <EquipmentName row={row} href={canOpenFicha && row.vehicleId ? vehicleFichaHref(row.vehicleId, "mantencion") : null} />
        <span className="block text-xs text-[var(--color-text-muted)]">{row.worksiteName ?? "Sin faena"}</span>
        <ReviewNotes row={row} />
      </TableCell>
      <TableCell className={CELL}><ActionTypeBadge type={row.actionType} /></TableCell>
      {/* Qué se hizo y quién: «Hecho por» va bajo el trabajo (era una columna aparte). */}
      <TableCell className={CELL}>
        <HistoryPreviewButton row={row} visibleText={row.detail.description || "No informado"} detailHref={detailHref}>
          <span className="line-clamp-2">{row.detail.description || "No informado"}</span>
        </HistoryPreviewButton>
        {responsible !== DASH && <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">Hecho por: {responsible}</span>}
      </TableCell>
      <TableCell className={CELL}>{workshopText(row)}</TableCell>
      <TableCellNum className={CELL}>{row.laborHours === null ? DASH : formatHours(row.laborHours)}</TableCellNum>
      <TableCell className={`${CELL} whitespace-nowrap text-right`}>
        <Link
          href={detailHref}
          className="text-sm font-semibold text-[var(--color-primary-ink)] hover:underline"
          aria-label={`Ver el trabajo de ${row.equipmentLabel} del ${formatDate(row.date)}`}
        >
          Ver el trabajo
        </Link>
      </TableCell>
    </TableRow>
  )
}

function MobileCard({ row, params, canOpenFicha }: RowProps) {
  const detailHref = withHistoryList(row.detail.href, params)
  return (
    <li>
      <ResponsiveDataListCard
        // La lista es el contenido de la página: sus tarjetas cuelgan del h1.
        headingLevel={2}
        // El código que abre la ficha es un objetivo táctil de 44 px: la tarjeta sólo se ve en el teléfono.
        title={<span className="[&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center"><EquipmentName row={row} href={canOpenFicha && row.vehicleId ? vehicleFichaHref(row.vehicleId, "mantencion") : null} /></span>}
        description={`${row.worksiteName ?? "Sin faena"} · ${formatDate(row.date)} · ${HISTORY_SOURCE_LABELS[row.source]}`}
        status={<ActionTypeBadge type={row.actionType} />}
        actions={(
          <div className="grid grid-cols-2 gap-2">
            <HistoryPreviewButton
              row={row}
              detailHref={detailHref}
              className="inline-flex h-11 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] px-3 text-sm font-medium text-[var(--color-text)]"
            >
              Vista previa
            </HistoryPreviewButton>
            <Button asChild variant="secondary" className="h-11">
              <Link href={detailHref} aria-label={`Ver el trabajo de ${row.equipmentLabel} del ${formatDate(row.date)}`}>Ver el trabajo</Link>
            </Button>
          </div>
        )}
      >
        <ResponsiveDataListField label="Lectura"><span className="font-mono tabular-nums">{historyReadingText(row.detail) ?? DASH}</span></ResponsiveDataListField>
        <ResponsiveDataListField label="Días en taller">{workshopText(row)}</ResponsiveDataListField>
        <ResponsiveDataListField label="Horas hombre"><span className="font-mono tabular-nums">{row.laborHours === null ? DASH : formatHours(row.laborHours)}</span></ResponsiveDataListField>
        <ResponsiveDataListField label="Hecho por">{responsibleText(row)}</ResponsiveDataListField>
        <ResponsiveDataListField label="Trabajo" className="col-span-2">
          <span className="line-clamp-3 whitespace-pre-wrap break-words">{row.detail.description || "No informado"}</span>
        </ResponsiveDataListField>
        {(row.detail.unlinkedEquipment || row.detail.unlinkedWorksite || row.detail.qualityNotes) && (
          <ResponsiveDataListField label="Revisar" className="col-span-2"><ReviewNotes row={row} /></ResponsiveDataListField>
        )}
      </ResponsiveDataListCard>
    </li>
  )
}

/**
 * Los trabajos de la página (ya filtrados, ordenados y paginados por quien llama): tarjetas en móvil y tabla en
 * escritorio. Con `params.group`, las filas van bajo un encabezado por equipo o por mes. `canOpenFicha` dice si quien
 * mira puede abrir la ficha del equipo: sólo entonces el código es un enlace (la autorización es la de la ficha).
 */
export function HistoryTable({ rows, params, canOpenFicha = false }: { rows: readonly MaintenanceHistoryRow[]; params: HistoryParams; canOpenFicha?: boolean }) {
  const groups = params.group ? groupHistoryRows(rows, params.group) : [{ key: "", label: "", rows: [...rows] }]
  const sortable = !params.group
  return (
    <>
      <ul aria-label="Trabajos de mantención como tarjetas" className="grid gap-3 md:hidden">
        {groups.flatMap((group) => [
          ...(params.group ? [<li key={`g-${group.key}`} className="pt-1 text-sm font-semibold text-[var(--color-text)]">{group.label} <span className="font-normal text-[var(--color-text-muted)]">· {group.rows.length}</span></li>] : []),
          ...group.rows.map((row) => <MobileCard key={row.id} row={row} params={params} canOpenFicha={canOpenFicha} />),
        ])}
      </ul>

      <div className="hidden md:block">
        {/* Siete columnas y «Trabajo» con al menos 28rem: a 1440 px entra completa. Más angosta, se desplaza de lado y la pista
            del borde lo dice (`scrollHint`). */}
        <TableRoot aria-label="Trabajos de mantención" scrollHint>
          <Table>
            <TableHeader>
              <TableRow>
                <SortHead label="Fecha" sort="fecha" params={params} sortable={sortable} className="px-3" />
                <SortHead label="Equipo" sort="equipo" params={params} sortable={sortable} className="px-3" />
                <SortHead label="Tipo" sort="tipo" params={params} sortable={sortable} className="px-3" />
                <TableHead className="min-w-[28rem] px-3">Trabajo</TableHead>
                {/* El rótulo de la tesela es «en el período»; esta columna es la estadía completa de cada trabajo (sin acotar). */}
                <SortHead label="Días en taller" sort="dias" params={params} sortable={sortable} describedBy={DAYS_NOTE_ID} className={`${WRAP_HEAD} min-w-24`} />
                <SortHead label="Horas hombre" sort="horas" params={params} sortable={sortable} align="end" className={`${WRAP_HEAD} text-right`} />
                <TableHead className="px-3"><span className="sr-only">Ficha</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.flatMap((group) => [
                ...(params.group ? [(
                  <TableRow key={`g-${group.key}`} className="bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-2)]">
                    <TableCell colSpan={7} className="px-3 py-2 text-sm font-semibold">
                      {params.group === "equipo" && group.key !== NO_EQUIPMENT_KEY
                        ? <Link href={historyHref(params, { vehicleId: group.key, group: null })} replace scroll={false} className="hover:underline">{group.label}</Link>
                        : group.label}
                      <span className="ml-2 font-normal text-[var(--color-text-muted)]">{group.rows.length} {group.rows.length === 1 ? "trabajo en esta página" : "trabajos en esta página"}</span>
                    </TableCell>
                  </TableRow>
                )] : []),
                ...group.rows.map((row) => <DesktopRow key={row.id} row={row} params={params} canOpenFicha={canOpenFicha} />),
              ])}
            </TableBody>
          </Table>
        </TableRoot>
      </div>
      <p id={DAYS_NOTE_ID} className="mt-2 text-xs text-[var(--color-text-muted)]">Días en taller: la estadía completa, aunque pase del período.</p>
    </>
  )
}
