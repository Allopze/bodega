import Link from "next/link"
import type { PdtpPeriodCloseBlocker } from "@/lib/services/pdtp/period-closures"

/**
 * Lo que impide cerrar el mes, con su salida. Hay enlaces que van a la bandeja
 * de aprobaciones, y quien cierra no siempre aprueba: sin ese permiso el enlace
 * terminaba en «acceso denegado», así que se dice a quién pedirlo.
 */
export function CloseBlockerList({ blockers, canApprove }: { blockers: PdtpPeriodCloseBlocker[]; canApprove: boolean }) {
  return (
    <ul className="space-y-1">
      {blockers.map((blocker) => (
        <li key={blocker.key} className="flex flex-wrap items-baseline gap-x-2">
          <span>{blocker.message}</span>
          {blocker.href && (canApprove || !blocker.hrefRequiresApproval
            ? <Link href={blocker.href} className="inline-flex min-h-6 items-center font-medium underline pointer-coarse:min-h-11">{blocker.actionLabel ?? "Resolver"}</Link>
            : <span>Pídeselo a quien aprueba el programa.</span>)}
        </li>
      ))}
    </ul>
  )
}
