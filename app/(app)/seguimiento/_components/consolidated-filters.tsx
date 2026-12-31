"use client"

import { ExportLink } from "@/components/ui/export-button"
import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import * as React from "react"
import { MagnifyingGlass } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import {
  COMPUTED_STATUS_METAS,
  TRACEABILITY_STATUS_GROUP_LABELS,
  type ComputedStatus,
} from "@/lib/services/trazabilidad-consolidated.types"
import { TRACEABILITY_ALL_WORKSITES } from "@/lib/services/trazabilidad-consolidated-scope"
import { ConsolidatedFiltersAdvanced } from "./consolidated-filters-advanced"

interface CurrentFilters {
  faena: string
  estado: string
  categoria: string
  solicitante: string
  proveedor: string
  q: string
  desde: string
  hasta: string
  pendientes: boolean
  ocPendiente: boolean
}

interface Props {
  worksites: Array<{ id: string; name: string }>
  categories: Array<{ id: string; name: string }>
  requesters: Array<{ id: string; name: string }>
  suppliers: Array<{ id: string; name: string }>
  current: CurrentFilters
}

function hasNonDefaultStatusFilter(value: string): boolean {
  return value !== "" && value !== "en_curso"
}

function statusFilterLabel(value: string): string {
  return TRACEABILITY_STATUS_GROUP_LABELS[value as keyof typeof TRACEABILITY_STATUS_GROUP_LABELS]
    ?? COMPUTED_STATUS_METAS[value as ComputedStatus]?.label
    ?? value
}

/**
 * El Excel tiene que traer lo que el usuario está mirando.
 *
 * Antes sólo viajaban faena y fechas: con un filtro de estado o una búsqueda
 * aplicados, el archivo descargaba otro universo de filas que el de la tabla.
 */
function buildExportUrl(current: CurrentFilters): string {
  const params = new URLSearchParams()
  // Sin `faena` el export recorre todas las faenas visibles, que es lo que "todas" pide.
  if (current.faena && current.faena !== TRACEABILITY_ALL_WORKSITES) params.set("faena", current.faena)
  if (hasNonDefaultStatusFilter(current.estado)) params.set("estado", current.estado)
  if (current.categoria) params.set("categoria", current.categoria)
  if (current.solicitante) params.set("solicitante", current.solicitante)
  if (current.proveedor) params.set("proveedor", current.proveedor)
  if (current.q) params.set("q", current.q)
  if (current.desde) params.set("desde", current.desde)
  if (current.hasta) params.set("hasta", current.hasta)
  if (current.pendientes) params.set("pendientes", "true")
  if (current.ocPendiente) params.set("oc_pendiente", "true")
  const query = params.toString()
  return query
    ? `/api/bodega/trazabilidad/export?${query}`
    : "/api/bodega/trazabilidad/export"
}

export function ConsolidatedFilters({
  worksites,
  categories,
  requesters,
  suppliers,
  current,
}: Props) {
  useWorksiteFilterPresence()
  const { setFilter, setFilters, clearFilters } = useUrlFilters()
  const [searchValue, setSearchValue] = React.useState(current.q)

  React.useEffect(() => {
    setSearchValue(current.q)
  }, [current.q])

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setFilter("q", searchValue.trim())
  }

  /**
   * Chips de los filtros activos. La faena no lleva chip a propósito: su
   * selector está arriba mostrando cuál es, y la X del chip no podía
   * quitarla —la vista siempre necesita un alcance y el servicio volvía a
   * poner el de por defecto—, así que era un botón que no hacía nada.
   *
   * `inBar`: el estado y la búsqueda se leen en su control de la barra y no se repiten bajo ella. Categoría,
   * solicitante, proveedor, «solo pendientes» y fechas viven en «Más filtros»; `oc_pendiente` llega por enlace
   * desde un indicador: esos chips se quedan.
   */
  const chips: ActiveFilterChip[] = []

  if (hasNonDefaultStatusFilter(current.estado)) {
    chips.push({ key: "estado", label: "Estado", value: current.estado, displayValue: statusFilterLabel(current.estado), inBar: true })
  }
  if (current.categoria) {
    const catName = categories.find((c) => c.id === current.categoria)?.name ?? current.categoria
    chips.push({ key: "categoria", label: "Categoría", value: current.categoria, displayValue: catName })
  }
  if (current.solicitante) {
    const reqName = requesters.find((r) => r.id === current.solicitante)?.name ?? current.solicitante
    chips.push({ key: "solicitante", label: "Solicitante", value: current.solicitante, displayValue: reqName })
  }
  if (current.proveedor) {
    const supName = suppliers.find((s) => s.id === current.proveedor)?.name ?? current.proveedor
    chips.push({ key: "proveedor", label: "Proveedor", value: current.proveedor, displayValue: supName })
  }
  if (current.pendientes) {
    chips.push({ key: "pendientes", label: "Filtro", value: "true", displayValue: "Solo pendientes" })
  }
  // TR-F1: chip del filtro por OC con saldo por recibir (coherente con el KPI
  // "Esperando proveedor").
  if (current.ocPendiente) {
    chips.push({ key: "oc_pendiente", label: "OC", value: "true", displayValue: "OC pendiente de recepción" })
  }
  if (current.q) {
    chips.push({ key: "q", label: "Búsqueda", value: current.q, displayValue: `"${current.q}"`, inBar: true })
  }
  if (current.desde) {
    chips.push({ key: "desde", label: "Desde", value: current.desde, displayValue: current.desde })
  }
  if (current.hasta) {
    chips.push({ key: "hasta", label: "Hasta", value: current.hasta, displayValue: current.hasta })
  }

  // UIUX-82: cuántos filtros viven dentro de «Más filtros». Sin el contador, quien
  // volvía a la pantalla con tres filtros ocultos no sabía que veía un subconjunto
  // salvo leyendo los chips. Mismo criterio que `invoice-filters.tsx`: lo que ya se
  // lee en un control de la barra no cuenta.
  const overflowCount = chips.filter((chip) => !chip.inBar).length

  return (
      <ListingToolbar
        activeChips={chips}
        onRemoveChip={(key) => {
          if (key === "q") setSearchValue("")
          setFilter(key, "")
        }}
        onClearAll={() => {
          setSearchValue("")
          // La faena sobrevive al "limpiar": es el eje de la vista, no un filtro.
          clearFilters(["faena"])
        }}
        hasActiveFilters={chips.length > 0}
        activeCount={overflowCount}
        overflowTitle="Más filtros de seguimiento"
        overflowDescription="Categoría de producto, solicitante, proveedor, rango de fechas y pendientes para la faena activa."
        overflowFooter={false}
        overflowFilters={({ close }) => (
          <ConsolidatedFiltersAdvanced
            categories={categories}
            requesters={requesters}
            suppliers={suppliers}
            current={current}
            setFilters={setFilters}
            onApplied={close}
          />
        )}
        actions={
          // El nombre accesible empieza con el texto visible (WCAG 2.5.3).
          <ExportLink
            href={buildExportUrl(current)}
            ariaLabel="Exportar Excel del seguimiento con los filtros aplicados"
            className="shrink-0"
          />
        }
        search={
          <form onSubmit={handleSearchSubmit} className="flex w-full items-center gap-1.5 sm:w-auto">
            <div className="relative w-full sm:w-64">
              <MagnifyingGlass
                size={14}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-subtle)] pointer-events-none"
              />
              <Input
                type="search"
                placeholder="Buscar por código, ítem, OC..."
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                className="pl-8 text-xs"
                aria-label="Buscar en el seguimiento de solicitudes"
              />
            </div>
            {searchValue !== current.q && (
              <Button type="submit" variant="secondary" className="shrink-0 text-xs">
                Buscar
              </Button>
            )}
          </form>
        }
      >
        {/* Selector de faena. Con más de una faena visible la primera opción
            es "Todas las faenas", que es también el valor por defecto. */}
        <div className="flex items-center gap-1.5">
          <label htmlFor="filter-faena-select" className="text-xs font-semibold text-[var(--color-text)] whitespace-nowrap">
            Faena:
          </label>
          <Select
            value={current.faena}
            onValueChange={(val) => setFilter("faena", val)}
          >
            <SelectTrigger id="filter-faena-select" className="w-56 font-semibold" aria-label="Seleccionar faena">
              <SelectValue placeholder="Seleccionar faena" />
            </SelectTrigger>
            <SelectContent>
              {worksites.length > 1 && (
                <SelectItem value={TRACEABILITY_ALL_WORKSITES}>Todas las faenas</SelectItem>
              )}
              {worksites.map((w) => (
                <SelectItem key={w.id} value={w.id}>
                  {w.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Selector de Estado */}
        <Select
          value={current.estado || "en_curso"}
          onValueChange={(val) => setFilter("estado", val)}
        >
          <SelectTrigger className="w-48 text-xs" aria-label="Filtrar por estado">
            <SelectValue placeholder="En curso" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="en_curso">En curso</SelectItem>
            <SelectItem value="cerradas">Cerradas</SelectItem>
            <SelectItem value="todos">Todos los estados</SelectItem>
            {Object.entries(COMPUTED_STATUS_METAS).map(([key, meta]) => (
              <SelectItem key={key} value={key}>
                {meta.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </ListingToolbar>
  )
}
