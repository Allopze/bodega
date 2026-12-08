"use client"

import { Funnel } from "@phosphor-icons/react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import type { CrossFilterAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { cn } from "@/lib/utils"
import { markFichaOpenedByPush } from "./equipment-check-sheet"
import { FilterToggle } from "./filter-toggle"

/**
 * Celda «Equipo» de las tablas del Panel. El nombre es `VehicleIdentity` (código primero, en mono, y «Tipo · patente»
 * debajo; UI-TRV-2, la regla de `components/AGENTS.md`): el código es un enlace (al historial del equipo o a su ficha)
 * y el embudo de al lado filtra el panel por ese equipo (`x_equipo`). Son dos controles distintos a propósito: un
 * mismo elemento no navega y filtra a la vez. Debajo, la faena.
 *
 * El clic del mouse en el resto de la fila sigue filtrando (`CrossFilterRow`); el enlace y el embudo detienen la
 * propagación para no disparar también el de la fila.
 *
 * `stretched` hace del código el enlace de toda la tarjeta que lo contiene («stretched link»: su `::after` cubre el
 * primer ancestro con `relative`) y deja el embudo encima, como control hermano. Así la tarjeta entera abre el destino
 * sin ser un `role="link"` falso con botones dentro (M13, revisión 2026-12-08): clic, Enter y lector de pantalla van al
 * mismo `<a>` real, y Enter en el embudo sólo filtra.
 */
export function EquipmentCell({
  plate,
  code,
  type,
  sub,
  href,
  filterAction,
  linkTitle,
  scroll,
  stretched = false,
}: {
  plate: string
  code: string
  /** Tipo legible del equipo («Camión»): va debajo del código, junto a la patente. */
  type?: string | null
  /** Segunda línea: la faena. */
  sub?: string | null
  /** A dónde lleva el código. Sin `href` el código es texto. */
  href?: string | null
  /** Filtro del embudo. Sin acción no hay embudo. */
  filterAction?: CrossFilterAction
  linkTitle?: string
  /** `false` para un enlace que se queda en la misma pantalla (la ficha): no sube el scroll. */
  scroll?: boolean
  /** El enlace cubre el primer ancestro `relative` (la tarjeta móvil); el embudo queda por encima. */
  stretched?: boolean
}) {
  const name = code || plate || "Equipo"
  const router = useRouter()
  // `VehicleIdentity` no recibe `scroll`: con `scroll={false}` el clic se resuelve aquí, en captura, antes del `Link`.
  const onClickCapture = (event: React.MouseEvent<HTMLSpanElement>) => {
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null
    if (!anchor || scroll !== false || !href || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    // Sin `scroll` la celda sólo apunta a la ficha del equipo (Preventivo): la apertura cuenta como `push` de la ficha.
    markFichaOpenedByPush()
    router.push(href, { scroll: false })
  }
  return (
    <span className="flex min-w-0 items-start gap-1">
      <span className="min-w-0">
        <span
          onClickCapture={onClickCapture}
          onClick={(event) => event.stopPropagation()}
          // En el teléfono el código es un objetivo táctil de 44 px (como el embudo); desde `sm`, la fila densa de siempre.
          className={cn(
            "inline-flex min-h-8 items-center [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center sm:[&_a]:min-h-0",
            stretched && "[&_a]:after:absolute [&_a]:after:inset-0",
          )}
        >
          <VehicleIdentity code={code || null} plate={plate || null} type={type} href={href} linkLabel={linkTitle} />
        </span>
        {sub && <span className="block truncate text-2xs text-[var(--color-text-muted)]">{sub}</span>}
      </span>
      {filterAction && (
        <FilterToggle
          action={filterAction}
          aria-label={`Filtrar el panel por ${name}`}
          // El embudo se explica solo: el `title` repite su nombre accesible (y dice que el segundo clic lo quita).
          title={`Filtrar el panel por ${name}`}
          activeTitle={`Quitar el filtro de ${name}`}
          className={cn("min-h-11 min-w-11 shrink-0 justify-center text-[var(--color-text-muted)] sm:min-h-8 sm:min-w-8", stretched && "relative z-10")}
        >
          <Funnel size={14} weight="bold" aria-hidden />
        </FilterToggle>
      )}
    </span>
  )
}
