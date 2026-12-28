"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { useUrlNavigation } from "@/lib/hooks/use-url-navigation"

export interface UseUrlFiltersOptions {
  debounceMs?: number
  pageKey?: string
  resetPageKeys?: string[]
  scroll?: boolean
}

export function useUrlFilters(options: UseUrlFiltersOptions = {}) {
  const { debounceMs = 350, pageKey = "page", resetPageKeys, scroll = false } = options
  const paginationKeys = React.useMemo(
    () => Array.from(new Set([pageKey, ...(resetPageKeys ?? [])])),
    [pageKey, resetPageKeys],
  )
  const pathname = usePathname()
  // Mientras la URL nueva se resuelve en el servidor la lista sigue mostrando la
  // anterior sin decir nada: `isPending` deja a quien lo quiera marcarla
  // (`aria-busy`). Es opcional: nadie está obligado a leerlo.
  const { searchParams, isPending, navigate } = useUrlNavigation({ scroll })

  /** Cambia los parámetros a mano, sin soltar la página: para lo que `setFilter` y `setFilters` no expresan (paginar, una clave que depende de otra). */
  const updateParams = React.useCallback(
    (change: (params: URLSearchParams) => void) => navigate((params) => {
      change(params)
      const query = params.toString()
      return query ? `${pathname}?${query}` : pathname
    }),
    [navigate, pathname],
  )

  const setFilters = React.useCallback(
    (patch: Record<string, string | null | undefined>) => updateParams((params) => {
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined && value !== null && value !== "" && value !== "_all") {
          params.set(key, value)
        } else {
          params.delete(key)
        }
      }
      for (const key of paginationKeys) params.delete(key)
    }),
    [updateParams, paginationKeys],
  )

  const setFilter = React.useCallback(
    (key: string, value: string | null | undefined) => setFilters({ [key]: value }),
    [setFilters],
  )

  const clearFilters = React.useCallback(
    (keysToKeep: string[] = []) => {
      // `onClick={clearFilters}` es el uso natural en un botón, y ahí el primer
      // argumento es el evento del DOM, no una lista de claves: el `for...of`
      // lanzaba "keysToKeep is not iterable" y el botón "Limpiar filtros" no
      // limpiaba nada. Pasaba en las seis pantallas que lo entregan directo
      // (inspecciones, incidentes, permisos, capacitación, competencias y EPP
      // preventivo); lo destapó e2e/prevencion-inspecciones.spec.ts.
      const keys = Array.isArray(keysToKeep) ? keysToKeep : []
      updateParams((params) => {
        for (const key of Array.from(params.keys())) {
          if (!keys.includes(key) || !params.get(key)) params.delete(key)
        }
      })
    },
    [updateParams],
  )

  const getFilter = React.useCallback(
    (key: string, defaultValue = "") => searchParams.get(key) ?? defaultValue,
    [searchParams],
  )

  return {
    searchParams,
    getFilter,
    setFilter,
    setFilters,
    updateParams,
    clearFilters,
    debounceMs,
    isPending,
  }
}
