"use client"

import { useMutation } from "@tanstack/react-query"
import { getProviders, signIn } from "next-auth/react"
import { useRouter, useSearchParams } from "next/navigation"
import { safeInternalPath } from "@/lib/navigation"

interface LoginInput {
  email:    string
  password: string
}

interface LoginResult {
  ok:    boolean
  error?: string
}

// Mensajes textuales, en constantes propias: `hooks-use-login.test.tsx` asserta
// `LoginResult` por igualdad exacta (`toEqual`), así que un campo `kind` en el
// resultado rompería 4 de sus 5 casos. `loginErrorKind` deriva el tipo de error
// del texto del mensaje en vez de ampliar la forma del resultado — el mensaje
// no cambia, el test no se toca.
const IP_RATE_LIMITED_MESSAGE = "Demasiados intentos desde esta conexión a internet. Espera 15 minutos antes de intentarlo de nuevo."
const EMAIL_RATE_LIMITED_MESSAGE = "Esta cuenta ha sido bloqueada temporalmente. Espera 15 minutos antes de intentarlo de nuevo."
const CREDENTIALS_MESSAGE = "Correo o contraseña incorrectos."

const NO_CONNECTION_MESSAGE = "No pudimos conectarnos. Revisa la señal y vuelve a intentarlo."

export const GENERIC_LOGIN_ERROR = "No pudimos iniciar sesión. Intenta nuevamente."

function authErrorMessage({ error, code }: { error?: string; code?: string }) {
  // U-02: el bloqueo por intentos viene en `code` (lib/auth/auth.ts); `error` dice «CredentialsSignin» igual que con una
  // contraseña mala.
  if (code === "ip_rate_limited") {
    return IP_RATE_LIMITED_MESSAGE
  }
  if (code === "email_rate_limited") {
    return EMAIL_RATE_LIMITED_MESSAGE
  }
  if (error === "CredentialsSignin") {
    return CREDENTIALS_MESSAGE
  }

  return GENERIC_LOGIN_ERROR
}

/**
 * Entra con correo y contraseña sin salir de la pantalla. La usan el ingreso, el de la app del mecánico y el registro.
 *
 * Sin datos, `signIn` de Auth.js no avisa: si no alcanza a leer los proveedores manda la página a `/api/auth/error`, y
 * con ella se van lo escrito y el enlace que se venía siguiendo. Por eso se leen antes.
 */
export async function signInWithPassword(email: string, password: string): Promise<LoginResult> {
  try {
    const result = await getProviders() && await signIn("credentials", { email, password, redirect: false })
    if (!result) return { ok: false, error: NO_CONNECTION_MESSAGE }
    return result.error ? { ok: false, error: authErrorMessage(result) } : { ok: true }
  } catch (error) {
    // `fetch` sin red rechaza con TypeError; lo demás es una respuesta que no se entiende.
    return { ok: false, error: error instanceof TypeError ? NO_CONNECTION_MESSAGE : GENERIC_LOGIN_ERROR }
  }
}

export type LoginErrorKind = "credentials" | "rate_limited" | "unknown"

/**
 * Clasifica el mensaje de `LoginResult.error` para que la UI pueda distinguir
 * "corrige el campo" (credentials) de "espera" (rate_limited) sin pintar los
 * inputs en rojo cuando no hay nada que el usuario deba corregir en ellos.
 */
export function loginErrorKind(message: string): LoginErrorKind {
  if (message === CREDENTIALS_MESSAGE) return "credentials"
  if (message === IP_RATE_LIMITED_MESSAGE || message === EMAIL_RATE_LIMITED_MESSAGE) return "rate_limited"
  return "unknown"
}

/**
 * Handles credentials login with React Query.
 * Returns `{ ok, error }` — callers show the error message directly.
 * `home`: a dónde entra quien no venía siguiendo un enlace.
 */
export function useLogin(home = "/") {
  const router       = useRouter()
  const searchParams = useSearchParams()
  // Sin `callbackUrl` entra por `/`, que decide el aterrizaje por permisos: el mecánico de campo va a su app y el resto
  // al tablero (M10, `lib/auth/field-landing.ts`). Con un destino explícito, ese destino manda.
  const callbackUrl  = safeInternalPath(searchParams.get("callbackUrl"), home)

  return useMutation({
    // Sin señal tiene que decirlo: por defecto el envío queda en pausa y el botón dice «Ingresando...» sin fin.
    networkMode: "always",
    mutationFn: async ({ email, password }: LoginInput): Promise<LoginResult> => {
      const result = await signInWithPassword(email, password)
      if (!result.ok) return result

      router.push(callbackUrl)
      router.refresh()
      return result
    },
  })
}
