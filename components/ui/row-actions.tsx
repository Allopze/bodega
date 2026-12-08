"use client"

import * as React from "react"
import { DotsThree } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

export interface RowAction {
  /** Texto visible del ítem. Es también su nombre accesible dentro del menú. */
  label: string
  onSelect: () => void
  icon?: React.ReactNode
  /**
  * `danger` pinta el ítem en `text-danger` y lo deja al final del menú, con
   * separador: es la acción que destruye o anula algo y nunca va junto a
   * «Editar». Abre su `ConfirmDialog` en el `onSelect` del llamador.
   */
  tone?: "default" | "danger"
  disabled?: boolean
  /** Se omite el ítem (permiso, estado de la fila) sin dejar un hueco. */
  hidden?: boolean
}

export interface RowActionsProps {
  /**
  * Identidad de la fila. El botón se anuncia como «Acciones de {label}»:
   * `label` no es la palabra «Acciones», es de quién son («usuario Ana
   * Pérez», «faena Norte»).
   */
  label: string
  actions: RowAction[]
  /**
  * Hasta cuántas acciones se pintan como botón directo en vez del menú «⋯».
   * Por defecto `0` (siempre menú). Con `1`, una fila que sólo tiene una
   * acción posible no gana un menú de un solo ítem. Por encima de `1` se
   * repiten botones por fila, que es justo lo que prohíbe TB4.
   */
  inlineLimit?: number
  align?: "start" | "end"
  className?: string
}

/**
 * Acciones de una fila de tabla (TB4): un único botón «⋯» con nombre accesible
 * «Acciones de {label}» y un menú con las acciones raras; las destructivas van
 * al final, en `text-danger`.
 *
 *   <RowActions
 *     label={`usuario ${user.fullName}`}
 *     actions={[
 *       { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => openEdit(user) },
 *       { label: "Eliminar", tone: "danger", icon: <Trash size={15} />, onSelect: () => setPending(user) },
 *     ]}
 *   />
 */
export function RowActions({ label, actions, inlineLimit = 0, align = "end", className }: RowActionsProps) {
  const visibleActions = React.useMemo(() => {
    const visible = actions.filter((action) => !action.hidden)
    return [
      ...visible.filter((action) => action.tone !== "danger"),
      ...visible.filter((action) => action.tone === "danger"),
    ]
  }, [actions])
  if (visibleActions.length === 0) return null

  if (visibleActions.length <= inlineLimit) {
    return (
      <div className={cn("flex items-center gap-1", className)}>
        {visibleActions.map((action, index) => (
          <Button
            key={`${action.label}-${index}`}
            type="button"
            variant="ghost"
            size="sm"
            disabled={action.disabled}
            onClick={action.onSelect}
            aria-label={`${action.label} ${label}`}
          >
            {action.icon}
            {action.label}
          </Button>
        ))}
      </div>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* `icon-sm`: 44 px en móvil y 30 px desde `sm:`. No `icon-mobile`, que
            mide 44 px también en escritorio: cada fila con «⋯» crecía y la
            densidad compacta de `DataTable` dejaba de serlo (revisión UI/UX
            2026-12-08, M1). Es la talla de los demás «⋯» de fila. */}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={cn("shrink-0", className)}
          aria-label={`Acciones de ${label}`}
        >
          <DotsThree size={20} weight="bold" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align}>
        {visibleActions.map((action, index) => {
          const danger = action.tone === "danger"
          const startsDanger = danger && visibleActions[index - 1]?.tone !== "danger"
          return (
            <React.Fragment key={`${action.label}-${index}`}>
              {startsDanger && <DropdownMenuSeparator />}
              <DropdownMenuItem
                className={cn(
                  "gap-2",
                  danger && "text-[var(--color-danger-ink)] focus:text-[var(--color-danger-ink)] data-highlighted:text-[var(--color-danger-ink)]",
                )}
                disabled={action.disabled}
                onSelect={() => action.onSelect()}
              >
                {action.icon}
                {action.label}
              </DropdownMenuItem>
            </React.Fragment>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
