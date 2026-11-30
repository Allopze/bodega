"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { useRouter, useSearchParams } from "next/navigation"
import { FilterToolbar, type ActiveFilterChip } from "@/components/ui/filter-toolbar"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { OptionSelect } from "@/components/ui/option-select"
import { DatePicker } from "@/components/ui/date-picker"
import { formatDate } from "@/lib/utils"
import { MOVEMENT_TYPE_LABELS } from "./movement-labels"
import { ALL_WORKSITES } from "./faena-scope"
import type { BodegaView } from "./bodega-view-tabs"

export interface BodegaFiltersProps {
  view: BodegaView
  worksites: Array<{ id: string; name: string }>
  products?: Array<{ id: string; name: string }>
  /** Bodega propia del usuario: la faena en que arranca la pantalla. */
  ownWorksiteId?: string
  current: {
    q?: string
    /** Faena efectiva ya resuelta: `""` significa todas las visibles. */
    faena?: string
    tipo?: string
    producto?: string
    desde?: string
    hasta?: string
    /** Stock: sólo lo agotado con pedidos por llegar (aviso "Sin stock con demanda"). */
    demanda?: boolean
  }
}

const TYPE_OPTIONS = Object.entries(MOVEMENT_TYPE_LABELS).map(([value, label]) => ({ value, label }))

/** Parámetros que sólo tienen sentido en una vista: "Limpiar" y el cambio de
 *  vista los borran para que ninguna pantalla quede filtrada por un control que
 *  no está en ella. */
const VIEW_PARAMS = ["tipo", "producto", "desde", "hasta", "page", "kardex_page"]

/**
 * Filtros de Bodega, sincronizados con la URL y aplicados en el servidor.
 *
 * Antes el filtrado era en memoria sobre lo ya cargado: en el kardex, que está
 * paginado en el servidor, buscar sólo miraba la página en pantalla.
 */
export function BodegaFilters({ view, worksites, products = [], ownWorksiteId = "", current }: BodegaFiltersProps) {
  useWorksiteFilterPresence()
  const router = useRouter()
  const searchParams = useSearchParams()

  function setFilter(key: string, value: string) {
    const params = new URLSearchParams(Array.from(searchParams.entries()))
    if (value) params.set(key, value)
    else params.delete(key)
    params.delete("page")
    params.delete("kardex_page")
    const qs = params.toString()
    router.replace(qs ? `/bodega?${qs}` : "/bodega", { scroll: false })
  }

  function clearAll() {
    const params = new URLSearchParams()
    const vista = searchParams.get("vista")
    if (vista) params.set("vista", vista)
    const qs = params.toString()
    router.replace(qs ? `/bodega?${qs}` : "/bodega", { scroll: false })
  }

  // `inBar`: búsqueda, faena, tipo y producto se leen en su control de la barra. «Mostrar: Sin stock con demanda» llega
  // por el aviso de Stock y el período vive en «Más filtros»: esos chips se quedan.
  const chips: ActiveFilterChip[] = []
  if (current.q) {
    chips.push({ key: "q", label: "Búsqueda", value: current.q, displayValue: current.q, inBar: true })
  }
  // Fuera de la bodega propia el chip de faena cuenta como filtro (quitarlo vuelve a ella), pero el selector ya dice
  // cuál se está mirando («Todas las faenas» incluida): no se repite bajo la barra.
  const faena = current.faena ?? ""
  if (faena !== ownWorksiteId) {
    const worksite = worksites.find((item) => item.id === faena)
    if (worksite) chips.push({ key: "faena", label: "Faena", value: worksite.id, displayValue: worksite.name, inBar: true })
    else if (!faena && ownWorksiteId) {
      chips.push({ key: "faena", label: "Faena", value: ALL_WORKSITES, displayValue: "Todas las faenas", inBar: true })
    }
  }
  if (view === "stock" && current.demanda) {
    chips.push({ key: "demanda", label: "Mostrar", value: "1", displayValue: "Sin stock con demanda" })
  }
  if (view === "kardex") {
    if (current.tipo) {
      chips.push({
        key: "tipo",
        label: "Tipo",
        value: current.tipo,
        displayValue: MOVEMENT_TYPE_LABELS[current.tipo] ?? current.tipo,
        inBar: true,
      })
    }
    if (current.producto) {
      const product = products.find((item) => item.id === current.producto)
      chips.push({
        key: "producto",
        label: "Producto",
        value: current.producto,
        displayValue: product?.name ?? current.producto,
        // El select de producto sólo se pinta si hay productos.
        inBar: products.length > 0,
      })
    }
    if (current.desde) {
      chips.push({ key: "desde", label: "Desde", value: current.desde, displayValue: formatDate(current.desde) })
    }
    if (current.hasta) {
      chips.push({ key: "hasta", label: "Hasta", value: current.hasta, displayValue: formatDate(current.hasta) })
    }
  }

  // Período en "Más filtros" (A2): quedan 4 filtros a la vista en Movimientos
  // (búsqueda, faena, tipo, producto) y el rango, con su contador, aparte.
  const periodActive = view === "kardex" ? Number(Boolean(current.desde)) + Number(Boolean(current.hasta)) : 0

  return (
    <FilterToolbar
      activeChips={chips}
      activeCount={periodActive}
      overflowFilters={view === "kardex" ? (
        <>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--color-text-muted)]">Movimientos desde</span>
            <DatePicker
              ariaLabel="Movimientos desde"
              placeholder="Desde"
              className="h-11 w-full text-sm"
              value={current.desde ?? ""}
              onChange={(iso) => setFilter("desde", iso)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--color-text-muted)]">Movimientos hasta</span>
            <DatePicker
              ariaLabel="Movimientos hasta"
              placeholder="Hasta"
              className="h-11 w-full text-sm"
              value={current.hasta ?? ""}
              onChange={(iso) => setFilter("hasta", iso)}
            />
          </div>
        </>
      ) : undefined}
      onRemoveChip={(key) => setFilter(key, "")}
      onClearAll={clearAll}
      hasActiveFilters={chips.length > 0}
    >
      <FilterSearchInput
        param="q"
        pageKeys={VIEW_PARAMS.filter((key) => key === "page" || key === "kardex_page")}
        placeholder={view === "kardex" ? "Buscar movimiento..." : "Buscar producto o SKU..."}
        ariaLabel="Buscar en bodega"
      />

      <OptionSelect
        aria-label="Filtrar por faena"
        className="h-11 w-full text-xs sm:h-8 sm:w-52"
        emptyLabel="Todas las faenas"
        options={worksites.map((worksite) => ({ value: worksite.id, label: worksite.name }))}
        value={faena}
        // "Todas" viaja explícito en la URL: sin el centinela, borrar el
        // parámetro devolvería a la bodega propia y no habría cómo ver el resto.
        onValueChange={(value) => setFilter("faena", value || (ownWorksiteId ? ALL_WORKSITES : ""))}
      />

      {view === "kardex" && (
        <>
          <OptionSelect
            aria-label="Filtrar por tipo de movimiento"
            className="h-11 w-full text-xs sm:h-8 sm:w-48"
            emptyLabel="Todos los tipos"
            options={TYPE_OPTIONS}
            value={current.tipo ?? ""}
            onValueChange={(value) => setFilter("tipo", value)}
          />
          {products.length > 0 && (
            <OptionSelect
              aria-label="Filtrar por producto"
              className="h-11 w-full text-xs sm:h-8 sm:w-52"
              emptyLabel="Todos los productos"
              options={products.map((product) => ({ value: product.id, label: product.name }))}
              value={current.producto ?? ""}
              onValueChange={(value) => setFilter("producto", value)}
            />
          )}
        </>
      )}
    </FilterToolbar>
  )
}
