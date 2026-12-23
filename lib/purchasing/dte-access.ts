import type { Session } from "next-auth"
import { can } from "@/lib/auth/can"
import { isGlobalRole } from "@/lib/auth/scope"

/**
 * Quién ve los documentos tributarios recibidos (bandeja, PDF, XML y reportes DTE). Un DTE es de la
 * empresa y no tiene faena hasta que se adjunta a una OC, así que `purchasing:view` no basta: un rol
 * de faena (el administrador de contrato) ve sus OC y las facturas de esas OC, no la bandeja completa.
 */
export function canViewDteDocuments(session: Session | null): boolean {
  return can(session, "purchasing:view") && isGlobalRole(session)
}
