"use client"

import { CaretLeft, CaretRight } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { addDaysToPlainDate } from "@/lib/utils"

/**
 * Selector del día de la vista «Día»: ‹ anterior · fecha · siguiente ›. Cada gesto aplica de inmediato.
 * No deja pasar de `max` (hoy): no hay telemetría que mirar en el futuro.
 */
export function DayControl({ day, max, defaultDay }: { day: string; max: string; defaultDay: string }) {
  const { setFilter } = useUrlFilters()

  function go(next: string) {
    if (!next || next > max) return
    // El día por defecto (ayer) no viaja en la URL: así «hoy mismo» sigue siendo «ayer» mañana.
    setFilter("dia", next === defaultDay ? null : next)
  }

  return (
    <div role="group" aria-label="Día" className="flex items-center gap-1">
      <Button type="button" variant="secondary" size="icon" aria-label="Día anterior" onClick={() => go(addDaysToPlainDate(day, -1))}>
        <CaretLeft size={14} weight="bold" aria-hidden="true" />
      </Button>
      <DatePicker value={day} onChange={go} max={max} ariaLabel="Elegir el día" className="w-40 flex-none" />
      <Button type="button" variant="secondary" size="icon" aria-label="Día siguiente" disabled={day >= max} onClick={() => go(addDaysToPlainDate(day, 1))}>
        <CaretRight size={14} weight="bold" aria-hidden="true" />
      </Button>
    </div>
  )
}
