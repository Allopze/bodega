import type { ReactNode } from "react"
import { vehicleIdentityParts } from "@/components/fleet/vehicle-identity"
import { NEXT_THRESHOLD } from "@/lib/mantencion/status"
import type { MantUnit } from "@/lib/mantencion/types"
import { equipmentAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { estimateLine, remainingText, remainingTone, type PlanningTone } from "@/lib/services/mantencion/looker/planning-rules"
import type { PlanningRow } from "@/lib/services/mantencion/looker/types"
import { BAR_FILL, BAR_GROUP_CLASS, BarRow, type BarTone } from "./bar-row"

const TONE = { ok: "ok", warn: "warn", danger: "danger", muted: "ok" } as const satisfies Record<PlanningTone, BarTone>

/** Cifra de cada estado: el texto normal al día y los tokens `-ink` (AA como texto) en alerta y vencida. */
const VALUE_TEXT = {
  ok: "text-[var(--color-text)]",
  warn: "text-[var(--color-warning-ink)]",
  danger: "text-[var(--color-danger-ink)]",
} as const satisfies Record<BarTone, string>

/**
 * Dónde cae «cuando toca» en la pista, en %. A su izquierda está el intervalo (0 = recién hecha, la línea = vence);
 * a su derecha, lo vencido. Con la línea en el 100 % la barra se saturaba: dos equipos vencidos por 36.251 y por
 * 30.447 km se veían idénticos.
 */
export const DUE_AT = 70

/** Equipos que el gráfico puede dibujar: los que tienen próxima mantención y un intervalo contra el cual medirla. */
export function remainingBarRows(rows: readonly PlanningRow[]): PlanningRow[] {
  return rows.filter((row) => row.remaining != null && row.base != null && row.base > 0)
}

/**
 * Lectura por revisar: lo que falta supera el intervalo completo (p. ej. «faltan 419.500 km» con intervalo de 10.000).
 * Casi siempre es una lectura o una pauta mal cargadas: la fila lo dice en texto y no sólo con la barra vacía.
 */
export function isReviewRow(row: Pick<PlanningRow, "remaining" | "base">): boolean {
  return row.remaining != null && row.base != null && row.base > 0 && row.remaining > row.base
}

/** Lo vencido de una fila (en la unidad de la pauta); 0 si no lo está. */
function overdueOf(row: Pick<PlanningRow, "remaining">): number {
  return row.remaining != null && row.remaining < 0 ? -row.remaining : 0
}

/**
 * Largo, en % de la pista, de lo recorrido del intervalo (a la izquierda de la línea) y de lo vencido (a la derecha).
 * Lo vencido se mide contra `maxOverdue`, el mayor entre las filas dibujadas: el más vencido ocupa todo el tramo de
 * la derecha y los demás, su proporción.
 */
export function remainingGeometry(row: Pick<PlanningRow, "remaining" | "base">, maxOverdue: number): { done: number; overdue: number } {
  const base = row.base ?? 0
  const remaining = row.remaining ?? 0
  const done = base > 0 ? Math.min(1, Math.max(0, (base - remaining) / base)) : 0
  const overdue = maxOverdue > 0 ? Math.min(1, overdueOf(row) / maxOverdue) : 0
  return { done: done * DUE_AT, overdue: overdue * (100 - DUE_AT) }
}

/**
 * «Avance hacia la próxima mantención»: una fila por equipo, de lo más vencido a lo más lejano (las filas ya llegan
 * ordenadas por lo que falta). La barra es lo RECORRIDO del intervalo (cuanto más larga, menos falta); la línea oscura
 * es «cuando toca»; a su izquierda se llena la parte del intervalo ya recorrida, con una marca en el umbral de «próxima»
 * (el 85 % con el 15 % por defecto), y lo vencido sigue a su derecha en rojo, proporcional al
 * mayor vencido entre las filas dibujadas. La cifra dice siempre cuánto falta o cuánto lleva vencida; la fecha estimada
 * va en el nombre accesible y en el `title`, no en la fila, para que sea de una sola línea como la de «¿a tiempo?».
 * Cada fila es un `FilterToggle` (`x_equipo`): el teclado filtra igual que el mouse, y el gráfico ignora ese filtro
 * para seguir completo.
 */
export function RemainingBars({
  rows,
  unit,
  selectedId,
  emptyMessage,
  emptyAction,
  limit,
  viewAllHref,
  nextThreshold = NEXT_THRESHOLD,
}: {
  rows: readonly PlanningRow[]
  unit: MantUnit
  selectedId: string | null
  emptyMessage: string
  /** Acción del estado vacío (UI-PAN-31). */
  emptyAction?: ReactNode
  /** Los N más críticos (lo que falta más bajo primero); el resto va a la tabla (UI-PAN-44). */
  limit?: number
  /** Enlace «Ver todos» a la tabla completa, cuando `limit` deja filas fuera. */
  viewAllHref?: string
  /**
   * Umbral de «Próxima» como fracción del intervalo base (0,15 = 15 %), el ajuste `mant.next_threshold_pct` que el
   * server component lee y pasa. Mueve la marca del umbral y el tono de cada fila.
   */
  nextThreshold?: number
}) {
  const all = remainingBarRows(rows)
  if (all.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 py-3">
        <p className="text-sm text-[var(--color-text-muted)]">{emptyMessage}</p>
        {emptyAction}
      </div>
    )
  }
  const shown = limit ? all.slice(0, limit) : all
  const maxOverdue = Math.max(0, ...shown.map(overdueOf))
  return (
    <div role="group" aria-label="Avance hacia la próxima mantención por equipo" className={BAR_GROUP_CLASS}>
      {shown.map((row) => {
        const tone = TONE[remainingTone(row, nextThreshold)]
        const text = remainingText(row.remaining!, unit)!
        const estimate = estimateLine(row)
        const name = vehicleIdentityParts({ code: row.code, plate: row.plate }).primary
        const estimateText = estimate.title ? "Sin fecha estimada" : `Fecha estimada ${estimate.text}`
        const { done, overdue } = remainingGeometry(row, maxOverdue)
        const active = selectedId === row.vehicleId
        const review = isReviewRow(row)
        return (
          <BarRow
            key={row.vehicleId}
            action={equipmentAction(row.vehicleId, active)}
            ariaLabel={`${name}: ${text}.${review ? " Lectura por revisar." : ""} ${estimateText}`}
            // Sin fecha estimada el `title` da la razón (el equipo no registra uso, etc.).
            title={`${row.label}${row.worksiteName ? ` · ${row.worksiteName}` : ""} · ${estimate.title ? `Sin fecha estimada: ${estimate.title}` : estimateText}`}
            label={name}
            // Texto, no sólo color: una fila por revisar lo dice bajo la cifra. Va en la columna de la cifra y no en el
            // rótulo, para que la pista de todas las filas empiece en el mismo sitio.
            valueText={review ? (
              <>
                {text}
                <span className="block text-2xs font-normal text-[var(--color-text-muted)]">Lectura por revisar</span>
              </>
            ) : text}
            valueClassName={VALUE_TEXT[tone]}
            dimmed={selectedId != null && !active}
          >
            <span
              data-remaining-done=""
              className={overdue > 0 ? "absolute inset-y-0 left-0 rounded-l-full" : "absolute inset-y-0 left-0 rounded-full"}
              style={{ width: `${done}%`, ...BAR_FILL[tone] }}
            />
            {overdue > 0 && (
              <span
                data-remaining-overdue=""
                // Un vencido muy menor que el mayor no desaparece: 3 px es lo mínimo que se ve.
                className="absolute inset-y-0 min-w-[3px] rounded-r-full"
                style={{ left: `${DUE_AT}%`, width: `${overdue}%`, ...BAR_FILL.danger }}
              />
            )}
            <span aria-hidden title={`${Math.round((1 - nextThreshold) * 100)} % del intervalo`} className="absolute -inset-y-0.5 w-px bg-[var(--color-text-muted)]" style={{ left: `${(1 - nextThreshold) * DUE_AT}%` }} />
            <span aria-hidden title="Cuando toca" className="absolute -inset-y-1 w-0.5 rounded-full bg-[var(--color-text)]" style={{ left: `calc(${DUE_AT}% - 1px)` }} />
          </BarRow>
        )
      })}
      {limit && all.length > limit && (
        <p className="flex flex-wrap items-baseline gap-x-2 px-1 pt-1 text-2xs text-[var(--color-text-subtle)]">
          <span>{limit} de {all.length}; ordena por lo que falta.</span>
          {viewAllHref && (
            <a href={viewAllHref} className="font-semibold text-[var(--color-primary-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">
              Ver todos
            </a>
          )}
        </p>
      )}
    </div>
  )
}
