import { redirect } from "next/navigation"

/**
 * Destino del rechazo en una vista de impresión (UIUX-138).
 *
 * Las vistas de impresión mandaban a `/login` tanto a quien no tenía sesión
 * como a quien la tenía y le faltaba el permiso. En el segundo caso el login
 * reencamina al inicio sin explicar nada: la persona cree que el enlace está
 * roto. `requireAuth` y `requirePermission` distinguen los dos casos en el
 * mensaje del error, y de ahí sale el destino correcto.
 *
 * Se llama **desde el `catch`**: `redirect()` lanza su propia excepción y dentro
 * del `try` la capturaría el mismo `catch`.
 */
export function redirectPrintRejection(error: unknown, from: string): never {
  const message = error instanceof Error ? error.message : ""
  if (message.startsWith("Unauthorized")) {
    redirect(`/login?callbackUrl=${encodeURIComponent(from)}`)
  }
  redirect(`/forbidden?desde=${encodeURIComponent(from)}`)
}
