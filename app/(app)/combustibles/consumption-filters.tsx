"use client"

import { useMemo } from "react"
import { SpinnerGap } from "@phosphor-icons/react"
import { Label } from "@/components/ui/field"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { fuelRecordSourceLabel } from "@/lib/combustibles/source-labels"
import { useSearchText } from "@/lib/hooks/use-search-text"
import { useUrlNavigation } from "@/lib/hooks/use-url-navigation"
import { buildLitrosHref } from "./consumption-url"

interface ConsumptionFiltersProps {
  /** Sección de «Consumo» donde vive la barra: los cambios se quedan en ella. La planilla de cargas no tiene «fuente». */
  section: "tarjetas" | "planilla"
  fuentes: string[]
  currentFilters: {
    fuente?: string
    patente?: string
    associated?: "yes" | "no"
  }
  /** Filtro de proveedor: sólo alimenta la planilla de cargas (no es parte de `ConsumptionFilters`), pero se muestra y retira desde aquí igual que el resto. */
  proveedor?: string
}

const FILTER_KEYS = ["fuente", "patente", "asociacion", "proveedor"] as const

const LINK_LABEL = { yes: "Con equipo vinculado", no: "Sin equipo vinculado" } as const

/**
 * `inBar`: la fuente (select, sólo en tarjetas) y la patente (campo) se leen en la barra y no se repiten bajo ella.
 * El vínculo vive en «Más filtros» y el proveedor llega del gráfico de la planilla: sin control a la vista, su chip se queda.
 */
function buildChips(section: ConsumptionFiltersProps["section"], filters: ConsumptionFiltersProps["currentFilters"], proveedor: string | undefined): ActiveFilterChip[] {
  const chips: Array<ActiveFilterChip | null> = [
    filters.fuente ? { key: "fuente", label: "Fuente", value: filters.fuente, displayValue: fuelRecordSourceLabel(filters.fuente), inBar: section === "tarjetas" } : null,
    filters.patente ? { key: "patente", label: "Patente", value: filters.patente, displayValue: filters.patente, inBar: true } : null,
    filters.associated ? { key: "asociacion", label: "Vínculo", value: filters.associated, displayValue: LINK_LABEL[filters.associated] } : null,
    proveedor ? { key: "proveedor", label: "Proveedor", value: proveedor, displayValue: proveedor } : null,
  ]
  return chips.filter((chip): chip is ActiveFilterChip => chip !== null)
}

/**
 * Filtros de los análisis de «Consumo»: es el `ListingToolbar` compartido. A la
 * vista, la fuente (sólo tarjetas) y la patente; tras «Más filtros (N)», si la
 * patente está vinculada a un equipo. El proveedor se fija desde el gráfico de la
 * planilla y aparece como chip. El período no se elige aquí —vive en la cabecera—
 * y la faena es la de toda la pantalla.
 */
export function ConsumptionFiltersBar({ section, fuentes, currentFilters, proveedor }: ConsumptionFiltersProps) {
  const { isPending, navigate } = useUrlNavigation()
  const chips = useMemo(() => buildChips(section, currentFilters, proveedor), [section, currentFilters, proveedor])
  const go = (changes: Record<string, string | null>) => navigate((params) => buildLitrosHref(params.toString(), changes, { section }))
  const patente = useSearchText(currentFilters.patente ?? "", (text) => go({ patente: text.toUpperCase() }), null)

  return (
    <section className="mb-2" aria-labelledby="consumption-filters-title" aria-busy={isPending || undefined}>
      <h3 id="consumption-filters-title" className="sr-only">Filtros del análisis de tarjetas</h3>
      <ListingToolbar
        className="mb-4"
        activeChips={chips}
        onRemoveChip={(key) => go({ [key]: null })}
        onClearAll={() => go(Object.fromEntries(FILTER_KEYS.map((key) => [key, null])))}
        hasActiveFilters={chips.length > 0}
        activeCount={currentFilters.associated ? 1 : 0}
        overflowTitle="Más filtros del análisis"
        overflowDescription="Si la patente ya está vinculada a un equipo de la flota."
        overflowFilters={
          <div className="flex flex-col gap-1.5">
            <Label id="consumo-asociacion-label" className="text-xs">Vínculo con un equipo</Label>
            <Select value={currentFilters.associated ?? "all"} onValueChange={(value) => go({ asociacion: value === "all" ? null : value })}>
              <SelectTrigger aria-labelledby="consumo-asociacion-label"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas las patentes</SelectItem>
                <SelectItem value="yes">{LINK_LABEL.yes}</SelectItem>
                <SelectItem value="no">{LINK_LABEL.no}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        }
        actions={isPending ? <SpinnerGap size={16} className="animate-spin text-[var(--color-primary)]" aria-label="Actualizando análisis" /> : null}
        search={
          <div className="flex items-center gap-2">
            <Label htmlFor="consumo-patente" className="sr-only">Patente</Label>
            <Input
              id="consumo-patente"
              // eslint-disable-next-line local/ui-type-scale -- normaliza el dato, no es un rótulo
              className="w-40 uppercase"
              placeholder="Patente, ej. ABCD12"
              {...patente}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  event.currentTarget.blur()
                }
              }}
            />
          </div>
        }
      >
        {section === "tarjetas" ? (
          <Select value={currentFilters.fuente ?? "all"} onValueChange={(value) => go({ fuente: value === "all" ? null : value })}>
            <SelectTrigger aria-label="Fuente" className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas las fuentes</SelectItem>
              {fuentes.map((fuente) => <SelectItem key={fuente} value={fuente}>{fuelRecordSourceLabel(fuente)}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : null}
      </ListingToolbar>
    </section>
  )
}
