"use client"

import { useEffect, useState } from "react"
import { CheckCircle, LockKey, WarningCircle, XCircle } from "@phosphor-icons/react/dist/ssr"
import { toast } from "@/lib/toast"
import { SecretSettingField } from "@/components/admin/secret-setting-field"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE } from "@/lib/form-state"
import { useOperation } from "@/lib/hooks/use-operation"
import type { DtePortalAdminStatus } from "@/lib/services/dte-portal/settings"
import {
  clearDteSettingsAction,
  convertLegacyDteSettingsAction,
  rotateDteSettingsKeyringAction,
  saveDteSettingsAction,
} from "./settings-actions"
import { useFormAction } from "@/lib/hooks/use-form-action"

interface DteCredentialsFormProps {
  /** Deliberately safe DTO: no RUTs, password, email or effective defaults. */
  status: DtePortalAdminStatus
}

/**
 * Administración de DTE sin cruzar secretos por la frontera RSC→cliente.
 * Los inputs siempre parten vacíos: vacío conserva y cada borrado es explícito.
 */
export function DteCredentialsForm({ status }: DteCredentialsFormProps) {
  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(saveDteSettingsAction, { initialState: INITIAL_STATE })
  useEffect(() => {
    // Un error de campo se pinta bajo su campo; sólo lo que no es de un campo va a toast.
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])
  const [syncEnabled, setSyncEnabled] = useState(status.syncEnabled)
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)
  const [confirmConversionOpen, setConfirmConversionOpen] = useState(false)
  const [confirmRotationOpen, setConfirmRotationOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const conversion = useOperation()
  const rotation = useOperation()
  useEffect(() => {
    setSyncEnabled(status.syncEnabled)
  }, [status.syncEnabled])
  const visualStatus = !status.configured
    ? {
        icon: XCircle,
        title: "Portal DTE sin configurar",
        description: "Escribe sólo los campos que quieras crear o reemplazar. Los que ya existen no se muestran en el navegador.",
        className: "border-[var(--color-danger)] bg-[var(--color-danger-tint)] text-[var(--color-danger-ink)]",
      }
    : !status.syncEnabled
      ? {
          icon: WarningCircle,
          title: "Portal DTE configurado, sincronización pausada",
          description: "Las credenciales están guardadas, pero la sincronización está apagada: no se traen documentos nuevos hasta que la actives abajo.",
          className: "border-[var(--color-warning)] bg-[var(--color-warning-tint)] text-[var(--color-warning-ink)]",
        }
      : {
          icon: CheckCircle,
          title: "Portal DTE configurado y sincronización habilitada",
          description: "La automatización puede consultar el portal de FacturaEnLínea.",
          className: "border-[var(--color-success)] bg-[var(--color-success-tint)] text-[var(--color-success-ink)]",
        }
  const StatusIcon = visualStatus.icon
  const sourceLabel = {
    system_settings: "guardadas desde esta pantalla",
    environment: "definidas en el servidor",
    mixed: "de origen mixto (pantalla y servidor)",
    none: "sin configurar",
  }[status.source]
  const encryptionLabel = {
    not_configured: "sin valores guardados",
    legacy: "guardados con el formato anterior",
    migration_required: "falta convertirlos al cifrado obligatorio",
    encrypted: "valores guardados cifrados",
    encrypted_only: "cifrado obligatorio activo",
    configuration_error: "el cifrado del servidor necesita revisión",
  }[status.encryptionStatus]
  async function handleClear() {
    if (clearing) return
    setClearing(true)
    try {
      const result = await clearDteSettingsAction()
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
  function handleConversion() {
    conversion.run(convertLegacyDteSettingsAction, () => {
      setConfirmConversionOpen(false)
      toast.success("Conversión cifrada completada")
    })
  }
  function handleRotation() {
    rotation.run(rotateDteSettingsKeyringAction, () => {
      setConfirmRotationOpen(false)
      toast.success("Re-cifrado completado")
    })
  }
  useEffect(() => {
    if (conversion.message && !conversion.pending) {
      if (conversion.message.startsWith("Guardado")) return
      toast.error(conversion.message)
      conversion.setMessage("")
    }
  }, [conversion])
  useEffect(() => {
    if (rotation.message && !rotation.pending) {
      if (rotation.message.startsWith("Guardado")) return
      toast.error(rotation.message)
      rotation.setMessage("")
    }
  }, [rotation])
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
          Estado: {sourceLabel} · {encryptionLabel}.
        </p>
        {status.hasStoredSettings && (
          <div className="mt-3 flex justify-end">
            <Button type="button" variant="secondary" size="sm" onClick={() => setConfirmClearOpen(true)} disabled={clearing}>
              {status.encryptionMode === "encrypted_only" ? "Borrar y deshabilitar DTE" : "Restaurar configuración del servidor"}
            </Button>
          </div>
        )}
      </section>

      {!status.cutoverComplete && status.canMigrateLegacy && (
        <section role="alert" className="rounded-[var(--radius-xl)] border border-[var(--color-warning)] bg-[var(--color-warning-tint)] p-4 text-[var(--color-warning-ink)]">
          <h2 className="font-semibold">Falta activar el cifrado obligatorio</h2>
          <p className="mt-1 text-sm">La operación pausará los nuevos inicios, esperará las consultas activas al portal y verificará y cifrará todos los campos de una vez. Después del corte no se puede volver al formato anterior.</p>
          <div className="mt-3 flex justify-end">
            <Button type="button" variant="secondary" size="sm" onClick={() => setConfirmConversionOpen(true)} disabled={!status.canMigrateLegacy || conversion.pending}>
              {conversion.pending ? "Convirtiendo…" : "Convertir y activar el cifrado obligatorio"}
            </Button>
          </div>
        </section>
      )}

      {!status.canStoreSecrets && (
        <section role="alert" className="rounded-[var(--radius-xl)] border border-[var(--color-danger)] bg-[var(--color-danger-tint)] p-4 text-[var(--color-danger-ink)]">
          <h2 className="font-semibold">Falta la clave de cifrado del servidor</h2>
          <p className="mt-1 text-sm">Sin una clave de cifrado activa no se puede guardar ninguna credencial. Pide a TI que la configure en el servidor y vuelve a intentarlo.</p>
        </section>
      )}

      {status.cutoverComplete && status.encryptionStatus === "encrypted_only" && (
        <section className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
          <h2 className="font-semibold text-[var(--color-text)]">Re-cifrado de las credenciales</h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">Después de agregar una nueva clave de cifrado al servidor, vuelve a cifrar todos los campos antes de retirar la clave anterior. No cambia el RUT, la contraseña, el código de empresa ni el correo técnico del portal.</p>
          <div className="mt-3 flex justify-end">
            <Button type="button" variant="secondary" size="sm" onClick={() => setConfirmRotationOpen(true)} disabled={rotation.pending}>
              {rotation.pending ? "Re-cifrando…" : "Re-cifrar con la clave activa"}
            </Button>
          </div>
        </section>
      )}

      <form action={formAction} noValidate>
        <div className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-[var(--shadow-card)]">
          <div className="mb-5">
            <h2 className="text-h2 text-[var(--color-text)]">Configuración del portal</h2>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              El origen del portal es fijo y validado. Por seguridad, los valores existentes no se cargan ni se envían al navegador: déjalos vacíos para conservarlos.
            </p>
          </div>

          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <SecretSettingField id="dte-rut-usr" name="rutUsr" label="RUT del usuario" status={status.fields.rutUsr} clearName="clearRutUsr" placeholder="12345678-9" />
              <SecretSettingField id="dte-rut-emp" name="rutEmp" label="RUT de la empresa" status={status.fields.rutEmp} clearName="clearRutEmp" placeholder="78023530-6" />
            </div>

            <SecretSettingField id="dte-cod-emp" name="codEmp" label="Código de empresa" status={status.fields.codEmp} clearName="clearCodEmp" placeholder="433" />

            <SecretSettingField id="dte-clave" name="clave" label="Contraseña" type="password" status={status.fields.clave} clearName="clearClave" />

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Pausa entre consultas (milisegundos)" htmlFor="dte-delay" helper="De 0 a 10.000. En blanco conserva la actual." error={fieldError("delayMs")}>
                <Input id="dte-delay" name="delayMs" type="number" min={0} max={10000} step={100} placeholder="500" error={!!fieldError("delayMs")} className="w-32" />
              </Field>
              <SecretSettingField id="dte-importer" name="importerEmail" label="Correo del usuario técnico" status={status.fields.importerEmail} clearName="clearImporterEmail" placeholder="tecnico@empresa.cl" type="email" />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3">
              <div>
                <p className="text-sm font-medium text-[var(--color-text)]">Habilitar sincronización</p>
                <p className="text-xs text-[var(--color-text-muted)]">La automatización y la sincronización manual solo corren si está activo.</p>
              </div>
              <Switch id="dte-sync-enabled" checked={syncEnabled} onCheckedChange={setSyncEnabled} label="Habilitar sincronización DTE" />
              <input type="hidden" name="syncEnabled" value={syncEnabled ? "on" : ""} />
            </div>
          </FieldGroup>

          <div className="mt-6 flex justify-end">
            <SubmitButton label="Guardar cambios" loadingLabel="Guardando…" variant="primary" disabled={!status.canStoreSecrets} done={justSucceeded} />
          </div>
          {!status.canStoreSecrets && (
            <p className="mt-2 text-right text-xs text-[var(--color-danger-ink)]">
              No se puede guardar mientras falte la clave de cifrado del servidor.
            </p>
          )}
        </div>
      </form>

      <ConfirmDialog
        open={confirmClearOpen}
        onOpenChange={setConfirmClearOpen}
        title={status.encryptionMode === "encrypted_only" ? "¿Borrar y deshabilitar DTE?" : "¿Restaurar la configuración del servidor?"}
        description={status.encryptionMode === "encrypted_only"
          ? "Se borrará la configuración guardada y la sincronización quedará deshabilitada hasta que escribas nuevos valores."
          : "Se borrará la configuración DTE guardada. Se volverá a usar la configuración del servidor, si la hay."}
        confirmLabel={status.encryptionMode === "encrypted_only" ? "Borrar y deshabilitar" : "Restaurar"}
        cancelLabel="Cancelar"
        onConfirm={handleClear}
        loading={clearing}
      />
      <ConfirmDialog
        open={confirmConversionOpen}
        onOpenChange={setConfirmConversionOpen}
        title="¿Convertir la configuración DTE a cifrado obligatorio?"
        description="La sincronización se pausará, se esperarán las consultas activas al portal y las mismas credenciales pasarán a guardarse cifradas. No modifica las credenciales en FacturaEnLínea. Después del corte no se puede volver al formato anterior."
        confirmLabel="Convertir y pausar"
        cancelLabel="Cancelar"
        onConfirm={handleConversion}
        loading={conversion.pending}
      />
      <ConfirmDialog
        open={confirmRotationOpen}
        onOpenChange={setConfirmRotationOpen}
        title="¿Re-cifrar con la clave activa?"
        description="Confirma sólo después de que TI haya agregado la nueva clave de cifrado junto con la anterior en el servidor. La sincronización quedará pausada hasta validar el re-cifrado. Esta acción no cambia las credenciales en FacturaEnLínea."
        confirmLabel="Re-cifrar"
        cancelLabel="Cancelar"
        onConfirm={handleRotation}
        loading={rotation.pending}
      />
    </div>
  )
}
