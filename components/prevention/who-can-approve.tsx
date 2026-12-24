import { UserCheck } from "@phosphor-icons/react/dist/ssr"
import { listPermissionHolders } from "@/lib/services/permission-holders"
import { cn } from "@/lib/utils"

/**
 * «Pueden aprobar: …» bajo una cola o un botón de aprobación (patrón 8 de la
 * auditoría de Prevención 2026-12-09). Si nadie más que quien mira tiene el
 * permiso, lo dice y explica qué pedir, en vez de dejar el ítem trabado sin
 * explicación (FR-08, FR-15, FR-20, FR-27).
 *
 * Server Component asíncrono: se monta en páginas o paneles de servidor.
 */
interface WhoCanApproveProps {
  permission: string
  /** Si la aprobación es por faena, sólo cuentan quienes la tienen asignada (o rol global). */
  worksiteId?: string | null
  currentUserId?: string | null
  /** Qué se aprueba, en minúscula: «esta ejecución», «el plan de emergencia». */
  subject?: string
  className?: string
  /** Quien mira también tiene el permiso: sin esto, la lista de los demás parecía dejarla fuera. */
  viewerCanApprove?: boolean
  /** Tienen el permiso, pero la segregación de esta tarea no los deja: no se nombran. */
  excludeUserIds?: readonly string[]
}

export async function WhoCanApprove({
  permission,
  worksiteId,
  currentUserId,
  subject = "esto",
  className,
  viewerCanApprove = false,
  excludeUserIds,
}: WhoCanApproveProps) {
  const result = await listPermissionHolders({ permission, worksiteId, excludeUserId: currentUserId, excludeUserIds })

  if (result.othersCount === 0) {
    return (
      <p className={cn("flex items-start gap-2 text-xs text-[var(--color-warning-ink)]", className)}>
        <UserCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>
          Nadie más tiene el permiso para aprobar {subject}
          {worksiteId ? " en esta faena" : ""}. Pide a TI que lo asigne a otra persona
          {result.permissionDescription ? ` («${result.permissionDescription}»)` : ""}: nadie aprueba lo propio.
        </span>
      </p>
    )
  }

  const names = result.holders.map((holder) => holder.name)
  const rest = result.othersCount - names.length
  return (
    <p className={cn("flex items-start gap-2 text-xs text-[var(--color-text-muted)]", className)}>
      <UserCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>
        {viewerCanApprove ? "También pueden aprobar" : "Pueden aprobar"} {subject}: {names.join(", ")}
        {rest > 0 ? ` y ${rest} más` : ""}.
      </span>
    </p>
  )
}
