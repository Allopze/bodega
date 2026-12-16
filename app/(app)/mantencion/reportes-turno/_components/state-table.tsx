"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import type { IntakeMarkResult } from "@/lib/services/prevention-inspections/paper-intake-types"
import { markNeedsConfirm, markOf, type MarkState, type ReviewFormState, type StateGroupDef } from "@/lib/services/prevention-inspections/paper-intake-form"

const OPTIONS: { value: IntakeMarkResult; label: string; selected: string }[] = [
  { value: "conforming", label: "Normal", selected: "border-[var(--color-success-line)] bg-[var(--color-success-tint)] text-[var(--color-success-ink)]" },
  { value: "non_conforming", label: "Falla", selected: "border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] text-[var(--color-danger-ink)]" },
  { value: "not_applicable", label: "N.A.", selected: "border-[var(--color-border-control-hover)] bg-[var(--color-surface-2)] text-[var(--color-text)]" },
]

/**
 * Normal / Falla / N.A. de una celda del papel. Tres botones de 44 px en el teléfono; tocar de nuevo la
 * opción elegida la deja sin responder (para corregir una propuesta equivocada sin tener que elegir otra).
 */
function MarkToggle({ label, value, onChange }: {
  /** Nombre accesible del grupo: «Luces, camión». */
  label: string
  value: IntakeMarkResult | null
  onChange: (next: IntakeMarkResult | null) => void
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-1">
      {OPTIONS.map((option) => {
        const active = value === option.value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(active ? null : option.value)}
            className={cn(
              "inline-flex h-11 min-w-14 items-center justify-center rounded-[var(--radius-md)] border px-2 text-xs font-medium sm:h-8 sm:min-w-12",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-primary)]",
              active
                ? cn(option.selected, "font-semibold")
                : "border-[var(--color-border-control)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)]",
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Las filas de estado del equipo. Cada fila lleva el control del camión y, si el equipo lleva acoplado,
 * el del acoplado. Lo que el lector no pudo decidir queda sin responder y resaltado «Revisar»: la persona
 * lo resuelve mirando la foto. Lo mismo con una fila que las observaciones contradicen o proponen (lleva su
 * aviso debajo hasta que la persona la toca). Una falla abre un comentario.
 */
export function StateTable({ groups, state, acopladoUsed, onMark }: {
  groups: readonly StateGroupDef[]
  state: Pick<ReviewFormState, "marks">
  /** El papel trae algo en la columna del acoplado: sólo entonces sus filas sin responder piden revisión. */
  acopladoUsed: boolean
  onMark: (itemId: string, patch: Partial<MarkState>) => void
}) {
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <section key={group.sectionId} aria-label={group.title}>
          <h3 className="mb-1 text-eyebrow text-[var(--color-text-subtle)]">{group.title}</h3>
          <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
            {group.rows.map((row) => {
              const camion = markOf(state, row.id)
              const acoplado = row.acopladoId ? markOf(state, row.acopladoId) : null
              const awaitingConfirm = markNeedsConfirm(camion)
              const toReview = camion.result === null || awaitingConfirm || (acopladoUsed && acoplado !== null && acoplado.result === null)
              const failing = [
                camion.result === "non_conforming" ? { id: row.id, mark: camion, who: "camión" } : null,
                row.acopladoId && acoplado?.result === "non_conforming" ? { id: row.acopladoId, mark: acoplado, who: "acoplado" } : null,
              ].filter((entry): entry is { id: string; mark: MarkState; who: string } => entry !== null)
              return (
                <li
                  key={row.id}
                  data-review={toReview ? "true" : undefined}
                  className={cn("px-3 py-2", toReview && "bg-[var(--color-warning-tint)]")}
                >
                  <div className="grid grid-cols-1 items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="text-sm text-[var(--color-text)]">{row.label}</span>
                      {toReview && <span className="shrink-0 text-xs font-semibold text-[var(--color-warning-ink)]">Revisar</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-16 text-xs text-[var(--color-text-subtle)] sm:sr-only">Camión</span>
                      <MarkToggle label={`${row.label} Camión`} value={camion.result} onChange={(result) => onMark(row.id, { result })} />
                    </div>
                    {row.acopladoId && acoplado && (
                      <div className="flex items-center gap-2">
                        <span className="w-16 text-xs text-[var(--color-text-subtle)] sm:sr-only">Acoplado</span>
                        <MarkToggle label={`${row.label} Acoplado`} value={acoplado.result} onChange={(result) => onMark(row.acopladoId as string, { result })} />
                      </div>
                    )}
                  </div>
                  {awaitingConfirm && <p className="mt-1 text-xs text-[var(--color-warning-ink)]">{camion.note}</p>}
                  {failing.map((entry) => (
                    <Input
                      key={entry.id}
                      aria-label={`Comentario de la falla: ${row.label} (${entry.who})`}
                      placeholder={`Qué falla (${entry.who}), si el papel lo dice`}
                      value={entry.mark.comment}
                      maxLength={500}
                      onChange={(event) => onMark(entry.id, { comment: event.target.value })}
                      className="mt-1.5"
                    />
                  ))}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** Cabecera de la sección con el atajo para completar lo que sigue sin responder. */
export function StateTableActions({ unanswered, falla, onFillNormal }: {
  unanswered: number
  falla: number
  onFillNormal: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-[var(--color-text-subtle)]" aria-live="polite">
        {unanswered === 0 ? "Todas las filas tienen respuesta" : `${unanswered} ${unanswered === 1 ? "fila sin responder" : "filas sin responder"}`}
        {falla > 0 && <span className="text-[var(--color-danger-ink)]">{` · ${falla} en falla`}</span>}
      </p>
      <Button type="button" size="sm" variant="secondary" disabled={unanswered === 0} onClick={onFillNormal}>
        Marcar como Normal las filas sin responder
      </Button>
    </div>
  )
}
