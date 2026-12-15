"use client"

import * as React from "react"
import { mechanicAppStateText, type MechanicAppState } from "@/lib/mantencion/app-connection"
import { cn } from "@/lib/utils"

/**
 * A quién se asigna una OT (crítica 2026-12-01, P1 y P10): primero los mecánicos (rol `mecanico`), de la faena del
 * equipo antes, luego el resto de ellos bajo «Otras faenas», cada uno con cuántas OT abiertas tiene hoy. Quienes sólo
 * tienen `mant:ot:execute` por otro rol (jefatura, supervisión, compras) van después, bajo «Otras personas que pueden
 * ejecutar órdenes». Quién aparece no cambia: es la lista de siempre (`listAssignableMechanics`, todo usuario activo con
 * `mant:ot:execute`); sólo cambia el orden y lo que se ve.
 *
 * Radios nativos dentro de un `fieldset` (el mismo patrón que «Estado del equipo»): Tab entra al grupo, las flechas
 * recorren las dos secciones (comparten `name`) y cada opción se nombra con la persona, sus faenas y su carga.
 */

export interface MechanicOption {
  id: string
  name: string
  worksiteNames: string[]
  /** Ids de sus faenas, en el orden de `worksiteNames`. Sin ellos no se puede agrupar por faena. */
  worksiteIds?: string[]
  /** OT abiertas que tiene asignadas hoy. */
  openWorkOrders?: number
  /** Tiene el rol de mecánico. Sin el dato (`undefined`) cuenta como mecánico: la lista de siempre no se separa. */
  isMechanicRole?: boolean
  /** Si tiene la app conectada y cuándo sincronizó (AV-7): lo que dice cómo le llega la orden. Sin el dato, no se dice nada. */
  appState?: MechanicAppState
}

/** Título del grupo de quienes sólo pueden ejecutar órdenes por otro rol (P10). */
export const OTHER_EXECUTORS_TITLE = "Otras personas que pueden ejecutar órdenes"

/** Separa a los mecánicos (rol `mecanico`) de quienes sólo tienen el permiso de ejecutar, conservando el orden de la lista. */
export function splitMechanicRole<T extends MechanicOption>(mechanics: readonly T[]): { mechanics: T[]; others: T[] } {
  return {
    mechanics: mechanics.filter((mechanic) => mechanic.isMechanicRole !== false),
    others: mechanics.filter((mechanic) => mechanic.isMechanicRole === false),
  }
}

/** «Sin OT abiertas», «1 OT abierta», «3 OT abiertas»; `null` si no se cargó la carga. */
export function mechanicLoadText(count: number | undefined): string | null {
  if (count === undefined) return null
  if (count === 0) return "Sin OT abiertas"
  return count === 1 ? "1 OT abierta" : `${count} OT abiertas`
}

/** Los de alguna de estas faenas primero (en el orden de la lista), el resto después. */
export function groupMechanicsByWorksite<T extends MechanicOption>(mechanics: readonly T[], worksiteIds: readonly string[]): { near: T[]; rest: T[] } {
  const wanted = new Set(worksiteIds)
  const near: T[] = []
  const rest: T[] = []
  for (const mechanic of mechanics) {
    if (mechanic.worksiteIds?.some((id) => wanted.has(id))) near.push(mechanic)
    else rest.push(mechanic)
  }
  return { near, rest }
}

/** «Cholguan», «Cholguan y Santa Fe», «Cholguan, Pacífico y Santa Fe». */
function namesText(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ""
  return `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`
}

export function MechanicPicker({
  mechanics, worksites, value, onChange, currentUserId = null, suggestedId = null, disabled = false,
}: {
  mechanics: readonly MechanicOption[]
  /** Faenas de la OT (o de las OT del lote): quienes son de ellas van primero. */
  worksites: ReadonlyArray<{ id: string; name: string }>
  value: string
  onChange: (id: string) => void
  /** El mecánico que ya la tiene (al reasignar): se rotula «actual». */
  currentUserId?: string | null
  /** Quien pidió la OT desde la app (MEC-OT-REQ, D26): se rotula «pidió la OT» para que se entienda por qué viene elegido. */
  suggestedId?: string | null
  disabled?: boolean
}) {
  const name = React.useId()
  const split = splitMechanicRole(mechanics)
  const { near, rest } = groupMechanicsByWorksite(split.mechanics, worksites.map((worksite) => worksite.id))
  const nearIds = new Set(worksites.map((worksite) => worksite.id))

  function option(mechanic: MechanicOption, showWorksites: boolean) {
    const load = mechanicLoadText(mechanic.openWorkOrders)
    const app = mechanicAppStateText(mechanic.appState)
    // En la sección de la faena sólo se nombran las faenas del lote que tiene (con varias), no todas las suyas.
    const shown = showWorksites
      ? mechanic.worksiteNames
      : worksites.length > 1 ? mechanic.worksiteNames.filter((_, index) => nearIds.has(mechanic.worksiteIds?.[index] ?? "")) : []
    return (
      <li key={mechanic.id}>
        <label
          className={cn(
            "flex min-h-11 cursor-pointer items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-1.5 sm:min-h-10",
            "hover:bg-[var(--color-surface-2)] has-[:checked]:border-[var(--color-primary-line)] has-[:checked]:bg-[var(--color-primary-tint)]",
            "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--color-primary)]",
            disabled && "cursor-not-allowed opacity-60",
          )}
        >
          <input
            type="radio"
            name={name}
            value={mechanic.id}
            checked={value === mechanic.id}
            onChange={() => onChange(mechanic.id)}
            disabled={disabled}
            className="h-4 w-4 shrink-0 accent-[var(--color-primary)] focus-visible:outline-none"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-[var(--color-text)]">
              {mechanic.name}
              {mechanic.id === currentUserId && <span className="text-[var(--color-text-muted)]"> (actual)</span>}
              {mechanic.id === suggestedId && <span className="text-[var(--color-text-muted)]"> (pidió la OT desde la app)</span>}
            </span>
            {shown.length > 0 && <span className="block truncate text-xs text-[var(--color-text-muted)]">{shown.join(", ")}</span>}
            {/* Sin app conectada la orden sólo le llega por correo: se dice con texto, no sólo con color. */}
            {app && <span className={cn("block text-xs", mechanic.appState?.connected ? "text-[var(--color-text-muted)]" : "font-medium text-[var(--color-signal-ink)]")}>{app}</span>}
          </span>
          {load && <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-[var(--color-text-muted)]">{load}</span>}
        </label>
      </li>
    )
  }

  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium text-[var(--color-text)]">
        Mecánico<span className="ml-0.5 text-[var(--color-danger)]" aria-hidden>*</span>
      </legend>
      {mechanics.length === 0 && (
        <p className="text-sm text-[var(--color-text-muted)]">No hay mecánicos activos que puedan ejecutar órdenes de trabajo.</p>
      )}
      {near.length > 0 && (
        <MechanicGroup title={`De ${namesText(worksites.filter((worksite) => near.some((mechanic) => mechanic.worksiteIds?.includes(worksite.id))).map((worksite) => worksite.name))}`}>
          {near.map((mechanic) => option(mechanic, false))}
        </MechanicGroup>
      )}
      {rest.length > 0 && (
        <MechanicGroup title={near.length > 0 ? "Otras faenas" : null} separated={near.length > 0}>
          {rest.map((mechanic) => option(mechanic, true))}
        </MechanicGroup>
      )}
      {split.others.length > 0 && (
        <MechanicGroup title={OTHER_EXECUTORS_TITLE} separated={split.mechanics.length > 0}>
          {split.others.map((mechanic) => option(mechanic, true))}
        </MechanicGroup>
      )}
    </fieldset>
  )
}

function MechanicGroup({ title, separated = false, children }: { title: string | null; separated?: boolean; children: React.ReactNode }) {
  const titleId = React.useId()
  return (
    <div
      role={title ? "group" : undefined}
      aria-labelledby={title ? titleId : undefined}
      className={cn(separated && "mt-3 border-t border-[var(--color-border)] pt-3")}
    >
      {title && <p id={titleId} className="mb-1.5 text-xs font-medium text-[var(--color-text-muted)]">{title}</p>}
      <ul className="grid gap-1.5">{children}</ul>
    </div>
  )
}
