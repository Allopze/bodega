"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { PeriodControl } from "@/components/ui/period-control"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { earlyMonthAwareRange } from "@/lib/indicators/period"
import { UNIT_OPTIONS } from "@/lib/mantencion/format"
import type { MantUnit } from "@/lib/mantencion/types"
import { frequencyLabel } from "@/lib/services/mantencion/looker/filters"
import { rememberPanelFaena } from "@/lib/services/mantencion/looker/panel-faena-memory"
import { clearFiltersHref, removeChipHref, unitHref } from "@/lib/services/mantencion/looker/filter-hrefs"
import { barControlValues, frequencyInBar, worksiteLabel, type PanelFilterChip } from "@/lib/services/mantencion/looker/filter-chips"
import { unitSegmentLabel, type PlanningUnitCounts } from "@/lib/services/mantencion/looker/planning-unit"
import type { LookerFilters, LookerOptions, ResolvedCrossFilters } from "@/lib/services/mantencion/looker/types"
import { cn } from "@/lib/utils"
import { MultiSelectPopover, type MultiOption } from "./multi-select-popover"
import { useLookerNavigation } from "./use-cross-filter"

/**
 * Planificación es el estado de hoy de cada equipo: ninguna de sus consultas filtra por fecha, así que su barra no
 * ofrece el período (PAN4-6). El período sigue en la URL para las otras pestañas.
 */
function hasPeriod(tab: LookerFilters["tab"]): boolean {
  return tab !== "planificacion"
}

/** `href` con el `desde` y el `hasta` de la URL actual: lo que «Borrar filtros» no debe quitar donde el período no se ve. */
function keepPeriod(href: string, current: URLSearchParams): string {
  const [path = href, query = ""] = href.split("?")
  const params = new URLSearchParams(query)
  for (const key of ["desde", "hasta"]) {
    const value = current.get(key)
    if (value?.trim()) params.set(key, value)
  }
  const next = params.toString()
  return next ? `${path}?${next}` : path
}

/**
 * Filtros de «Más filtros de planificación» que están activos: la frecuencia, la fecha de referencia cuando no es la
 * próxima y el rango. Un atajo también fija el rango y se cuenta, porque la hoja lo muestra.
 */
function planningMoreCount(filters: LookerFilters): number {
  return (filters.frequencies.length > 0 ? 1 : 0)
    + (filters.dateField === "ultima" ? 1 : 0)
    + (filters.dateFrom || filters.dateTo ? 1 : 0)
}

/**
 * Barra de filtros de las cuatro pestañas del Panel (UI-PAN-12): «Hoy» y Planificación, Correctivo y Preventivo usan
 * esta misma barra. La unidad de control (km u horas, un enlace que suelta lo que nombra un equipo de la otra unidad),
 * el rango (salvo en Planificación, que no tiene período), faena múltiple, equipo con búsqueda y frecuencia.
 *
 * «Hoy» no tiene unidad ni frecuencia, y lee una sola faena y un solo equipo: sus controles son de selección única.
 * En Planificación, la fecha de referencia, el rango y la frecuencia van en «Más filtros de planificación» (UI-PAN-10);
 * los atajos de 7, 30 y 90 días (`children`) quedan a la vista.
 *
 * Los controles reflejan lo que fijó un clic (el equipo deriva su faena y su frecuencia), pero el clic sigue viviendo en
 * su propio parámetro `x_*`: cambiarlo a mano limpia el filtro cruzado de esa dimensión para que no se contradigan.
 *
 * Los rótulos van dentro de cada control («Faena: Biodiversa») o en su nombre accesible (la unidad, los atajos): nada de
 * líneas de texto encima. Los chips con `inBar` (el valor ya se lee en un control) no se repiten en «Filtros activos»;
 * ahí quedan los filtros de un clic en un gráfico y los que sólo viven en «Más filtros».
 */
export function LookerFilterBar({
  filters,
  options,
  cross,
  chips,
  children,
  overflow,
  worksiteAllLabel = "Todas",
  unitCounts,
}: {
  filters: LookerFilters
  options: LookerOptions
  cross: ResolvedCrossFilters
  chips: PanelFilterChip[]
  /** Controles propios de la pestaña a la vista, después del período (los atajos de Planificación). */
  children?: React.ReactNode
  /** Controles propios que van en «Más filtros de planificación» (la fecha de referencia y el rango). Sólo Planificación. */
  overflow?: React.ReactNode
  /** Rótulo de la faena cuando no hay ninguna elegida. «Hoy» lo da según el alcance («Todas tus faenas»). */
  worksiteAllLabel?: string
  /**
   * Planificación: los equipos y las vencidas de cada unidad, en el propio segmento («Horas · 114 · 7 vencidas»). Sin él,
   * o si la consulta falló, el segmento lleva sólo el nombre.
   */
  unitCounts?: PlanningUnitCounts | null
}) {
  const { navigate } = useLookerNavigation()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [ready, setReady] = React.useState(false)
  React.useEffect(() => setReady(true), [])
  // El Panel tiene su propio filtro de faena: el chip «Tu faena» del TopBar no se muestra mientras esta barra está (punto 7).
  useWorksiteFilterPresence()

  const isHoy = filters.tab === "hoy"
  const planning = filters.tab === "planificacion"
  const showPeriod = hasPeriod(filters.tab)

  const { worksites: worksiteValues, equipment: equipmentValues, frequencies: frequencyValues } = barControlValues(filters, cross)
  // La faena que la persona ELIGIÓ en el control queda recordada para la próxima vez que se abra el Panel sin `faena`
  // (punto 8). La que sólo se deriva de un clic en un gráfico (`x_faena`, o la faena de un equipo, un trabajo o una pauta
  // elegidos) se ve en el control pero no se recuerda: si se recordara, el servidor leería la cookie en la petición que
  // quita ese clic (la cookie se reescribe después de renderizar) y la redirección sin `faena` dejaría fija una faena que
  // nadie eligió, de modo que un segundo clic nunca devolvería la vista completa.
  // «Hoy» mira una sola faena y recorta la selección que trae la URL: no la recuerda al abrirse, porque pisaría la
  // selección múltiple de las otras pestañas. Sólo recuerda la faena que se elige en su propio control (abajo).
  const chosenWorksiteKey = filters.worksiteIds.join(",")
  React.useEffect(() => {
    if (isHoy) return
    rememberPanelFaena(chosenWorksiteKey ? chosenWorksiteKey.split(",") : [])
  }, [chosenWorksiteKey, isHoy])

  const worksiteOptions: MultiOption[] = options.worksites.map((site) => ({ value: site.id, label: worksiteLabel(site) }))
  // Las faenas ya vienen acotadas a quien mira: con una sola (el supervisor de su faena) no hay nada que elegir.
  const chooseWorksite = worksiteOptions.length > 1
  const equipmentOptions: MultiOption[] = options.equipment.map((equipment) => ({
    value: equipment.id,
    label: equipment.label,
    hint: equipment.worksiteName,
  }))
  const frequencyOptions: MultiOption[] = options.frequencies.map((frequency) => ({
    value: String(frequency.value),
    label: frequencyLabel(frequency.value, frequency.unit),
    hint: frequency.unit,
  }))

  function setMulti(param: "faena" | "equipo" | "frecuencia", values: string[]) {
    // «Todas» borra la faena recordada antes de navegar: si no, el Panel la volvería a poner al abrir sin `faena`.
    if (param === "faena" && values.length === 0) rememberPanelFaena([])
    navigate((params) => {
      if (values.length > 0) params.set(param, values.join(","))
      else params.delete(param)
      if (param === "faena") for (const key of ["x_faena", "x_equipo", "x_ot", "x_check"]) params.delete(key)
      if (param === "equipo") for (const key of ["x_equipo", "x_ot", "x_check", "ficha", "pauta"]) params.delete(key)
      if (param === "frecuencia") params.delete("x_equipo")
      params.delete("page")
      const query = params.toString()
      return query ? `${pathname}?${query}` : pathname
    })
  }

  const clear = () => {
    // Borrar filtros también suelta la faena recordada: si no, el Panel la volvía a poner al abrir sin `faena`.
    rememberPanelFaena([])
    const href = clearFiltersHref(pathname, filters.tab, filters.unit)
    // Sin el control a la vista, borrar filtros no puede llevarse el período que se eligió en otra pestaña.
    navigate((params) => showPeriod ? href : keepPeriod(href, params))
  }

  const frequencyControl = (
    <MultiSelectPopover
      label="Frecuencia"
      options={frequencyOptions}
      values={frequencyValues}
      onChange={(values) => setMulti("frecuencia", values)}
      emptyLabel="Todas"
    />
  )

  return (
    <div data-looker-filter-bar="" data-looker-filter-ready={ready ? "" : undefined}>
      <ListingToolbar
        activeChips={chips}
        onRemoveChip={(key) => {
          const chip = chips.find((item) => item.key === key)
          if (!chip) return
          // Quitar una faena deja recordadas sólo las que quedan (la cookie se lee antes de que corra el efecto).
          if (chip.param === "faena") rememberPanelFaena(filters.worksiteIds.filter((id) => id !== chip.value))
          navigate((params) => removeChipHref(pathname, params, chip))
        }}
        onClearAll={clear}
        hasActiveFilters={chips.length > 0}
        clearLabel="Borrar filtros"
        overflowTitle={planning ? "Más filtros de planificación" : undefined}
        overflowDescription={planning ? "Fecha de referencia, rango y frecuencia. Los atajos de 7, 30 y 90 días siguen en la barra e incluyen las vencidas." : undefined}
        activeCount={planning ? planningMoreCount(filters) : undefined}
        overflowFilters={planning ? (<>{overflow}{frequencyControl}</>) : undefined}
      >
        {!isHoy && (
          <SegmentedControl
            variant="segmented"
            ariaLabel="Unidad"
            onSelect={(unit) => navigate((params) => unitHref(pathname, params, unit as MantUnit))}
            items={UNIT_OPTIONS.map(({ value: unit, label }) => ({
              key: unit,
              label: unitSegmentLabel(label, unitCounts?.[unit]),
              active: filters.unit === unit,
              href: unitHref(pathname, new URLSearchParams(Array.from(searchParams.entries())), unit),
            }))}
          />
        )}
        {showPeriod && (
          <PeriodControl
            mode="range"
            from={filters.requestedFrom}
            to={filters.requestedTo}
            // El por defecto del Panel (los últimos 30 días los primeros 6 días del mes): «Volver a …» lleva a lo que abre sin parámetros.
            defaultRange={earlyMonthAwareRange()}
          />
        )}
        {children}
        {isHoy ? (
          // «Hoy» mira una sola faena y un solo equipo: selección única, sin avisos que corrijan una elección múltiple (SIM-PAN-5).
          <>
            {chooseWorksite && (
              <Combobox
                aria-label="Faena"
                className="w-56"
                options={worksiteOptions}
                value={worksiteValues[0] ?? ""}
                onChange={(value) => {
                  if (value) rememberPanelFaena([value])
                  setMulti("faena", value ? [value] : [])
                }}
                placeholder={`Faena: ${worksiteAllLabel}`}
                clearLabel={worksiteAllLabel}
              />
            )}
            <Combobox
              aria-label="Equipo"
              className="w-56"
              options={equipmentOptions}
              value={equipmentValues[0] ?? ""}
              onChange={(value) => setMulti("equipo", value ? [value] : [])}
              placeholder="Equipo: Todos"
              clearLabel="Todos"
            />
          </>
        ) : (
          <>
            {chooseWorksite && (
              <MultiSelectPopover
                label="Faena"
                options={worksiteOptions}
                values={worksiteValues}
                onChange={(values) => setMulti("faena", values)}
                emptyLabel={worksiteAllLabel}
              />
            )}
            <MultiSelectPopover
              label="Equipo"
              options={equipmentOptions}
              values={equipmentValues}
              onChange={(values) => setMulti("equipo", values)}
              emptyLabel="Todos"
              searchPlaceholder="Buscar código o patente..."
            />
          </>
        )}
        {frequencyInBar(filters.tab) && frequencyControl}
      </ListingToolbar>
    </div>
  )
}

/**
 * Región de contenido de una pestaña Looker (UI-PAN-13): se atenúa y no recibe clics mientras el servidor recalcula el
 * cambio de URL, para que nadie pulse dos veces lo que no ha cambiado todavía. `aria-busy` se lo dice a un lector de
 * pantalla. Sólo utilidades: no toca `globals.css`.
 */
export function LookerRegion({ children }: { children: React.ReactNode }) {
  const { pending } = useLookerNavigation()
  return (
    <div
      data-looker-region=""
      aria-busy={pending || undefined}
      className={cn(
        "transition-opacity duration-[var(--duration-fast)] ease-[var(--ease-out)] motion-reduce:transition-none",
        pending && "pointer-events-none opacity-60",
      )}
    >
      {children}
    </div>
  )
}

/**
 * «Borrar filtros» como acción de un estado vacío del Panel (UI-PAN-31): el mismo destino que la barra, con su CTA
 * a la vista en vez de pedir que se suba a buscarlo.
 */
export function ClearFiltersAction({ href }: { href: string }) {
  return (
    <Button asChild variant="secondary" size="sm">
      <Link href={href} scroll={false} onClick={() => rememberPanelFaena([])}>Borrar filtros</Link>
    </Button>
  )
}

/** Un rango más amplio para un vacío por período (`widerPeriodAction`): «Ver últimos 30 días» o «Ver últimos 90 días». */
export interface WiderPeriod {
  label: string
  href: string
}

/**
 * «Ver últimos 30 días» como acción de un estado vacío *por período* del Panel (crítica 2026-12-01, R2): la salida a
 * la vista en vez de «Prueba con otro período» sin botón. Conserva faena y equipo (lo arma `widerPeriodAction`).
 */
export function WiderPeriodAction({ wider }: { wider: WiderPeriod }) {
  return (
    <Button asChild variant="secondary" size="sm">
      <Link href={wider.href} scroll={false}>{wider.label}</Link>
    </Button>
  )
}

/**
 * Las salidas de un vacío por período, juntas: el rango más amplio primero y «Borrar filtros» al lado. `null` si no
 * hay ninguna (el período ya es largo y no hay filtros que borrar).
 */
export function PeriodEmptyActions({ wider, clearHref }: { wider?: WiderPeriod | null; clearHref?: string }) {
  if (!wider && !clearHref) return null
  return (
    <div className="flex flex-wrap gap-2">
      {wider && <WiderPeriodAction wider={wider} />}
      {clearHref && <ClearFiltersAction href={clearHref} />}
    </div>
  )
}

/**
 * Un bloque que no cargó (UI-PAN-22): dice cuál, y «Intentar de nuevo» vuelve a pedir la pantalla. El resto de la
 * pestaña sigue; el enlace es del servidor, sin JavaScript.
 */
export function BlockFailed({ what, retryHref }: { what: string; retryHref?: string }) {
  return (
    <div role="status" className="flex flex-col items-start gap-2 px-1 py-3">
      <p className="text-sm text-[var(--color-text-muted)]">No se pudo cargar {what}.</p>
      {retryHref && (
        <Button asChild variant="secondary" size="sm">
          <Link href={retryHref} scroll={false}>Intentar de nuevo</Link>
        </Button>
      )}
    </div>
  )
}
