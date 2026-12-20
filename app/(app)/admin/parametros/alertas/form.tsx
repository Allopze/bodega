"use client"

import { useEffect } from "react"
import Link from "next/link"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { countOf } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import type { AlertSettingSpec, AlertsSettings } from "@/lib/settings/alerts"
import { settingHelp } from "../number-field"
import { saveAlertsSettingsAction } from "./actions"

interface AlertsSettingsFormProps {
  current: AlertsSettings
  /** Clave, rango, predeterminado y rótulo de cada día de aviso: la pantalla no repite números. */
  specs: readonly AlertSettingSpec[]
  /** Sólo para nombrar la ventana de flota, que se edita en su propia pantalla. */
  fleetWarningDays: number
}

export function AlertsSettingsForm({ current, specs, fleetWarningDays }: AlertsSettingsFormProps) {
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(saveAlertsSettingsAction, {
    initialState: INITIAL_STATE,
    keep: specs.map((spec) => spec.key),
  })
  const kept = keptValues(state)

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} noValidate className="grid gap-4 xl:grid-cols-2 xl:items-start">
      {state.message && !state.ok && !state.fieldErrors && (
        <div role="alert" className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger-ink)] xl:col-span-2">
          {state.message}
        </div>
      )}

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Días antes del vencimiento</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Desde cuántos días antes se avisa «por vencer». Pasado el plazo, el aviso cambia a «vencido» y no depende de
          este número.
        </p>
        <FieldGroup className="gap-4">
          {specs.map((spec) => (
            <Field
              key={spec.key}
              label={`${spec.label} (días)`}
              htmlFor={spec.key}
              required
              helper={settingHelp({
                defaultText: countOf(spec.defaultValue, "día"),
                range: spec,
                unit: "días",
                extra: spec.description,
              })}
              error={fieldError(spec.key)}
            >
              <Input
                id={spec.key}
                name={spec.key}
                type="number"
                min={spec.min}
                max={spec.max}
                step={1}
                inputMode="numeric"
                required
                defaultValue={kept(spec.key) ?? String(current[spec.key])}
                error={!!fieldError(spec.key)}
                className="max-w-36"
              />
            </Field>
          ))}
        </FieldGroup>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Flota y licencias de conducir</h2>
        <p className="text-xs text-[var(--color-text-muted)]">
          Los documentos de los vehículos y las licencias de conducir avisan con otra ventana:{" "}
          <span className="font-medium text-[var(--color-text)]">{countOf(fleetWarningDays, "día")}</span>. Se edita en{" "}
          <Link href="/admin/flota-catalogos" className="font-semibold text-[var(--color-primary-ink)] hover:underline">
            Catálogos de flota
          </Link>
          , para que no existan dos números para el mismo aviso.
        </p>
      </Card>

      <SettingsFormFooter done={justSucceeded} className="xl:col-span-2" />
    </form>
  )
}
