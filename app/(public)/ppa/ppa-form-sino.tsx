"use client"

import { Check } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"

interface SiNoProps {
  value: "" | "si" | "no"
  onChange: (v: "si" | "no") => void
  name: string
  /** Marca una respuesta como "de riesgo" (detiene el trabajo) → afordancia roja. */
  dangerOn?: "si" | "no"
}

export function SiNo({ value, onChange, name, dangerOn }: SiNoProps) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {(["si", "no"] as const).map((opt) => {
        const active = value === opt
        const danger = active && dangerOn === opt
        return (
          <button
            key={opt}
            type="button"
            data-pressable
            aria-pressed={active}
            onClick={() => onChange(opt)}
            className={cn(
              // `min-h-11`: blanco táctil de 44 px con guantes (UIUX-125). El
              // texto va en `text-white` sobre `--color-primary`: `primary-ink`
              // es oscuro y dejaba la respuesta elegida en 1,97:1 (UIUX-14).
              "flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 py-3 text-base font-medium capitalize",
              active
                ? danger
                  ? "border-[var(--color-danger)] bg-[var(--color-danger)] text-white"
                  : "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
                : "border-[var(--color-border)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)]",
            )}
            data-testid={`${name}-${opt}`}
          >
            {active && <Check size={18} weight="bold" aria-hidden className="shrink-0" />}
            {opt === "si" ? "Sí" : "No"}
          </button>
        )
      })}
    </div>
  )
}
