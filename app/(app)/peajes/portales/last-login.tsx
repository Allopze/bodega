import { Badge } from "@/components/ui/badge"
import type { Login } from "@/lib/fleet/tolls/board"
import { formatDateTime } from "@/lib/utils"

/** Si la clave guardada sirve, según la última vez que se entró al portal. */
export function LastLogin({ hasAccess, login }: { hasAccess: boolean; login: Login | null }) {
  if (!hasAccess) return <Badge size="sm" variant="warning">Sin acceso</Badge>
  if (!login) return <span className="text-[var(--color-text-muted)]">Sin probar</span>
  if (login.ok) return <>{formatDateTime(login.at)}</>
  return (
    <>
      <Badge size="sm" variant="danger">No pudo entrar</Badge> {formatDateTime(login.at)}
      {login.error && <span className="block text-xs text-[var(--color-text-muted)]">{login.error}</span>}
    </>
  )
}
