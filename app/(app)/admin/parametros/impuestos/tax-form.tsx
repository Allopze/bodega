"use client"

import * as React from "react"
import { Card } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { formatCLP, formatDate, formatPercent } from "@/lib/utils"
import { saveTaxVersionAction } from "./actions"
import { RateHistory, type RateVersionView } from "./rate-history"
import type { TaxKind } from "@/lib/settings/taxes"

/**
 * Tarjetas de IVA e IEC con alta de vigencias.
 *
 * Todo lo que se muestra llega ya resuelto por props desde el server component:
 * este archivo no puede importar `lib/settings/taxes.ts` (arrastra `@/db`) ni
 * leer la base. Lo único que hace por su cuenta es enviar el formulario y
 * refrescar la pantalla —la acción revalida la ruta— para que la vigencia recién
 * creada aparezca en «Próxima» y en el historial.
 */

export interface TaxCardView {
  kind: TaxKind
  label: string
  description: string
  /** `factor` se teclea y se lee en porcentaje; `clp_per_liter`, en pesos. */
  unit: "factor" | "clp_per_liter"
  value: number
  effectiveFrom: string | null
  fromFallback: boolean
  upcoming: RateVersionView | null
  versions: RateVersionView[]
}

export interface TaxGroupView {
  title: string
  description: string
  cards: TaxCardView[]
}

/** Valor de una tasa en su unidad visible (`0,19` → «19 %»). */
function formatRate(value: number, unit: TaxCardView["unit"]): string {
  return unit === "factor" ? formatPercent(value * 100, 2) : `${formatCLP(value)} / litro`
}

export function TaxForm({ groups, today }: { groups: TaxGroupView[]; today: string }) {
  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.title} className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold">{group.title}</h2>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">{group.description}</p>
          </div>
          <div className="space-y-4">
            {group.cards.map((card) => (
              <TaxCard key={card.kind} card={card} today={today} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function TaxCard({ card, today }: { card: TaxCardView; today: string }) {
  const [state, formAction, , fieldError, justSucceeded] = useFormAction<ActionState>(saveTaxVersionAction, {
    initialState: INITIAL_STATE,
  })
  // El resultado llega como estado (la acción no redirige): la revalidación de la acción repinta
  // «Próxima» y el historial. Sólo el error va a toast: el éxito lo dice el check del botón.
  React.useEffect(() => {
    if (!state.ok && state.message) toast.error(state.message)
  }, [state])

  const isPercent = card.unit === "factor"
  const valueId = `${card.kind}-value`
  const dateId = `${card.kind}-effectiveFrom`
  const noteId = `${card.kind}-note`

  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold">{card.label}</h3>
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">{card.description}</p>

      <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-[var(--color-text-subtle)]">Vigente</dt>
          <dd className="text-base font-semibold tabular-nums">
            {formatRate(card.value, card.unit)}
            <span className="ml-2 text-xs font-normal text-[var(--color-text-muted)]">
              {card.effectiveFrom
                ? `desde el ${formatDate(card.effectiveFrom)}`
                : card.fromFallback
                  ? "valor de respaldo: no hay una vigencia que cubra esta fecha"
                  : ""}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--color-text-subtle)]">Próxima vigencia</dt>
          <dd className="text-base font-semibold tabular-nums">
            {card.upcoming ? (
              <>
                {formatRate(card.upcoming.value, card.unit)}
                <span className="ml-2 text-xs font-normal text-[var(--color-text-muted)]">
                  desde el {formatDate(card.upcoming.effectiveFrom)}
                </span>
              </>
            ) : (
              <span className="text-sm font-normal text-[var(--color-text-muted)]">Sin programar</span>
            )}
          </dd>
        </div>
      </dl>

      <form
        action={formAction}
        className="mt-5 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[11rem_9rem_minmax(0,1fr)_auto]"
      >
        <input type="hidden" name="kind" value={card.kind} />
        <Field
          label="Rige desde"
          htmlFor={dateId}
          required
          error={fieldError("effectiveFrom")}
          helper="Sólo se agregan vigencias de hoy en adelante."
        >
          <DatePicker id={dateId} name="effectiveFrom" min={today} error={Boolean(fieldError("effectiveFrom"))} />
        </Field>
        <Field
          label={isPercent ? "IVA (%)" : "Valor (CLP/litro)"}
          htmlFor={valueId}
          required
          error={fieldError("value")}
          helper={isPercent ? "19 equivale a 0,19" : "Pesos por litro"}
        >
          <Input
            id={valueId}
            name="value"
            type="number"
            step="0.01"
            min={0}
            max={isPercent ? 100 : undefined}
            inputMode="decimal"
            required
            error={Boolean(fieldError("value"))}
          />
        </Field>
        <Field label="Nota" htmlFor={noteId} hint="Por qué cambia: ley, decreto o decisión interna" error={fieldError("note")}>
          <Input id={noteId} name="note" maxLength={200} />
        </Field>
        <SubmitButton label="Agregar vigencia" loadingLabel="Guardando…" variant="secondary" done={justSucceeded} />
      </form>

      <div className="mt-5">
        <h4 className="mb-2 text-xs font-semibold text-[var(--color-text-subtle)]">Historial de vigencias</h4>
        <RateHistory title={card.label} unit={card.unit} versions={card.versions} />
      </div>
    </Card>
  )
}
