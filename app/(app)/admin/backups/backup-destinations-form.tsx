"use client"

import { useState } from "react"
import Link from "next/link"
import { Cloud, HardDrives } from "@phosphor-icons/react/dist/ssr"
import { updateBackupConfigAction, probeCloudreveBackupAction } from "./actions"
import type { BackupConfig } from "@/lib/services/backups"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { useOperation } from "@/lib/hooks/use-operation"

interface Props {
  initialConfig: BackupConfig
  /** Carpeta del servidor donde queda la copia local; vacía si no se pudo determinar. */
  localPath: string
}

export function BackupDestinationsForm({ initialConfig, localPath }: Props) {
  const [config, setConfig] = useState<BackupConfig>(initialConfig)
  const [pathDraft, setPathDraft] = useState(initialConfig.cloudreveBackupsPath)
  const [probe, setProbe] = useState<{ ok: boolean; message: string } | null>(null)
  const toggle = useOperation()
  const folder = useOperation()
  const test = useOperation()

  function applyConfig(operation: ReturnType<typeof useOperation>, input: Partial<BackupConfig>) {
    operation.run(
      async () => {
        const result = await updateBackupConfigAction(input)
        if (result.ok) {
          setConfig(result.config)
          setPathDraft(result.config.cloudreveBackupsPath)
        }
        return result
      },
      () => undefined,
    )
  }

  function testConnection() {
    setProbe(null)
    test.run(async () => {
      const result = await probeCloudreveBackupAction()
      setProbe(result)
      return { ok: true }
    }, () => undefined)
  }

  const pathDirty = pathDraft.trim() !== config.cloudreveBackupsPath
  return (
    <section id="backup-destinations" className="mb-5 scroll-mt-24 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-2 border-b border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3">
        <Cloud size={16} className="text-[var(--color-text-muted)]" />
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Destinos de respaldo</h2>
      </div>

      <div className="space-y-5 p-4">
        {/* Local: siempre activo; la carpeta la fija quien administra el servidor. */}
        <div className="flex items-start gap-3">
          <HardDrives size={16} className="mt-0.5 shrink-0 text-[var(--color-text-muted)]" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-[var(--color-text)]">Disco del servidor</span>
              <Badge variant="success" size="sm">Siempre activo</Badge>
            </div>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Cada respaldo se guarda en una carpeta del servidor que define quien lo administra.
              {localPath && <> Carpeta actual: <code className="font-mono">{localPath}</code>.</>}
            </p>
          </div>
        </div>

        {/* Cloudreve */}
        <div className="flex items-start gap-3">
          <Cloud size={16} className="mt-0.5 shrink-0 text-[var(--color-text-muted)]" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="cloudreve-enabled" className="text-sm font-medium text-[var(--color-text)]">
                Copiar también a Cloudreve
              </label>
              <Switch
                id="cloudreve-enabled"
                label="Copiar también a Cloudreve"
                checked={config.cloudreveBackupsEnabled}
                disabled={toggle.pending}
                onCheckedChange={(checked) => applyConfig(toggle, { cloudreveBackupsEnabled: checked })}
              />
            </div>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Usa las credenciales de{" "}
              <Link href="/admin/almacenamiento" className="font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline">
                Almacenamiento de documentos
              </Link>
              . Si la copia falla, el respaldo se marca como fallido.
            </p>
            {toggle.message && <p role="alert" className="mt-2 text-xs text-[var(--color-danger-ink)]">{toggle.message}</p>}

            {config.cloudreveBackupsEnabled && (
              <form
                noValidate
                className="mt-3 max-w-md"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (pathDirty) applyConfig(folder, { cloudreveBackupsPath: pathDraft })
                }}
              >
                <Field label="Carpeta en Cloudreve" htmlFor="cloudreve-folder" helper="Se crea si no existe.">
                  <Input
                    id="cloudreve-folder"
                    value={pathDraft}
                    disabled={folder.pending}
                    onChange={(e) => setPathDraft(e.target.value)}
                    className="font-mono"
                  />
                </Field>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button type="submit" size="sm" disabled={!pathDirty} loading={folder.pending} done={folder.justSucceeded}>
                    Guardar cambios
                  </Button>
                  {/* Después de guardar: la prueba usa la carpeta ya guardada. */}
                  <Button type="button" size="sm" variant="secondary" onClick={testConnection} loading={test.pending} disabled={pathDirty}
                    title={pathDirty ? "Guarda la carpeta para probar con ella" : undefined}>
                    Probar conexión
                  </Button>
                </div>
                {folder.message && <p role="alert" className="mt-2 text-xs text-[var(--color-danger-ink)]">{folder.message}</p>}
              </form>
            )}
            {(probe || test.message) && (
              <p role={probe?.ok === false || test.message ? "alert" : "status"}
                className={`mt-2 text-xs ${probe?.ok ? "text-[var(--color-success-ink)]" : "text-[var(--color-danger-ink)]"}`}>
                {probe?.message ?? test.message}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
