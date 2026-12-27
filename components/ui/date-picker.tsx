"use client"

import * as React from "react"
import { DayPicker } from "react-day-picker"
// El locale de react-day-picker trae el de date-fns más las etiquetas accesibles
// de la navegación; el de date-fns solo dejaba las flechas en inglés.
import { es } from "react-day-picker/locale"
import { CalendarBlank, CaretDown, CaretLeft, CaretRight } from "@phosphor-icons/react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn, todayInChile } from "@/lib/utils"
import { formatDate } from "@/lib/utils"
import { parseLocalDate, localDateToISO } from "@/lib/sst/date"

// ─── Props ────────────────────────────────────────────────────────────────────

export interface DatePickerProps {
  /** ISO 'YYYY-MM-DD' string (controlled). */
  value?:       string
  /** Called with ISO 'YYYY-MM-DD' string on selection. */
  onChange?:    (iso: string) => void
  /** Default value for uncontrolled / FormData usage. */
  defaultValue?: string
  /** `name` attribute for the hidden input (FormData / server actions). */
  name?:        string
  id?:          string
  placeholder?: string
  disabled?:    boolean
  error?:       boolean
  /** ISO 'YYYY-MM-DD' — earliest selectable date. */
  min?:         string
  /** ISO 'YYYY-MM-DD' — latest selectable date. */
  max?:         string
  className?:   string
  /** Nombre accesible del campo; cuando hay valor se anuncia junto a la fecha. */
  ariaLabel?:   string
  /**
   * El mes y el año se eligen en listas, además de las flechas. Para fechas lejanas, como un nacimiento: sin esto hay que
   * retroceder mes a mes. Sin `min` ni `max` ofrece los últimos 100 años.
   */
  monthYearSelect?: boolean
  /**
   * `Field` lo inyecta apuntando al mensaje de error o al texto de ayuda. Hay
   * que declararlo y reenviarlo: las props van destructuradas, así que sin esto
   * el clon de `Field` se perdía y el error nunca se anunciaba.
   */
  "aria-describedby"?: string
}

// ─── Component ────────────────────────────────────────────────────────────────

export function DatePicker({
  value,
  onChange,
  defaultValue,
  name,
  id,
  placeholder = "Seleccionar fecha",
  disabled,
  error,
  min,
  max,
  className,
  ariaLabel,
  monthYearSelect = false,
  "aria-describedby": ariaDescribedBy,
}: DatePickerProps) {
  // When uncontrolled (FormData usage), keep internal state
  const [internalValue, setInternalValue] = React.useState(defaultValue ?? "")
  const iso     = value !== undefined ? value : internalValue
  const setIso  = onChange ?? setInternalValue

  const [open, setOpen] = React.useState(false)

  // Convert ISO → Date for DayPicker (local timezone, no UTC shift)
  const selected: Date | undefined = iso ? parseLocalDate(iso) : undefined
  const fromDate: Date | undefined = min  ? parseLocalDate(min)  : undefined
  const toDate:   Date | undefined = max  ? parseLocalDate(max)  : undefined
  // Sin valor, el calendario abre en el mes de hoy (acotado al rango). Abrir en
  // el mes del mínimo dejaba a la vista un mes casi entero deshabilitado cuando
  // el mínimo queda lejos, como en una carga de otro día con 62 días de margen.
  const today = parseLocalDate(todayInChile())
  const initialMonth = selected
    ?? (fromDate && today < fromDate ? fromDate : toDate && today > toDate ? toDate : today)

  function handleSelect(date: Date | undefined) {
    // Pulsar el día ya elegido lo «deselecciona» (react-day-picker llama con `undefined`): es confirmarlo. Se cierra sin tocar
    // el valor —este selector no se vacía desde el calendario; para eso está `ClearableDatePicker`— y sin avisar un cambio.
    if (date) setIso(localDateToISO(date))
    setOpen(false)
  }

  const displayLabel = iso ? formatDate(parseLocalDate(iso)) : ""

  return (
    <>
      {/* Hidden input for FormData / server actions */}
      {name && <input type="hidden" name={name} value={iso} />}

      <Popover open={open} onOpenChange={disabled ? undefined : setOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={open}
            // Sin `aria-invalid`: no está permitido en role=button. El estado de
            // error se comunica por el borde rojo más el mensaje al que apunta
            // `aria-describedby` — que antes se perdía y no se anunciaba nunca.
            aria-describedby={ariaDescribedBy}
            aria-label={ariaLabel
              ? `${ariaLabel}${displayLabel ? `: ${displayLabel}` : ""}`
              : displayLabel || placeholder}
            className={cn(
              // Match Input / SelectTrigger exactly
              "flex h-11 sm:h-9 w-full items-center justify-between gap-2 rounded-(--radius-lg)",
              "border border-[var(--color-border-control)] bg-[var(--color-surface)]",
              "px-3.5 py-1.5 text-sm text-[var(--color-text)]",
              "transition-[border-color,box-shadow,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
              "hover:border-[var(--color-border-control-hover)]",
              "focus-visible:outline-none focus-visible:border-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-primary-line)]",
              "disabled:cursor-not-allowed disabled:opacity-50",
              // Emil: press feedback
              "active:scale-[0.99]",
              !displayLabel && "text-[var(--color-text-subtle)]",
              error && "border-[var(--color-danger)] focus-visible:border-[var(--color-danger)] focus-visible:ring-[var(--color-danger-line)]",
              className,
            )}
          >
            <span className="truncate">{displayLabel || placeholder}</span>
            <CalendarBlank
              className="h-4 w-4 shrink-0 text-[var(--color-text-subtle)]"
              weight="regular"
            />
          </button>
        </PopoverTrigger>

        {/*
          Al abrir, el foco va al día elegido (o a hoy) y no al primer botón del
          calendario: `autoFocus` de DayPicker lo enfoca al montar, y Radix no
          mueve el foco porque ya está dentro del contenido. Así las flechas
          mueven entre días y Esc devuelve el foco al disparador (UI-TRV-14).
        */}
        <PopoverContent
          className="w-auto p-0"
          align="start"
        >
          <DayPicker
            mode="single"
            locale={es}
            selected={selected}
            onSelect={handleSelect}
            startMonth={fromDate}
            endMonth={toDate}
            disabled={[
              ...(fromDate ? [{ before: fromDate }] : []),
              ...(toDate   ? [{ after:  toDate   }] : []),
            ]}
            defaultMonth={initialMonth}
            captionLayout={monthYearSelect ? "dropdown" : "label"}
            autoFocus
            // Sin días del mes vecino: se podían elegir creyendo estar en el mes
            // mostrado, y su texto al 35 % de opacidad no cumplía contraste (UI-TRV-15).
            fixedWeeks
            classNames={{
              root:         "p-3 select-none",
              months:       "flex flex-col",
              month:        "space-y-3",
              month_caption: "flex items-center justify-between px-1",
              caption_label: cn(
                "text-sm font-semibold text-[var(--color-text)] capitalize",
                monthYearSelect && "flex h-11 items-center gap-1 px-2 sm:h-8",
              ),
              dropdowns:    "flex items-center gap-1",
              // La lista nativa va transparente encima del texto: el foco se dibuja en el conjunto.
              dropdown_root: cn(
                "relative inline-flex rounded-[var(--radius-sm)] hover:bg-[var(--color-surface-2)]",
                "has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-offset-1 has-[select:focus-visible]:outline-[var(--color-primary)]",
              ),
              dropdown:     "absolute inset-0 w-full cursor-pointer text-base opacity-0",
              nav:          "flex items-center gap-1",
              button_previous: cn(
                "h-11 w-11 sm:h-7 sm:w-7 flex items-center justify-center rounded-[var(--radius-sm)]",
                "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]",
                "transition-colors duration-[var(--duration-fast)]",
                "disabled:opacity-40 disabled:pointer-events-none",
              ),
              button_next: cn(
                "h-11 w-11 sm:h-7 sm:w-7 flex items-center justify-center rounded-[var(--radius-sm)]",
                "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]",
                "transition-colors duration-[var(--duration-fast)]",
                "disabled:opacity-40 disabled:pointer-events-none",
              ),
              month_grid:   "w-full border-collapse",
              weekdays:     "flex",
              weekday:      "w-11 sm:w-10 text-center text-xs font-medium text-[var(--color-text-subtle)] py-1",
              week:         "flex mt-1",
              day:          "p-0",
              day_button: cn(
                // Emil: 40px cells, press scale, no scale(0) entrances
                "h-11 w-11 sm:h-10 sm:w-10 flex items-center justify-center text-sm rounded-[var(--radius-sm)]",
                "transition-[background-color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
                "hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]",
                "active:scale-[0.93]",
                "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-primary)]",
              ),
              selected:     "!bg-[var(--color-primary)] !text-white rounded-[var(--radius-sm)]",
              today:        "font-semibold ring-1 ring-[var(--color-primary-line)] rounded-[var(--radius-sm)]",
              outside:      "text-[var(--color-text-muted)]",
              disabled:     "opacity-35 pointer-events-none",
              hidden:       "invisible",
            }}
            components={{
              Chevron: ({ orientation }) => {
                const Icon = orientation === "left" ? CaretLeft : orientation === "down" ? CaretDown : CaretRight
                return <Icon className="h-3.5 w-3.5" weight="bold" />
              },
            }}
          />
        </PopoverContent>
      </Popover>
    </>
  )
}
