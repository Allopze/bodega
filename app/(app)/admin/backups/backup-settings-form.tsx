"use client"

import { useState, useCallback } from "react"
import { Gear, Clock, CalendarDots, Warning, Hourglass } from "@phosphor-icons/react/dist/ssr"
import { updateBackupConfigAction } from "./actions"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import type { BackupConfig } from "@/lib/services/backups"

const FIELD_ICONS = {
  backupHour: Clock,
  retentionDays: CalendarDots,
  maxAgeHours: Warning,
  manualTimeoutMinutes: Hourglass,
} as const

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

const CHILE_HOUR_MINUTE = new Intl.DateTimeFormat("es-CL", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Santiago",
})

const DAY_MS = 86_400_000

/**
 * Hora de Chile de la próxima corrida a las `utcHour`:00 UTC.
 *
 * Antes se calculaba siempre sobre el 15 de enero (horario de verano, UTC−3):
 * en invierno (UTC−4) decía una hora de más. Ahora se mide en el instante real
 * de la próxima corrida, con la zona `America/Santiago` y su cambio de horario.
 */
export function chileHourOf(utcHour: number, now: number = Date.now()): string {
  const todayRun = now - (now % DAY_MS) + utcHour * 3_600_000
  const nextRun = todayRun > now ? todayRun : todayRun + DAY_MS
  return CHILE_HOUR_MINUTE.format(new Date(nextRun))
}

const FIELDS: FieldDef[] = [
  {
    key: "backupHour",
    label: "Hora del respaldo diario",
    unit: "h UTC",
    min: 0,
    max: 23,
    // UIUX-71: la descripción anterior decía «3 = madrugada Chile», y las 03:00
    // UTC son las 23:00–00:00 en Chile. La hora local se calcula, no se escribe
    // a mano, para que no vuelva a desfasarse con el horario de verano.
    description: "Se expresa en UTC. La equivalencia en hora de Chile se muestra al lado y cambia con el horario de verano.",
  },
  {
    key: "retentionDays",
    label: "Días de retención",
    unit: "días",
    min: 1,
    max: 365,
    description: "Los respaldos más antiguos se eliminan del servidor en la próxima corrida.",
  },
  {
    key: "maxAgeHours",
    label: "Alerta de antigüedad",
    unit: "h",
    min: 1,
    max: 168,
    description: "Si el último respaldo supera esta edad, se marca como crítico.",
  },
  {
    key: "manualTimeoutMinutes",
    label: "Timeout manual",
    unit: "min",
    min: 5,
    max: 120,
    description: "Tiempo máximo para un respaldo lanzado desde este panel.",
  },
]

/**
 * UIUX-71: la configuración llega del servidor.
 *
 * Antes se pedía en un `useEffect` al montar y, si esa lectura fallaba, la
 * sección entera desaparecía sin mensaje: el administrador no podía ver ni
 * corregir la política. La página ya la tenía cargada.
 */
export function BackupSettingsForm({ initialConfig }: { initialConfig: BackupConfig }) {
  const [config, setConfig] = useState<BackupConfig>(initialConfig)
  const [edited, setEdited] = useState<Partial<Record<NumericConfigKey, number>>>({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pendingKey, setPendingKey] = useState<NumericConfigKey | null>(null)
  const getValue = useCallback(
    (key: NumericConfigKey): number => {
      if (key in edited) return edited[key]!
      return config[key]
    },
    [config, edited],
  )
  const handleChange = useCallback((key: NumericConfigKey, value: number) => {
    setEdited((prev) => ({ ...prev, [key]: value }))
    setMessage(null)
  }, [])
  const save = useCallback(async (key: NumericConfigKey) => {
    const value = edited[key]
    if (value === undefined) return

    setSaving(true)
    setMessage(null)
    try {
      const result = await updateBackupConfigAction({ [key]: value })
      if (!result.ok) {
        setMessage({ ok: false, text: result.message })
        return
      }
      setConfig(result.config)
      setEdited((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
      setMessage({ ok: true, text: result.message })
    } finally {
      setSaving(false)
      setPendingKey(null)
    }
  }, [edited])
  const requestSave = useCallback((field: FieldDef) => {
    const value = edited[field.key]
    if (value === undefined) return
    // Bajar la retención borra respaldos en la próxima corrida: se avisa antes.
    if (field.key === "retentionDays" && value < config.retentionDays) {
      setPendingKey(field.key)
      return
    }
    void save(field.key)
  }, [config.retentionDays, edited, save])
  return (
    <section id="backup-settings" className="mb-5 scroll-mt-24 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-2 border-b border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3">
        <Gear size={16} className="text-[var(--color-text-muted)]" />
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Configuración de respaldos</h2>
      </div>

      <div className="p-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FIELDS.map((field) => {
            const Icon = FIELD_ICONS[field.key]
            const value = getValue(field.key)
            const dirty = field.key in edited && edited[field.key] !== config[field.key]
            const original = config[field.key]

            return (
              <div key={field.key} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5">
                  <Icon size={14} className="text-[var(--color-text-muted)]" />
                  <span className="text-xs font-medium text-[var(--color-text-secondary)]">
                    {field.label}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={field.min}
                    max={field.max}
                    value={value}
                    onChange={(e) => {
                      const val = e.target.value
                      if (val !== "" && !Number.isNaN(Number(val))) handleChange(field.key, Number(val))
                    }}
                    aria-label={field.label}
                    className="h-9 w-20 text-center font-mono tabular-nums"
                  />
                  <span className="text-xs text-[var(--color-text-muted)]">{field.unit}</span>

                  {dirty ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => requestSave(field)}
                      loading={saving}
                      disabled={saving || value < field.min || value > field.max}
                      className="ml-auto"
                    >
                      Guardar {field.label.toLowerCase()}
                    </Button>
                  ) : (
                    <span className="ml-auto text-2xs text-[var(--color-text-faint)] tabular-nums">
                      {original}
                    </span>
                  )}
                </div>

                {field.key === "backupHour" && (
                  // Depende de la fecha: el servidor y el navegador pueden quedar a ambos
                  // lados de la corrida de hoy, y eso no es un error de hidratación.
                  <p className="text-2xs leading-tight text-[var(--color-text)]" suppressHydrationWarning>
                    {String(value).padStart(2, "0")}:00 UTC = {chileHourOf(value)} en Chile
                  </p>
                )}
                <p className="text-2xs leading-tight text-[var(--color-text-muted)]">
                  {field.description}
                </p>
              </div>
            )
          })}
        </div>

        {message && (
          <p
            role={message.ok ? "status" : "alert"}
            className={`mt-3 text-xs ${message.ok ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"}`}
          >
            {message.text}
          </p>
        )}
      </div>

      <ConfirmDialog
        open={pendingKey === "retentionDays"}
        onOpenChange={(open) => { if (!open) setPendingKey(null) }}
        title="Reducir los días de retención"
        description={`Se eliminarán los respaldos de más de ${edited.retentionDays ?? config.retentionDays} días en la próxima corrida. Esta acción no se puede deshacer.`}
        confirmLabel="Reducir retención"
        variant="warning"
        loading={saving}
        onConfirm={() => { setPendingKey(null); void save("retentionDays") }}
      />
    </section>
  )
}
