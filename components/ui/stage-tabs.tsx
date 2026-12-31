"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import { ListingViews } from "@/components/ui/listing-views"

export interface StageTab {
  /** Valor del parámetro de la pestaña (`estado` por defecto); vacío = todas. Admite lista separada por comas. */
  value: string
  label: string
  count?: number
  tone?: "default" | "signal"
  /** Tono de señal sólo en el contador (trabajo pendiente), sin teñir la pestaña activa. */
  countTone?: "signal"
}

/**
 * Vistas de un listado resueltas con un solo parámetro de la URL (`estado` por defecto; `param`). La presentación y la
 * navegación son de `ListingViews`: aquí sólo se decide cuál está activa.
 *
 * Regla A5: el estado es *una* dimensión, así que se representa una sola vez. Donde hay estas pestañas no va además un
 * select de estado en la barra.
 */
export function StageTabs({
  tabs,
  ariaLabel,
  param = "estado",
  pageParam = "page",
  historyMode = "push",
}: {
  tabs: StageTab[]
  ariaLabel: string
  /** Parámetro de la URL que lleva la pestaña activa. */
  param?: string
  /** Parámetro de paginación de la lista: se quita al cambiar de pestaña. */
  pageParam?: string
  /**
   * Cómo entra cada pestaña al historial. `push` (por defecto) deja «Atrás» volver a la pestaña
   * anterior, que es lo que esperan Solicitudes, Compras y el resto. `replace` es para las
   * pestañas que sólo cambian la consulta (Registros): «Atrás» sale de la lista (UI-REG-10).
   */
  historyMode?: "push" | "replace"
}) {
  const current = useSearchParams().get(param) ?? ""
  return (
    <ListingViews
      ariaLabel={ariaLabel}
      historyMode={historyMode}
      pageKeys={[pageParam]}
      views={tabs.map(({ value, ...tab }) => ({ ...tab, key: value || "all", active: current === value, params: { [param]: value || null } }))}
    />
  )
}
