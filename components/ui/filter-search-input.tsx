"use client"

import { MagnifyingGlass } from "@phosphor-icons/react"
import { Input } from "@/components/ui/input"
import { useSearchText } from "@/lib/hooks/use-search-text"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

export interface FilterSearchInputProps {
  /** Parámetro de URL que escribe. */
  param?: string
  placeholder?: string
  ariaLabel?: string
  /** Parámetros de paginación que se borran al cambiar la búsqueda. */
  pageKeys?: string[]
  /** `null`: sólo al salir de la caja o con Enter, para lo que se compara exacto (un folio, una patente). */
  debounceMs?: number | null
  className?: string
}

/**
 * Input de búsqueda sincronizado con la URL, con rebote.
 *
 * Existe porque el buscador del `TopBar` filtra en memoria **la página que el
 * servidor ya mandó**: una coincidencia que vive en la página 3 no aparece
 * nunca, y "no lo encuentro" se vuelve indistinguible de "no existe". Las
 * pantallas que consultan con `textSearchSql` usan este input y se registran en
 * `ROUTES_WITH_OWN_SEARCH` para no mostrar dos buscadores con semánticas
 * distintas.
 */
export function FilterSearchInput({
  param = "q",
  placeholder = "Buscar...",
  ariaLabel = "Buscar",
  pageKeys = ["page"],
  debounceMs = 350,
  className = "h-11 sm:h-8 w-full sm:w-64 pl-8",
}: FilterSearchInputProps) {
  const { getFilter, updateParams } = useUrlFilters()
  const search = useSearchText(getFilter(param), (text) => updateParams((params) => {
    if (text) params.set(param, text)
    else params.delete(param)
    for (const key of pageKeys) params.delete(key)
  }), debounceMs)

  return (
    <div className="relative flex w-full items-center sm:w-auto">
      <MagnifyingGlass
        size={14}
        aria-hidden
        className="pointer-events-none absolute left-2.5 shrink-0 text-[var(--color-text-subtle)]"
      />
      <Input
        type="search"
        {...search}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={className}
      />
    </div>
  )
}
