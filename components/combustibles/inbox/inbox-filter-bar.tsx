"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  ANOMALY_SEVERITY_LABELS,
  ANOMALY_STATUS_LABELS,
  isOpenAnomalyCaseStatus,
  OPEN_ANOMALY_CASE_STATUSES,
} from "@/lib/combustibles/anomaly-labels"
import { ALL_WORKSITES_LABEL } from "@/lib/auth/worksite-label"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

const ALL = "_all"
/** Parámetros que «Limpiar» quita: el período y el tipo no son filtros de esta barra. */
const FILTER_KEYS = ["faena", "severidad", "regla", "estado", "ref"] as const

/**
 * Filtros de la bandeja: faena (si la sesión ve más de una) y, cuando se mira sólo
 * los casos pendientes, la regla que los detectó, la gravedad y el estado del caso
 * (abierto, tomada o reabierto). La regla vive acá y no sólo en el ranking del final
 * de la página: era el único control que escribía `?regla=` y estaba dentro de un
 * bloque plegado tras la lista. Cada filtro activo queda como chip removible bajo la
 * barra.
 */
export function InboxFilterBar({
  worksites,
  showSeverity,
  showState,
  rules,
  chips,
  allWorksitesLabel = ALL_WORKSITES_LABEL,
  views,
  children,
}: {
  worksites: { id: string; name: string }[]
  /** Rótulo de «todas» según el alcance de quien mira (`allWorksitesLabel`); sin él, el global. */
  allWorksitesLabel?: string
  showSeverity: boolean
  /** El estado del caso sólo existe para los casos que esperan a una persona (`tipo=caso` en «Pendientes»). */
  showState: boolean
  /** Las reglas con casos pendientes, para el selector «Regla». Vacío o ausente: no se ofrece. */
  rules?: ReadonlyArray<{ ruleCode: string; label: string }>
  chips: ActiveFilterChip[]
  /** Las vistas por tipo de pendiente o de decisión, si la pestaña las tiene. */
  views?: React.ReactNode
  /** Criterios propios de la página que van en la misma fila (la decisión tomada). */
  children?: React.ReactNode
}) {
  useWorksiteFilterPresence(worksites.length > 1)
  const { searchParams, setFilter, setFilters } = useUrlFilters({ pageKey: "pagina", resetPageKeys: ["item"] })
  const faena = searchParams.get("faena") ?? ""
  const severity = searchParams.get("severidad") ?? ""
  const rule = searchParams.get("regla") ?? ""
  // Un `?estado=` que no es de un caso abierto (a mano, o de un enlace viejo) se lee como «cualquiera».
  const caseState = searchParams.get("estado")
  const state = isOpenAnomalyCaseStatus(caseState) ? caseState : ""
  const showWorksites = worksites.length > 1
  const ruleOptions = rules && rules.length > 0
    // Una regla que se filtró por enlace y ya no tiene pendientes deja su código en el selector: el chip es lo
    // único que la nombraría, y así se puede quitar desde el mismo control que la puso.
    ? (rules.some((item) => item.ruleCode === rule) || !rule ? rules : [{ ruleCode: rule, label: rule }, ...rules])
    : []
  const showRule = ruleOptions.length > 0
  if (!views && !children && !showWorksites && !showSeverity && !showState && !showRule && chips.length === 0) return null

  // `inBar`: faena, regla, gravedad y estado del caso se leen en su select de la barra (la faena, sólo si está entre
  // sus opciones: una «Otra faena» deja el select en blanco y su chip es lo único que la nombra). La carga llega
  // por enlace y no tiene control: su chip se queda.
  const shownInBar = (chip: ActiveFilterChip) => {
    if (chip.key === "faena") return showWorksites && worksites.some((worksite) => worksite.id === chip.value)
    if (chip.key === "regla") return showRule && ruleOptions.some((item) => item.ruleCode === chip.value)
    if (chip.key === "severidad") return showSeverity
    if (chip.key === "estado") return showState
    return false
  }
  const toolbarChips = chips.map((chip) => (shownInBar(chip) ? { ...chip, inBar: true } : chip))

  return (
    <ListingToolbar
      views={views}
      activeChips={toolbarChips}
      onRemoveChip={(key) => setFilter(key, null)}
      onClearAll={() => setFilters(Object.fromEntries(FILTER_KEYS.map((key) => [key, null])))}
      hasActiveFilters={chips.length > 0}
    >
      {children}
      {showWorksites ? (
        <Select value={faena || ALL} onValueChange={(value) => setFilter("faena", value)}>
          <SelectTrigger className="h-11 w-full text-xs max-sm:w-[calc(50%-0.25rem)] sm:h-8 sm:w-auto sm:min-w-[10rem]" aria-label="Filtrar por faena">
            <SelectValue placeholder={allWorksitesLabel} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{allWorksitesLabel}</SelectItem>
            {worksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : null}
      {showRule ? (
        <Select value={rule || ALL} onValueChange={(value) => setFilter("regla", value)}>
          <SelectTrigger className="h-11 w-full text-xs max-sm:w-[calc(50%-0.25rem)] sm:h-8 sm:w-auto sm:min-w-[12rem]" aria-label="Filtrar por regla">
            <SelectValue placeholder="Cualquier regla" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Cualquier regla</SelectItem>
            {ruleOptions.map((item) => <SelectItem key={item.ruleCode} value={item.ruleCode}>{item.label}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : null}
      {showSeverity ? (
        <Select value={severity || ALL} onValueChange={(value) => setFilter("severidad", value)}>
          <SelectTrigger className="h-11 w-full text-xs max-sm:w-[calc(50%-0.25rem)] sm:h-8 sm:w-auto sm:min-w-[10rem]" aria-label="Filtrar por gravedad">
            <SelectValue placeholder="Toda gravedad" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Toda gravedad</SelectItem>
            {Object.entries(ANOMALY_SEVERITY_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : null}
      {showState ? (
        <Select value={state || ALL} onValueChange={(value) => setFilter("estado", value)}>
          <SelectTrigger className="h-11 w-full text-xs max-sm:w-[calc(50%-0.25rem)] sm:h-8 sm:w-auto sm:min-w-[10rem]" aria-label="Filtrar por estado del caso">
            <SelectValue placeholder="Cualquier estado" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Cualquier estado</SelectItem>
            {OPEN_ANOMALY_CASE_STATUSES.map((value) => <SelectItem key={value} value={value}>{ANOMALY_STATUS_LABELS[value]}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : null}
    </ListingToolbar>
  )
}
