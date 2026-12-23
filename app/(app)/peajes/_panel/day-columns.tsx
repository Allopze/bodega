"use client"

import * as React from "react"
import { ChartSection } from "@/components/charts/chart-section"
import { cn, formatCLP, formatQty } from "@/lib/utils"

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"]

/** Primer tope «redondo» que cubre el valor: 940.000 → 1 M. */
function ceiling(value: number) {
  const power = 10 ** Math.floor(Math.log10(value || 1))
  return [1, 2, 2.5, 4, 5, 8, 10].map((step) => step * power).find((top) => top >= value) ?? value
}
const axis = (value: number) =>
  value >= 1_000_000 ? `$${formatQty(value / 1_000_000)} M` : value >= 10_000 ? `$${formatQty(value / 1000)} mil` : formatCLP(value)

export function DayColumns({ month, monthName, days }: { month: string; monthName: string; days: { passes: number; amount: number }[] }) {
  const [active, setActive] = React.useState<number | null>(null)
  const weekday = (day: number) => new Date(`${month}-${String(day).padStart(2, "0")}T00:00:00Z`).getUTCDay()
  const describe = (day: number) => {
    const { passes, amount } = days[day - 1]!
    return `${WEEKDAYS[weekday(day)]} ${day}: ${formatCLP(amount)} en ${formatQty(passes)} ${passes === 1 ? "pasada" : "pasadas"}`
  }
  const highest = days.reduce((best, day, i) => (day.amount > days[best]!.amount ? i : best), 0)
  const top = ceiling(days[highest]!.amount)
  return (
    <ChartSection
      bare
      title={`Gasto por día de ${monthName}`}
      summary={
        <span className="tabular-nums">{active === null ? `El día más caro fue el ${describe(highest + 1)}` : `El ${describe(active)}`}</span>
      }
      data={{
        headers: ["Día", "Pasadas", "Gasto"],
        rows: days.map((day, i) => [`${WEEKDAYS[weekday(i + 1)]} ${i + 1}`, formatQty(day.passes), formatCLP(day.amount)]),
      }}
    >
      <div aria-hidden="true" className="pl-14" onPointerLeave={() => setActive(null)}>
        <div className="relative flex h-52 md:h-60">
          {[1, 0.5, 0].map((level) => (
            <div key={level} className="absolute inset-x-0 border-t border-[var(--color-border)]" style={{ bottom: `${level * 100}%` }}>
              <span className="absolute right-full -top-2.5 pr-2 text-xs whitespace-nowrap text-[var(--color-text-muted)]">{level ? axis(top * level) : "$0"}</span>
            </div>
          ))}
          {days.map((day, i) => (
            <div
              key={i}
              onPointerEnter={() => setActive(i + 1)}
              onPointerDown={() => setActive(i + 1)}
              className={cn("relative flex flex-1 items-end justify-center", [0, 6].includes(weekday(i + 1)) && "bg-[var(--color-surface-3)]")}
            >
              <div
                className={cn(
                  "w-[calc(100%-3px)] max-w-6 rounded-t-[var(--radius-xs)] bg-[var(--color-chart-1)] transition-[height,opacity] duration-[var(--duration-base)]",
                  active !== null && active !== i + 1 && "opacity-50",
                )}
                style={{ height: `${(day.amount / top) * 100}%` }}
              />
            </div>
          ))}
        </div>
        <div className="flex">
          {days.map((_, i) => (
            <span key={i} className="flex-1 pt-1.5 text-center text-xs text-[var(--color-text-muted)]">{weekday(i + 1) === 1 ? i + 1 : ""}</span>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-[var(--color-text-muted)]">Fondo gris: sábado y domingo.</p>
    </ChartSection>
  )
}
