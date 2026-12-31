import type { Session } from "next-auth"
import { serviceWorksiteScope } from "@/lib/auth/scope"

/** Falla con un mensaje para quien usa la pantalla; las acciones lo devuelven tal cual. */
export class ClientPortalError extends Error {
  /** Mensajes por campo del formulario, si la falla es de lo que se escribió. */
  readonly fieldErrors?: Record<string, string[]>

  constructor(message: string, fieldErrors?: Record<string, string>) {
    super(message)
    this.name = "ClientPortalError"
    if (fieldErrors) this.fieldErrors = Object.fromEntries(Object.entries(fieldErrors).map(([field, text]) => [field, [text]]))
  }
}

/** Todos los campos malos a la vez: corregir de a uno obliga a enviar tres veces. */
export function invalidFields(errors: Record<string, string>): ClientPortalError {
  return new ClientPortalError(Object.values(errors).join(". "), errors)
}

/** Primer problema de cada campo de un `safeParse` fallido. */
export function issuesByField(error: { issues: Array<{ path: PropertyKey[]; message: string }> }): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const issue of error.issues) errors[String(issue.path[0] ?? "")] ??= issue.message
  return errors
}

/** Persona de Chome que trabaja en Mandantes, con las faenas que alcanza. */
export interface MandantesActor {
  userId: string
  email: string | null
  name: string | null
  worksites: string[] | "all"
}

export function mandantesActor(session: Session): MandantesActor {
  return {
    userId: session.user.id,
    email: session.user.email ?? null,
    name: session.user.name ?? null,
    worksites: serviceWorksiteScope(session),
  }
}
