"use client"

import * as React from "react"
import { GearSix, List, TextAlignJustify } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

/**
 * Los controles de presentación de una `DataTable` (densidad y columnas). La tabla los arma con su propio estado y, si
 * recibe `toolbar`, se los entrega a la barra por contexto: es la misma instancia, no una copia que haya que sincronizar.
 */
export const TableControlsContext = React.createContext<React.ReactNode>(null)

export type Density = "comfortable" | "compact"

const DENSITY_KEY = "table-density"
// `storage` sólo se dispara en OTRAS pestañas: sin un evento propio, cambiar la densidad no movía a las demás tablas de
// la misma página.
const DENSITY_EVENT = "table-density-change"

function getDensitySnapshot(): Density {
  if (typeof window === "undefined") return "comfortable"
  return localStorage.getItem(DENSITY_KEY) === "compact" ? "compact" : "comfortable"
}

function subscribeDensity(onChange: () => void) {
  window.addEventListener("storage", onChange)
  window.addEventListener(DENSITY_EVENT, onChange)
  return () => {
    window.removeEventListener("storage", onChange)
    window.removeEventListener(DENSITY_EVENT, onChange)
  }
}

function setDensity(value: Density) {
  localStorage.setItem(DENSITY_KEY, value)
  window.dispatchEvent(new Event(DENSITY_EVENT))
}

export function useTableDensity(): Density {
  return React.useSyncExternalStore(subscribeDensity, getDensitySnapshot, () => "comfortable" as Density)
}

const DENSITY_OPTIONS = [
  { value: "comfortable", label: "Cómodo", Icon: List },
  { value: "compact", label: "Compacto", Icon: TextAlignJustify },
] as const

/** Umbral desde el que la densidad cambia algo perceptible. Por debajo, el control sería adorno: la tabla entra completa igual. */
export const DENSITY_MIN_ROWS = 8

/**
 * La `DataTable` lo pinta sola. Suelto es sólo para una barra que no puede ir en `toolbar` porque su tabla se desmonta sin
 * filas: va en `actions` con la cantidad de filas, y la tabla lleva `hideDensityToggle`. La preferencia es una para todas.
 */
export function DensityToggle({ rows }: { rows: number }) {
  const density = useTableDensity()
  if (rows < DENSITY_MIN_ROWS) return null
  return (
    <div
      role="group"
      aria-label="Densidad de la tabla"
      className="hidden rounded-(--radius) border border-[var(--color-border-control)] bg-[var(--color-surface)] p-0.5 sm:inline-flex"
    >
      {DENSITY_OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => setDensity(value)}
          aria-label={label}
          title={label}
          aria-pressed={density === value}
          className={cn(
            "inline-flex h-6 w-8 items-center justify-center rounded-[calc(var(--radius)-2px)] transition-colors duration-(--duration-fast) pointer-coarse:min-h-11 pointer-coarse:min-w-11",
            density === value
              ? "bg-[var(--color-surface-2)] text-[var(--color-text)]"
              : "text-[var(--color-text-subtle)] hover:text-[var(--color-text)]",
          )}
        >
          <Icon size={16} aria-hidden />
        </button>
      ))}
    </div>
  )
}

/**
 * Menú «Columnas». Un `DropdownMenu` no sirve aquí: Radix navega las flechas sólo entre `role="menuitem"` y encierra Tab
 * dentro del contenido, así que las casillas nativas quedaban fuera de los dos mecanismos y el teclado no podía marcar
 * ninguna (UIUX-44). En un `Popover` Tab recorre los controles y Space/Enter marcan cada casilla.
 */
export function ColumnsMenu({ columns, visibleKeys, onToggle, onReset, className }: {
  columns: readonly { key: string; label: string }[]
  visibleKeys: ReadonlySet<string>
  onToggle: (key: string) => void
  /** Sólo donde la vista se guarda en la URL (`viewKey`). */
  onReset?: () => void
  className?: string
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className={cn("h-11 text-xs sm:h-8", className)}>
          <GearSix size={14} className="mr-1" aria-hidden />
          Columnas
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3">
        <p className="mb-2 text-xs font-medium text-[var(--color-text-subtle)]">Columnas visibles</p>
        <div className="space-y-1.5">
          {columns.map((column) => (
            <Checkbox
              key={column.key}
              id={`col-${column.key}`}
              label={column.label}
              checked={visibleKeys.has(column.key)}
              onChange={() => onToggle(column.key)}
            />
          ))}
        </div>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="mt-2 w-full rounded-[var(--radius)] px-2 py-1.5 text-xs text-[var(--color-text-subtle)] transition-colors hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
          >
            Restablecer vista
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}
