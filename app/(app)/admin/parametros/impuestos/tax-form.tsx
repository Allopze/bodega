"use client"

import * as React from "react"
import { Plus } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { formatDate } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import { saveTaxVersionAction } from "./actions"
import { formatRate, RateHistory, type RateVersionView } from "./rate-history"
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

export function TaxForm({ groups, today }: { groups: TaxGroupView[]; today: string }) {
  return (
    <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
      {groups.map((group) => {
        // Un grupo con una sola tarjeta (el IVA) no repite su título: la tarjeta ya se llama igual y
        // lleva la explicación del grupo.
        const single = group.cards.length === 1
        return (
          <section key={group.title} className="space-y-3">
            {!single && (
              <div>
                <h2 className="text-sm font-semibold">{group.title}</h2>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">{group.description}</p>
              </div>
            )}
            <div className="space-y-4">
              {group.cards.map((card) => (
                <TaxCard
                  key={card.kind}
                  card={card}
                  today={today}
                  description={single ? group.description : card.description}
                  headingLevel={single ? 2 : 3}
                />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function TaxCard({
  card,
  today,
  description,
  headingLevel,
}: {
  card: TaxCardView
  today: string
  description: string
  headingLevel: 2 | 3
}) {
  const [open, setOpen] = React.useState(false)
  const [state, formAction, , fieldError] = useFormAction<ActionState>(
    async (prev, formData) => {
      const result = await saveTaxVersionAction(prev, formData)
      // La acción no redirige: la revalidación repinta «Próxima» y el historial. El resultado sale de la
      // vista (se cierra el diálogo), así que el éxito se avisa con un toast.
      if (result.ok) {
        setOpen(false)
        if (result.message) toast.success(result.message)
      } else if (result.message && !result.fieldErrors) {
        toast.error(result.message)
      }
      return result
    },
    { initialState: INITIAL_STATE, keep: ["value", "note"] },
  )
  const kept = keptValues(state)
  const [seenState, setSeenState] = React.useState(state)
  // Los errores de un envío anterior no se muestran al abrir el diálogo otra vez.
  const visibleFieldError = (name: string) => (state !== seenState ? fieldError(name) : undefined)

  function openDialog() {
    setSeenState(state)
    setOpen(true)
  }

  const Heading = `h${headingLevel}` as "h2" | "h3"
  const isPercent = card.unit === "factor"
  const valueId = `${card.kind}-value`
  const dateId = `${card.kind}-effectiveFrom`
  const noteId = `${card.kind}-note`

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <Heading className="text-sm font-semibold">{card.label}</Heading>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">{description}</p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={openDialog}>
          <Plus size={14} aria-hidden="true" />
          Nueva vigencia
        </Button>
      </div>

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

      <div className="mt-5">
        <h4 className="mb-2 text-xs font-semibold text-[var(--color-text-subtle)]">Historial de vigencias</h4>
        <RateHistory title={card.label} unit={card.unit} versions={card.versions} />
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form action={formAction} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>Nueva vigencia</DialogTitle>
              <DialogDescription>
                {card.label}: la tasa nueva rige desde la fecha que elijas, sólo hacia adelante.
              </DialogDescription>
            </DialogHeader>
            <input type="hidden" name="kind" value={card.kind} />
            <FieldGroup className="gap-4">
              <Field
                label="Rige desde"
                htmlFor={dateId}
                required
                error={visibleFieldError("effectiveFrom")}
                helper="Sólo se agregan vigencias de hoy en adelante."
              >
                <DatePicker id={dateId} name="effectiveFrom" min={today} error={Boolean(visibleFieldError("effectiveFrom"))} />
              </Field>
              <Field
                label={isPercent ? "IVA (%)" : "Valor (CLP por litro)"}
                htmlFor={valueId}
                required
                error={visibleFieldError("value")}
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
                  defaultValue={kept("value")}
                  error={Boolean(visibleFieldError("value"))}
                  className="max-w-48"
                />
              </Field>
              <Field
                label="Nota"
                htmlFor={noteId}
                required
                helper="Por qué cambia: ley, decreto o decisión interna."
                error={visibleFieldError("note")}
              >
                <Input
                  id={noteId}
                  name="note"
                  maxLength={200}
                  required
                  defaultValue={kept("note")}
                  error={Boolean(visibleFieldError("note"))}
                />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
              <SubmitButton label="Crear vigencia" loadingLabel="Guardando…" />
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
