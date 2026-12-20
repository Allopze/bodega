"use client"

import { useEffect, useState } from "react"
import { CheckCircle, HardDrives, LockKey, WarningCircle } from "@phosphor-icons/react/dist/ssr"
import { toast } from "@/lib/toast"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE } from "@/lib/form-state"
import { useOperation } from "@/lib/hooks/use-operation"
import type { CloudreveAdminStatus } from "@/lib/services/cloudreve/settings"
import {
  clearCloudreveStorageAction,
  saveCloudreveStorageAction,
  testCloudreveConnectionAction,
} from "./actions"
import { useFormAction } from "@/lib/hooks/use-form-action"

interface CloudreveStorageFormProps {
  /** Deliberately safe DTO: no username, password ni URL efectiva. */
  status: CloudreveAdminStatus
}

const SOURCE_LABELS = {
  system_settings: "guardada desde esta pantalla",
  environment: "definida en el servidor",
  missing: "sin configurar",
} as const

const BACKEND_LABELS = { filesystem: "Disco del servidor", cloudreve: "Cloudreve" } as const

export function CloudreveStorageForm({ status }: CloudreveStorageFormProps) {
  const [usernameInput, setUsernameInput] = useState("")
  const [passwordInput, setPasswordInput] = useState("")
  const [sstPathInput, setSstPathInput] = useState("")
  // Los campos de secreto son no controlados y React los vacía al terminar; su espejo controlado
  // se vacía acá, o las casillas «Borrar…» quedarían deshabilitadas junto a campos vacíos. Sólo el
  // error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  const [state, formAction, , , justSucceeded] = useFormAction(saveCloudreveStorageAction, { initialState: INITIAL_STATE })
  useEffect(() => {
    if (state.ok) {
      setUsernameInput("")
      setPasswordInput("")
      setSstPathInput("")
    } else if (state.message) {
      toast.error(state.message)
    }
  }, [state])
  const [backend, setBackend] = useState<"filesystem" | "cloudreve">(status.backend.value)
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  // `feedback: "toast"` notifica con el mensaje que devuelve la acción. Con el
  // modo "message" (el default) el hook reemplaza el texto por un literal de
  // guardado, y una prueba exitosa terminaba mostrándose como error.
  const connection = useOperation({ feedback: "toast" })
  useEffect(() => {
    setBackend(status.backend.value)
  }, [status.backend.value])
  function handleTest() {
    connection.run(testCloudreveConnectionAction)
  }
  async function handleClear() {
    if (clearing) return
    setClearing(true)
    try {
      const result = await clearCloudreveStorageAction()
      if (result.ok) {
        toast.success(result.message)
        setConfirmClearOpen(false)
      } else {
        toast.error(result.message)
      }
    } finally {
      setClearing(false)
    }
  }
  const credentialsConfigured = status.baseUrl.configured
    && status.fields.username.configured
    && status.fields.password.configured
  const visualStatus = backend === "cloudreve" && !credentialsConfigured
    ? {
        icon: WarningCircle,
        title: "Cloudreve activo, pero sin credenciales completas",
        description: "Los archivos no se podrán leer ni escribir en Cloudreve hasta que configures la URL, el usuario y la contraseña.",
        className: "border-[var(--color-warning)] bg-[var(--color-warning-tint)] text-[var(--color-warning-ink)]",
      }
    : backend === "cloudreve"
      ? {
          icon: CheckCircle,
          title: "Documentos SST en Cloudreve (carpeta compartida de Chome)",
          description: "Las cargas y descargas pasan por la cuenta de Cloudreve configurada.",
          className: "border-[var(--color-success)] bg-[var(--color-success-tint)] text-[var(--color-success-ink)]",
        }
      : {
          icon: HardDrives,
          title: "Documentos SST en el disco del servidor",
          description: "Es la forma histórica: los archivos viven en el almacenamiento del propio servidor.",
          className: "border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-text)]",
        }
  const StatusIcon = visualStatus.icon
  return (
    <div className="space-y-6">
      <section role="status" className={`rounded-[var(--radius-xl)] border p-4 ${visualStatus.className}`}>
        <h2 className="flex items-center gap-2 font-semibold">
          <StatusIcon size={18} />
          {visualStatus.title}
        </h2>
        <p className="mt-1 text-sm">{visualStatus.description}</p>
        <p className="mt-2 flex items-center gap-1 text-xs opacity-90">
          <LockKey size={14} aria-hidden />
          Credenciales: {SOURCE_LABELS[status.fields.username.configured ? status.fields.username.source : "missing"]}
          {" · "}Los archivos se guardan en: {BACKEND_LABELS[status.backend.value]} ({SOURCE_LABELS[status.backend.source]})
        </p>
        {status.hasStoredSettings && (
          <div className="mt-3 flex justify-end">
            <Button type="button" variant="secondary" size="sm" onClick={() => setConfirmClearOpen(true)} disabled={clearing}>
              Restaurar configuración del servidor
            </Button>
          </div>
        )}
      </section>

      {!status.canStoreSecrets && (
        <section role="alert" className="rounded-[var(--radius-xl)] border border-[var(--color-danger)] bg-[var(--color-danger-tint)] p-4 text-[var(--color-danger-ink)]">
          <h2 className="font-semibold">Falta el cifrado de credenciales en el servidor</h2>
          <p className="mt-1 text-sm">
            Sin la clave de cifrado no se puede guardar el usuario ni la contraseña: el guardado se rechaza
            en vez de dejar credenciales en texto plano. Pide a TI que la configure en el servidor.
          </p>
        </section>
      )}

      {backend === "cloudreve" && (
        <section className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4 text-sm text-[var(--color-text-muted)]">
          Antes de activar Cloudreve, pide a TI que migre los archivos existentes. Mientras no se migren,
          los documentos previos seguirán leyéndose del disco del servidor.
        </section>
      )}

      <form action={formAction} noValidate>
        <div className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-[var(--shadow-card)]">
          <div className="mb-5">
            <h2 className="text-h2 text-[var(--color-text)]">Conexión con Cloudreve</h2>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Los valores existentes no se cargan ni se envían al navegador: déjalos vacíos para conservarlos
              y marca «Borrar» sólo si quieres retirarlos.
            </p>
          </div>

          <FieldGroup>
            <Field label="URL base de Cloudreve" htmlFor="cr-base-url" helper="Sin /dav al final, por ejemplo https://cloudreve.chome.cl. Vacío conserva la actual.">
              <Input id="cr-base-url" name="baseUrl" type="text" placeholder="https://cloudreve.chome.cl" autoComplete="off" className="max-w-md" />
            </Field>

            <Field label="Usuario (correo de la cuenta de Cloudreve)" htmlFor="cr-username" helper={status.fields.username.configured ? "Vacío conserva el actual." : "Aún no está configurado."}>
              <Input id="cr-username" name="username" type="text" placeholder="usuario@chome.cl" autoComplete="off" onChange={(event) => setUsernameInput(event.currentTarget.value)} className="max-w-md" />
            </Field>
            {/* Sólo hay algo que borrar si vino de esta pantalla: con el valor
            heredado del `.env` el borrado no tendría efecto alguno. */}
            {status.fields.username.source === "system_settings" && (
              <Checkbox id="cr-clear-username" name="clearUsername" value="on" disabled={usernameInput.length > 0} label="Borrar el usuario persistido" />
            )}

            <Field label="Contraseña" htmlFor="cr-password" helper={status.fields.password.configured ? "Déjala vacía para conservar la actual." : "Escribe la contraseña generada por Cloudreve."}>
              <Input id="cr-password" name="password" type="password" placeholder="••••••••" autoComplete="new-password" onChange={(event) => setPasswordInput(event.currentTarget.value)} className="max-w-md" />
            </Field>
            {status.fields.password.source === "system_settings" && (
              <Checkbox id="cr-clear-password" name="clearPassword" value="on" disabled={passwordInput.length > 0} label="Borrar la contraseña persistida" />
            )}

            <Field label="Carpeta de la biblioteca en Cloudreve" htmlFor="cr-sst-path" helper="Vacío conserva la actual. «/» usa la raíz de una cuenta acotada a la carpeta de la plataforma.">
              <Input id="cr-sst-path" name="sstPath" type="text" placeholder="/" autoComplete="off" onChange={(event) => setSstPathInput(event.currentTarget.value)} className="max-w-md" />
            </Field>
            {status.sstPath.source === "system_settings" && (
              <Checkbox id="cr-clear-sst-path" name="clearSstPath" value="on" disabled={sstPathInput.length > 0} label="Borrar la carpeta guardada (volver a la predeterminada)" />
            )}

            {/* En angosto se apila: en una fila los radios dejaban la explicación en ~100 px. */}
            <div role="radiogroup" aria-labelledby="cr-backend-label" className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <p id="cr-backend-label" className="text-sm font-medium text-[var(--color-text)]">Dónde se guardan los archivos</p>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  Aplica al guardar y llega a todos los procesos del servidor en menos de 10 segundos.
                  Los archivos ya guardados no se mueven solos. Activar Cloudreve exige URL, usuario y contraseña.
                </p>
              </div>
              <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
                <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
                  <input type="radio" name="backend" value="filesystem" checked={backend === "filesystem"} onChange={() => setBackend("filesystem")} className="accent-[var(--color-primary)]" />
                  Disco del servidor
                </label>
                <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
                  <input type="radio" name="backend" value="cloudreve" checked={backend === "cloudreve"} onChange={() => setBackend("cloudreve")} className="accent-[var(--color-primary)]" />
                  Cloudreve
                </label>
              </div>
            </div>
          </FieldGroup>

          {/* Guardar primero y probar después: la prueba usa lo ya guardado. */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <SubmitButton label="Guardar cambios" loadingLabel="Guardando…" variant="primary" disabled={!status.canStoreSecrets} done={justSucceeded} />
            <Button type="button" variant="secondary" onClick={handleTest} disabled={connection.pending}>
              {connection.pending ? "Probando…" : "Probar conexión"}
            </Button>
          </div>
          {!status.canStoreSecrets && (
            <p className="mt-2 text-xs text-[var(--color-danger-ink)]">
              No se puede guardar mientras falte el cifrado de credenciales en el servidor.
            </p>
          )}
          <p className="mt-2 max-w-xl text-xs text-[var(--color-text-muted)]">
            «Probar conexión» usa la configuración <strong>guardada</strong>, no lo escrito arriba: guarda primero si acabas de cambiar algo.
            Verifica además que la carpeta exista en Cloudreve.
          </p>
        </div>
      </form>

      <ConfirmDialog
        open={confirmClearOpen}
        onOpenChange={setConfirmClearOpen}
        title="¿Restaurar la configuración del servidor?"
        description={status.fallbackBackend === "cloudreve"
          ? "Se borrará la configuración de Cloudreve guardada, credenciales incluidas. Atención: el servidor está configurado para usar Cloudreve, así que la biblioteca SST seguirá apuntando a Cloudreve, pero sin credenciales: las subidas y descargas van a fallar hasta que las configures de nuevo."
          : "Se borrará la configuración de Cloudreve guardada. Los archivos volverán a guardarse en el disco del servidor y las credenciales quedarán sin configurar."}
        confirmLabel="Restaurar"
        cancelLabel="Cancelar"
        onConfirm={handleClear}
        loading={clearing}
      />
    </div>
  )
}
