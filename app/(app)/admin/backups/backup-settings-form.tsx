"use client"

import { useMemo, useState, type FormEvent } from "react"
import { Gear } from "@phosphor-icons/react/dist/ssr"
import { updateBackupConfigAction } from "./actions"
import { chileHourToUtcHour, utcHourToChileHour } from "./backup-hour"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useOperation } from "@/lib/hooks/use-operation"
import type { BackupConfig } from "@/lib/services/backups"

/** Sólo los campos numéricos de BackupConfig (los destinos son boolean/text). */
type NumericConfigKey = "backupHour" | "retentionDays" | "maxAgeHours" | "manualTimeoutMinutes"

interface FieldDef {
  key: NumericConfigKey
  label: string
  unit: string
  min: number
  max: number
  description: string
}

const FIELDS: FieldDef[] = [
  {
    key: "backupHour",
    label: "Hora del respaldo diario",
    unit: "h, hora de Chile",
    min: 0,
    max: 23,
    // La hora se pide y se muestra en hora de Chile; al guardar se convierte a la
    // hora UTC que lee el cron (`chileHourToUtcHour`). Se dice cómo se mueve con
    // el cambio de horario en vez de mostrar una conversión que envejece.
    description: "Se guarda según el horario vigente de Chile; con el cambio de horario de verano se desplaza una hora.",
  },
  {
    key: "retentionDays",
    label: "Días que se conservan",
    unit: "días",
    min: 1,
    max: 365,
    description: "Los respaldos más antiguos se eliminan del servidor en la próxima corrida.",
  },
  {
    key: "maxAgeHours",
    label: "Alerta por antigüedad",
    unit: "horas",
    min: 1,
    max: 168,
    description: "Si el último respaldo supera esta edad, se marca como crítico.",
  },
  {
    key: "manualTimeoutMinutes",
    label: "Tiempo máximo del respaldo manual",
    unit: "minutos",
    min: 5,
    max: 120,
    description: "Lo que puede tardar un respaldo lanzado desde esta pantalla antes de darse por fallido.",
  },
]

/** Lo que muestra la pantalla de cada campo: la hora, en Chile; el resto, tal cual se guarda. */
function displayValue(config: BackupConfig, key: NumericConfigKey): number {
  return key === "backupHour" ? utcHourToChileHour(config.backupHour) : config[key]
}

function toDraft(config: BackupConfig): Record<NumericConfigKey, string> {
  return Object.fromEntries(FIELDS.map((f) => [f.key, String(displayValue(config, f.key))])) as Record<NumericConfigKey, string>
}

/**
 * Errores de todos los campos a la vez (D2): un entero dentro del rango. Un campo
 * vacío no se interpreta como 0: se pide.
 */
export function validateBackupDraft(draft: Record<NumericConfigKey, string>): Partial<Record<NumericConfigKey, string>> {
  const errors: Partial<Record<NumericConfigKey, string>> = {}
  for (const field of FIELDS) {
    const raw = draft[field.key].trim()
    const value = Number(raw)
    if (raw === "") errors[field.key] = "Completa este campo"
    else if (!Number.isInteger(value) || value < field.min || value > field.max) {
      errors[field.key] = `Escribe un número entero entre ${field.min} y ${field.max}.`
    }
  }
  return errors
}

/**
 * UIUX-71: la configuración llega del servidor (antes se pedía en un `useEffect`
 * y, si fallaba, la sección desaparecía sin mensaje).
 *
 * Un solo formulario con un solo «Guardar cambios» (antes cada campo traía su
 * propio botón, que sólo aparecía al editarlo y dejaba un número suelto sin
 * etiqueta). Se envían únicamente los campos que cambiaron, así que una hora
 * que no se tocó no se reconvierte ni se mueve con el horario de verano.
 */
export function BackupSettingsForm({ initialConfig }: { initialConfig: BackupConfig }) {
  const [config, setConfig] = useState<BackupConfig>(initialConfig)
  const [draft, setDraft] = useState(() => toDraft(initialConfig))
  const [errors, setErrors] = useState<Partial<Record<NumericConfigKey, string>>>({})
  const [confirmRetention, setConfirmRetention] = useState(false)
  const operation = useOperation()

  const saved = useMemo(() => toDraft(config), [config])
  const dirtyKeys = FIELDS.filter((f) => draft[f.key].trim() !== saved[f.key]).map((f) => f.key)
  const dirty = dirtyKeys.length > 0

  function change(key: NumericConfigKey, value: string) {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setErrors((prev) => {
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
    operation.setMessage("")
  }

  function discard() {
    setDraft(saved)
    setErrors({})
    operation.setMessage("")
  }

  function save() {
    const payload: Partial<Record<NumericConfigKey, number>> = {}
    for (const key of dirtyKeys) {
      const value = Number(draft[key])
      payload[key] = key === "backupHour" ? chileHourToUtcHour(value) : value
    }
    operation.run(
      async () => {
        const result = await updateBackupConfigAction(payload)
        if (result.ok) {
          setConfig(result.config)
          setDraft(toDraft(result.config))
        }
        return result
      },
      () => undefined,
    )
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dirty) return
    const found = validateBackupDraft(draft)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    // Bajar la retención borra respaldos en la próxima corrida: se avisa antes.
    if (dirtyKeys.includes("retentionDays") && Number(draft.retentionDays) < config.retentionDays) {
      setConfirmRetention(true)
      return
    }
    save()
  }

  return (
    <section id="backup-settings" className="mb-5 scroll-mt-24 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-2 border-b border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3">
        <Gear size={16} className="text-[var(--color-text-muted)]" />
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Configuración de respaldos</h2>
      </div>

      <form noValidate onSubmit={submit} className="p-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FIELDS.map((field) => (
            <Field
              key={field.key}
              label={field.label}
              htmlFor={`backup-${field.key}`}
              required
              helper={field.description}
              error={errors[field.key]}
            >
              <div className="flex items-center gap-2">
                <Input
                  id={`backup-${field.key}`}
                  type="number"
                  inputMode="numeric"
                  min={field.min}
                  max={field.max}
                  value={draft[field.key]}
                  onChange={(e) => change(field.key, e.target.value)}
                  required
                  aria-required="true"
                  error={!!errors[field.key]}
                  // La hora de Chile se mide con el reloj: servidor y navegador pueden quedar a
                  // ambos lados de la corrida de hoy, y eso no es un error de hidratación.
                  suppressHydrationWarning
                  className="w-24 font-mono tabular-nums"
                />
                <span className="text-xs text-[var(--color-text-muted)]">{field.unit}</span>
              </div>
            </Field>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!dirty} loading={operation.pending} done={operation.justSucceeded}>
            Guardar cambios
          </Button>
          <Button type="button" variant="secondary" disabled={!dirty || operation.pending} onClick={discard}>
            Descartar cambios
          </Button>
          {!dirty && !operation.justSucceeded && (
            <span className="text-xs text-[var(--color-text-muted)]">Cambia un valor para poder guardar.</span>
          )}
        </div>

        {operation.message && (
          <p role="alert" className="mt-3 text-xs text-[var(--color-danger-ink)]">{operation.message}</p>
        )}
      </form>

      <ConfirmDialog
        open={confirmRetention}
        onOpenChange={setConfirmRetention}
        title="Reducir los días de retención"
        description={`Se eliminarán los respaldos de más de ${draft.retentionDays} días en la próxima corrida. Esta acción no se puede deshacer.`}
        confirmLabel="Reducir retención"
        variant="warning"
        loading={operation.pending}
        onConfirm={() => { setConfirmRetention(false); save() }}
      />
    </section>
  )
}
