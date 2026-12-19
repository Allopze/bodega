"use client"

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import {
  SecretSettingField,
  SETTING_SOURCE_LABELS,
  SettingsKeyringCallout,
} from "@/components/admin/secret-setting-field"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { SubmitButton } from "@/components/ui/submit-button"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Field } from "@/components/ui/field"
import { MetaBadge, type StateMetaInput } from "@/components/states/state-badge"
import { OptionSelect } from "@/components/ui/option-select"
import { INITIAL_STATE } from "@/lib/form-state"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import {
  EMAIL_PROVIDER_IDS,
  EMAIL_PROVIDER_LABELS,
  type EmailProviderId,
} from "@/lib/email/providers/types"
import {
  restoreBrevoSettingsAction,
  restoreEmailRoutingAction,
  restoreResendSettingsAction,
  saveBrevoApiKeyAction,
  saveEmailRoutingAction,
  saveResendApiKeyAction,
  setEmailsEnabledAction,
  testProviderAction,
} from "./actions"
import { formatDateTime } from "@/lib/utils"
import type { SettingSource } from "@/lib/services/encrypted-settings"
import type { EmailDeliveryStatus, LastDeliveryTest } from "@/lib/services/smtp-settings"

interface CorreoFormsProps {
  status: EmailDeliveryStatus
  initialEmailsEnabled: boolean
  /** Última prueba de cualquier proveedor: alimenta el semáforo general. */
  lastTest: LastDeliveryTest | null
  /** Última prueba de cada proveedor: cada tarjeta muestra la suya. */
  providerTests: Record<EmailProviderId, LastDeliveryTest | null>
}

/** Rol de un proveedor según la ruta vigente. */
type ProviderRole = "primary" | "secondary" | "off"

const ROLE_META: Record<ProviderRole, StateMetaInput> = {
  primary: { label: "Principal", variant: "primary" },
  secondary: { label: "Respaldo", variant: "info" },
  off: { label: "Fuera de la ruta", variant: "outline" },
}

const ROLE_DESCRIPTIONS: Record<ProviderRole, string> = {
  primary: "Envía todos los correos del sistema mientras funcione.",
  secondary: "Toma el correo en el acto si el proveedor principal falla.",
  off: "No participa del envío mientras no esté en la ruta.",
}

/** Las acciones se eligen por proveedor; viven fuera del componente para que su identidad sea estable. */
const SAVE_KEY_ACTIONS = {
  brevo: saveBrevoApiKeyAction,
  resend: saveResendApiKeyAction,
} as const

const RESTORE_PROVIDER_ACTIONS = {
  brevo: restoreBrevoSettingsAction,
  resend: restoreResendSettingsAction,
} as const

const KEY_PLACEHOLDERS: Record<EmailProviderId, string> = {
  brevo: "xkeysib-...",
  resend: "re_...",
}

const PROVIDER_OPTIONS = EMAIL_PROVIDER_IDS.map((id) => ({ value: id, label: EMAIL_PROVIDER_LABELS[id] }))
const SECONDARY_OPTIONS = [...PROVIDER_OPTIONS, { value: "none", label: "Ninguno (sin respaldo)" }]

const CARD_CLASS = "rounded-(--radius-2xl) bg-(--color-surface) shadow-(--shadow-card) p-6"

function roleOf(status: EmailDeliveryStatus, provider: EmailProviderId): ProviderRole {
  if (status.route[0] === provider) return "primary"
  if (status.route[1] === provider) return "secondary"
  return "off"
}

/** «Brevo → Resend (respaldo automático)» o «sólo Brevo», marcando lo que no tiene clave. */
function describeRoute(status: EmailDeliveryStatus): string {
  const parts = status.route.map((id) => {
    const label = EMAIL_PROVIDER_LABELS[id]
    return status.providers[id].configured ? label : `${label} (sin clave, se salta)`
  })
  return parts.length > 1 ? `${parts.join(" → ")} (respaldo automático)` : `sólo ${parts[0]}`
}

/** El orden no es un secreto: sin valor guardado ni `.env` rige el defecto, y se dice así. */
function routingSourceLabel(source: SettingSource): string {
  return source === "missing" ? "Valor por defecto" : SETTING_SOURCE_LABELS[source]
}

export function CorreoForms({ status, initialEmailsEnabled, lastTest, providerTests }: CorreoFormsProps) {
  // La ruta manda: principal primero, respaldo después y, al final, el que no participa.
  const ordered = [...status.route, ...EMAIL_PROVIDER_IDS.filter((id) => !status.route.includes(id))]
  // El aviso general se basa en la prueba del proveedor que de verdad envía hoy (el
  // primero de la ruta con clave). Con la última prueba de cualquiera, un Resend
  // correcto pintaba verde mientras Brevo, el principal, fallaba en cada envío.
  const sending = status.route.find((id) => status.providers[id].configured)
  const bannerTest = sending ? providerTests[sending] : lastTest

  return (
    <div className="space-y-6">
      <DeliveryStatusBanner status={status} emailsEnabled={initialEmailsEnabled} lastTest={bannerTest} />

      <div className="grid gap-6 xl:grid-cols-2 xl:items-start">
        <EmailsEnabledForm initialEmailsEnabled={initialEmailsEnabled} />
        <RoutingCard status={status} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2 xl:items-start">
        {ordered.map((provider) => (
          <ProviderCard
            key={provider}
            provider={provider}
            role={roleOf(status, provider)}
            from={status.from}
            providerStatus={status.providers[provider]}
            lastTest={providerTests[provider]}
            canStoreSecrets={status.canStoreSecrets}
          />
        ))}
      </div>
    </div>
  )
}

function DeliveryStatusBanner({
  status,
  emailsEnabled,
  lastTest,
}: {
  status: EmailDeliveryStatus
  emailsEnabled: boolean
  lastTest: LastDeliveryTest | null
}) {
  const testedBy = lastTest?.provider ? EMAIL_PROVIDER_LABELS[lastTest.provider] : null
  const banner = !status.configured
    ? {
        title: "Suspendido: ningún proveedor configurado",
        description: `El interruptor global puede quedar activo, pero no se enviará ningún correo hasta guardar una clave de API de ${status.route.map((id) => EMAIL_PROVIDER_LABELS[id]).join(" o ")}.`,
        className: "border-[var(--color-danger)] bg-[var(--color-danger-tint)] text-[var(--color-danger-ink)]",
      }
    : !emailsEnabled
      ? {
          title: "Suspendido: envíos globales desactivados",
          description: "Hay proveedores configurados, pero invitaciones, notificaciones y recuperación de contraseña permanecerán pausadas.",
          className: "border-[var(--color-warning)] bg-[var(--color-warning-tint)] text-[var(--color-warning-ink)]",
        }
      // El único verde con evidencia: una entrega que el proveedor aceptó.
      // Antes esta rama decía "prueba pendiente" para siempre, aunque la prueba
      // se hubiera enviado con éxito — un estado que no cambiaba nunca.
      : lastTest?.ok
        ? {
            title: "Entrega confirmada",
            description: `${testedBy ?? "El proveedor"} aceptó el último correo de prueba${lastTest.recipient ? ` a ${lastTest.recipient}` : ""}. La aceptación no garantiza la bandeja de entrada del destinatario.`,
            className: "border-[var(--color-success)] bg-[var(--color-success-tint)] text-[var(--color-success-ink)]",
          }
        : lastTest
          ? {
              title: "La última prueba de envío falló",
              description: lastTest.error ?? `${testedBy ?? "El proveedor"} rechazó el correo de prueba y no informó una causa.`,
              className: "border-[var(--color-danger)] bg-[var(--color-danger-tint)] text-[var(--color-danger-ink)]",
            }
          : {
              title: "Configurado: prueba de envío pendiente",
              description: "Hay clave y el interruptor global está activo. Envía una prueba desde la tarjeta de cada proveedor antes de asumir que entrega correos.",
              className: "border-[var(--color-warning)] bg-[var(--color-warning-tint)] text-[var(--color-warning-ink)]",
            }

  return (
    <section role="status" className={`rounded-(--radius-2xl) border p-4 ${banner.className}`}>
      <h2 className="font-semibold">{banner.title}</h2>
      <p className="mt-1 text-sm">{banner.description}</p>
      <p className="mt-2 text-sm font-medium">Ruta: {describeRoute(status)}</p>
      {lastTest && (
        <p className="mt-1 text-xs opacity-90">
          Última prueba{testedBy ? ` (${testedBy})` : ""}: {formatDateTime(lastTest.attemptedAt)}
        </p>
      )}
    </section>
  )
}

function EmailsEnabledForm({ initialEmailsEnabled }: { initialEmailsEnabled: boolean }) {
  const [state, formAction, pending, , justSucceeded] = useFormAction(setEmailsEnabledAction, { initialState: INITIAL_STATE })
  const [emailsEnabled, setEmailsEnabled] = useState(initialEmailsEnabled)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const confirmedRef = useRef(false)

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
    // Sin cambios no hay check («Guardado» sería falso): se dice que ya estaba así.
    if (state.ok && state.unchanged && state.message) toast.info(state.message)
  }, [state])

  function requestConfirmation(event: FormEvent<HTMLFormElement>) {
    if (!confirmedRef.current) {
      event.preventDefault()
      setConfirmOpen(true)
      return
    }
    confirmedRef.current = false
  }

  function confirmChange() {
    confirmedRef.current = true
    setConfirmOpen(false)
    formRef.current?.requestSubmit()
  }

  function closeConfirmation(open: boolean) {
    setConfirmOpen(open)
    if (!open) setEmailsEnabled(initialEmailsEnabled)
  }

  return (
    <form ref={formRef} action={formAction} onSubmit={requestConfirmation}>
      <div className={CARD_CLASS}>
        <div className="mb-4">
          <h2 className="text-h2 text-(--color-text)">Envío de correos</h2>
          <p className="mt-1 text-sm text-(--color-text-muted)">
            Interruptor global para todos los envíos de correo del sistema.
          </p>
        </div>

        <Checkbox
          id="emails-enabled"
          name="emailsEnabled"
          value="on"
          checked={emailsEnabled}
          onChange={(event) => setEmailsEnabled(event.currentTarget.checked)}
          label="Enviar correos del sistema"
        />
        <p className="mt-1.5 text-xs text-text-subtle">
          Al desactivarlo se pausan <strong>todos</strong> los envíos (notificaciones,
          invitaciones y restablecimiento de contraseña). Las notificaciones dentro de
          la app no se ven afectadas.
        </p>

        <div className="mt-5 flex justify-end">
          <SubmitButton label="Guardar" loadingLabel="Guardando..." variant="primary" done={justSucceeded} />
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={closeConfirmation}
        title={emailsEnabled ? "¿Activar todos los correos del sistema?" : "¿Pausar todos los correos del sistema?"}
        description={emailsEnabled
          ? "Habilitarás invitaciones, notificaciones y recuperación de contraseña si hay un proveedor configurado."
          : "Se pausarán invitaciones, notificaciones y recuperación de contraseña hasta volver a activar este interruptor."}
        confirmLabel={emailsEnabled ? "Activar correos" : "Pausar correos"}
        cancelLabel="Cancelar"
        onConfirm={confirmChange}
        loading={pending}
      />
    </form>
  )
}

/**
 * Orden de los proveedores: quién envía primero y quién recoge el correo si
 * falla. No hay secretos acá, así que el formulario guarda aunque el servidor
 * no tenga llavero.
 */
function RoutingCard({ status }: { status: EmailDeliveryStatus }) {
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(saveEmailRoutingAction, { initialState: INITIAL_STATE })

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
    // Sin cambios no hay check («Guardado» sería falso): se dice que ya estaba así.
    if (state.ok && state.unchanged && state.message) toast.info(state.message)
  }, [state])

  return (
    <section aria-labelledby="email-routing-title" className={CARD_CLASS}>
      <div className="mb-5">
        <h2 id="email-routing-title" className="text-h2 text-(--color-text)">Ruta de envío</h2>
        <p className="mt-1 text-sm text-(--color-text-muted)">
          El correo sale por el proveedor principal. Si este falla (red, clave inválida,
          límite del plan), el mismo correo se reintenta por el respaldo en el acto.
        </p>
      </div>

      <form action={formAction} className="space-y-4">
        {/* Con otro orden guardado el formulario se monta de nuevo: los selectores parten del valor vigente. */}
        <RoutingFields key={`${status.primary}|${status.secondary}`} status={status} fieldError={fieldError} />

        <div className="flex flex-wrap items-center justify-end gap-2">
          {status.hasStoredRouting && (
            <RestoreSettingsButton
              action={restoreEmailRoutingAction}
              title="¿Restaurar el orden del servidor?"
              description="Se borra la ruta guardada en la plataforma y el envío vuelve al orden del servidor (.env). Si el servidor no define uno, rige Brevo → Resend."
              successFallback="Orden del servidor restaurado"
            />
          )}
          <SubmitButton label="Guardar ruta" loadingLabel="Guardando..." variant="primary" done={justSucceeded} />
        </div>
      </form>
    </section>
  )
}

function RoutingFields({
  status,
  fieldError,
}: {
  status: EmailDeliveryStatus
  fieldError: (name: string) => string | undefined
}) {
  const [primary, setPrimary] = useState<string>(status.primary)
  const [secondary, setSecondary] = useState<string>(status.secondary)

  const secondaryHelper = [
    routingSourceLabel(status.routingSource.secondary),
    secondary === "none" ? "Sin respaldo, si el principal falla el correo no sale." : null,
  ].filter(Boolean).join(" · ")

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Proveedor principal"
          htmlFor="email-primary"
          helper={routingSourceLabel(status.routingSource.primary)}
          error={fieldError("primary")}
        >
          <OptionSelect
            id="email-primary"
            name="primary"
            value={primary}
            onValueChange={setPrimary}
            options={PROVIDER_OPTIONS}
          />
        </Field>
        <Field
          label="Respaldo automático"
          htmlFor="email-secondary"
          helper={secondaryHelper}
          error={fieldError("secondary")}
        >
          <OptionSelect
            id="email-secondary"
            name="secondary"
            value={secondary}
            onValueChange={setSecondary}
            options={SECONDARY_OPTIONS}
          />
        </Field>
      </div>

      {primary === secondary && (
        <Callout tone="warning">
          El principal y el respaldo son el mismo proveedor: al guardar, el respaldo queda apagado.
        </Callout>
      )}
    </>
  )
}

/**
 * «Restaurar la configuración del servidor»: borra lo guardado desde la pantalla
 * y devuelve el mando al `.env`. Pide confirmación; si falla, el motivo queda
 * dentro del diálogo, que sigue abierto.
 */
function RestoreSettingsButton({
  action,
  title,
  description,
  successFallback,
}: {
  action: () => Promise<OperationResult>
  title: string
  description: string
  successFallback: string
}) {
  const [open, setOpen] = useState(false)
  const restore = useOperation()

  function openDialog() {
    restore.setMessage("")
    setOpen(true)
  }

  function handleRestore() {
    restore.run(action, (result) => {
      setOpen(false)
      toast.success(result.message ?? successFallback)
    })
  }

  return (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={openDialog} disabled={restore.pending}>
        Restaurar la configuración del servidor
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        confirmLabel="Restaurar"
        cancelLabel="Cancelar"
        variant="warning"
        onConfirm={handleRestore}
        loading={restore.pending}
        error={restore.message || undefined}
      />
    </>
  )
}

function ProviderCard({
  provider,
  role,
  from,
  providerStatus,
  lastTest,
  canStoreSecrets,
}: {
  provider: EmailProviderId
  role: ProviderRole
  from: string
  providerStatus: EmailDeliveryStatus["providers"][EmailProviderId]
  lastTest: LastDeliveryTest | null
  canStoreSecrets: boolean
}) {
  const label = EMAIL_PROVIDER_LABELS[provider]
  const titleId = `${provider}-card-title`
  const test = useOperation({ feedback: "toast" })
  const state = providerState(providerStatus.configured, lastTest)

  return (
    <section aria-labelledby={titleId} className={CARD_CLASS}>
      <div className="mb-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={titleId} className="text-h2 text-(--color-text)">{label}</h2>
          <MetaBadge meta={ROLE_META[role]} />
        </div>
        <p className="mt-1 text-sm text-(--color-text-muted)">
          {ROLE_DESCRIPTIONS[role]} La clave de API se guarda en la plataforma; si no hay
          una guardada, se usa la del servidor (.env).
        </p>
      </div>

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-sm">
        <Row label="Estado">
          <span className={`font-medium ${state.className}`}>{state.text}</span>
        </Row>

        <Row label="Origen de la clave">
          <span className="text-(--color-text-muted)">
            {SETTING_SOURCE_LABELS[providerStatus.source]}
          </span>
        </Row>

        <Row label="Remitente (From)">
          <code className="font-mono text-xs text-(--color-text-muted)">{from}</code>
        </Row>

        <Row label="Última prueba">
          <LastTestSummary lastTest={lastTest} />
        </Row>
      </dl>

      {!providerStatus.configured && role !== "off" && (
        <Callout tone="warning" className="mt-5">
          Guarda una clave de API de {label} para que pueda enviar correos: mientras no la tenga, el envío la salta.
        </Callout>
      )}

      <div className="mt-6 border-t border-(--color-border) pt-5">
        {!canStoreSecrets && (
          <div className="mb-4">
            <SettingsKeyringCallout>
              Mientras tanto el correo sigue usando la clave del servidor y la prueba de envío funciona igual.
            </SettingsKeyringCallout>
          </div>
        )}
        <ApiKeyForm
          provider={provider}
          providerStatus={providerStatus}
          canStoreSecrets={canStoreSecrets}
        />
      </div>

      {providerStatus.configured && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-(--color-border) pt-5">
          <p className="max-w-prose text-xs text-text-subtle">
            La prueba usa sólo {label}, sin respaldo, y llega al correo de tu cuenta.
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={test.pending}
            disabled={test.pending}
            onClick={() => test.run(() => testProviderAction(provider))}
          >
            {test.pending ? "Enviando..." : `Enviar prueba por ${label}`}
          </Button>
        </div>
      )}
    </section>
  )
}

/** Estado de la clave y de la última prueba de ese proveedor, dicho de un vistazo. */
function providerState(configured: boolean, lastTest: LastDeliveryTest | null): { text: string; className: string } {
  if (!configured) return { text: "No configurado", className: "text-[var(--color-danger-ink)]" }
  if (!lastTest) return { text: "Configurado; requiere prueba", className: "text-[var(--color-warning-ink)]" }
  return lastTest.ok
    ? { text: "Configurado; última prueba correcta", className: "text-[var(--color-success-ink)]" }
    : { text: "Configurado; la última prueba falló", className: "text-[var(--color-danger-ink)]" }
}

function LastTestSummary({ lastTest }: { lastTest: LastDeliveryTest | null }) {
  if (!lastTest) return <span className="text-(--color-text-muted)">Sin pruebas todavía</span>
  return (
    <span className="flex flex-col gap-0.5">
      <span>
        {formatDateTime(lastTest.attemptedAt)}
        {" · "}
        <span className={lastTest.ok ? "text-[var(--color-success-ink)]" : "text-[var(--color-danger-ink)]"}>
          {lastTest.ok ? "Aceptada por el proveedor" : "Falló"}
        </span>
      </span>
      {lastTest.recipient && (
        <span className="text-xs text-(--color-text-muted)">Enviada a {lastTest.recipient}</span>
      )}
      {!lastTest.ok && lastTest.error && (
        <span className="text-xs text-[var(--color-danger-ink)]">{lastTest.error}</span>
      )}
    </span>
  )
}

/**
 * Clave de API de solo escritura: el campo parte vacío, vacío conserva la
 * guardada y la clave jamás vuelve al navegador (ni siquiera un prefijo).
 * Restaurar borra lo guardado y devuelve el mando al `.env` del servidor.
 */
function ApiKeyForm({
  provider,
  providerStatus,
  canStoreSecrets,
}: {
  provider: EmailProviderId
  providerStatus: EmailDeliveryStatus["providers"][EmailProviderId]
  canStoreSecrets: boolean
}) {
  const label = EMAIL_PROVIDER_LABELS[provider]
  // Sin `keep`: la clave nunca se conserva ni se vuelve a pintar tras un rechazo.
  const [state, formAction, , , justSucceeded] = useFormAction(SAVE_KEY_ACTIONS[provider], { initialState: INITIAL_STATE })

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message) toast.error(state.message)
    // Sin cambios no hay check («Guardado» sería falso): se dice que ya estaba así.
    if (state.ok && state.unchanged && state.message) toast.info(state.message)
  }, [state])

  return (
    <form action={formAction} className="space-y-4">
      <SecretSettingField
        id={`${provider}-api-key`}
        name="apiKey"
        label={`Clave API de ${label}`}
        type="password"
        placeholder={KEY_PLACEHOLDERS[provider]}
        status={{ configured: providerStatus.configured, source: providerStatus.source }}
        clearName="clearApiKey"
        disabled={!canStoreSecrets}
      />

      <div className="flex flex-wrap items-center justify-end gap-2">
        {providerStatus.hasStoredSettings && (
          <RestoreSettingsButton
            action={RESTORE_PROVIDER_ACTIONS[provider]}
            title="¿Restaurar la configuración del servidor?"
            description={`Se borra la clave de ${label} guardada en la plataforma y el correo vuelve a usar la del servidor (.env). Si el servidor no tiene ninguna, ${label} no enviará nada hasta guardar una nueva.`}
            successFallback="Configuración del servidor restaurada"
          />
        )}
        <SubmitButton
          label="Guardar clave"
          loadingLabel="Guardando..."
          variant="primary"
          disabled={!canStoreSecrets}
          done={justSucceeded}
        />
      </div>
    </form>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-eyebrow">
        {label}
      </dt>
      <dd className="text-(--color-text)">{children}</dd>
    </div>
  )
}
