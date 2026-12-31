"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { CheckCircle } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { normalizePassword } from "@/lib/auth/password-policy"
import { submitWithoutReset, useFormAction, type FormActionState } from "@/lib/hooks/use-form-action"
import { GENERIC_LOGIN_ERROR, loginErrorKind, signInWithPassword } from "@/lib/hooks/use-login"
import { releasePlatformPush } from "@/lib/push/platform-release"
import { registerUser } from "./actions"

interface RegisterFormProps {
  token: string
  mode: "bootstrap" | "invite"
  initialName?: string
  initialEmail?: string
  inviteError?: string
  inviteNotice?: string
}

/** Con `ok`, la cuenta quedó creada; `signInError` dice por qué además no se pudo entrar con ella. */
type RegisterState = FormActionState & { signInError?: string }

/** Crea la cuenta y entra con ella en el mismo envío: el botón sigue ocupado hasta saber cómo terminó. */
async function createAccount(prev: RegisterState, formData: FormData): Promise<RegisterState> {
  const result = await registerUser(prev, formData)
  // Una invitación ya usada puede ser este mismo envío, que llegó y perdió la respuesta: la cuenta existe con esta clave.
  if (!result.ok && !result.fieldErrors?.token) return result
  // Si en este teléfono estaba abierta otra cuenta, sus avisos no pueden seguir sonando aquí.
  await releasePlatformPush()
  const entered = await signInWithPassword(
    String(formData.get("email") ?? "").trim().toLowerCase(),
    normalizePassword(String(formData.get("password") ?? "")),
  )
  if (entered.ok) return { ok: true }
  const { error = GENERIC_LOGIN_ERROR } = entered
  if (result.ok) return { ok: true, signInError: error }
  // Sólo si la clave no entra se sabe que no era este envío. Sin señal o con la conexión bloqueada basta con reintentar.
  return loginErrorKind(error) === "credentials" ? result : { ok: false, message: error }
}

export function RegisterForm({ token, mode, initialName, initialEmail, inviteError, inviteNotice }: RegisterFormProps) {
  const router = useRouter()
  const [state, formAction, pending, fieldError] = useFormAction<RegisterState>(createAccount)
  const entered = state.ok && !state.signInError
  const tokenError = fieldError("token") ?? inviteError
  const disabledByInvite = mode === "invite" && (!!inviteError || !!inviteNotice)
  const [showPassword, setShowPassword] = React.useState(false)

  React.useEffect(() => {
    if (!entered) return
    // `/` elige el destino según el rol, igual que el ingreso.
    router.push("/")
    router.refresh()
  }, [entered, router])

  if (state.ok) {
    return (
      <div className="flex flex-col items-center gap-4 py-4 text-center">
        <CheckCircle size={40} weight="fill" className="text-success" />
        <p className="text-sm text-text-subtle">{entered ? "Cuenta creada. Entrando…" : "Tu cuenta quedó creada."}</p>
        {state.signInError && <Callout tone="warning" role="alert" className="w-full text-left">{state.signInError}</Callout>}
        <Link href="/login" className="text-sm font-medium text-[var(--color-primary-ink)] hover:underline">
          Ir al inicio de sesión
        </Link>
      </div>
    )
  }

  return (
    // `action` cubre a quien toca antes de que cargue la página: React guarda ese envío y lo repite.
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} noValidate>
      <input type="hidden" name="token" value={token} />

      {tokenError && (
        <Callout tone="danger" role="alert" className="mb-4">
          {tokenError}
        </Callout>
      )}
      {!tokenError && inviteNotice && (
        <Callout tone="info" role="status" className="mb-4">
          {inviteNotice}
        </Callout>
      )}

      <FieldGroup>
        <Field label="Nombre completo" htmlFor="name" error={fieldError("name")}>
          <Input
            id="name"
            name="name"
            defaultValue={initialName ?? ""}
            autoComplete="name"
            required
            placeholder="Nombre Apellido"
            error={!!fieldError("name")}
            disabled={disabledByInvite}
          />
        </Field>

        {/* La invitación vale sólo para el correo al que llegó: cambiarlo aquí siempre terminaba en un rechazo. */}
        <Field
          label="Correo electrónico"
          htmlFor="email"
          helper={initialEmail ? "Con este correo vas a entrar." : undefined}
          error={fieldError("email")}
        >
          <Input
            id="email"
            name="email"
            type="email"
            defaultValue={initialEmail ?? ""}
            autoComplete="email"
            required
            placeholder="nombre@chome.cl"
            readOnly={!!initialEmail}
            error={!!fieldError("email")}
            disabled={disabledByInvite}
          />
        </Field>

        <Field label="Contraseña" htmlFor="password" helper="Mínimo 8 caracteres." error={fieldError("password")}>
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            error={!!fieldError("password")}
            disabled={disabledByInvite}
          />
        </Field>

        <Field
          label="Confirmar contraseña"
          htmlFor="confirmPassword"
          error={fieldError("confirmPassword")}
        >
          <Input
            id="confirmPassword"
            name="confirmPassword"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            error={!!fieldError("confirmPassword")}
            disabled={disabledByInvite}
          />
        </Field>
        {!disabledByInvite && (
          <Checkbox label="Mostrar lo que escribo" checked={showPassword} onChange={(event) => setShowPassword(event.target.checked)} />
        )}
      </FieldGroup>

      {state.message && !state.ok && !state.fieldErrors && (
        <Callout tone="danger" role="alert" className="mt-3">
          {state.message}
        </Callout>
      )}

      <Button type="submit" className="mt-5 w-full" size="lg" loading={pending} disabled={disabledByInvite}>
        {pending ? "Creando…" : mode === "bootstrap" ? "Crear administrador" : "Crear cuenta"}
      </Button>

      {mode === "bootstrap" && (
        <p className="mt-4 text-center text-xs text-[var(--color-text-subtle)]">
          Esta cuenta recibirá el rol Administrador y podrá invitar al resto del equipo.
        </p>
      )}
    </form>
  )
}
