"use client"

import { useRouter } from "next/navigation"
import { reviewSyncRejectionAction } from "@/app/(app)/mantencion/ot/rechazos-actions"
import { Button } from "@/components/ui/button"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"

/** «Marcar revisado» de un envío del teléfono que la plataforma no aceptó (MEC-REJ-1): sale de la lista de pendientes. */
export function SyncRejectionReviewButton({ id, className }: { id: string; className?: string }) {
  const router = useRouter()
  const op = useOperation()
  return (
    <span className={className}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={op.pending}
        onClick={() => op.run(
          () => reviewSyncRejectionAction({ id }),
          (result) => {
            toast.success(result.message ?? "Marcado como revisado.")
            router.refresh()
          },
        )}
      >
        {op.pending ? "Marcando…" : "Marcar revisado"}
      </Button>
      {op.message && <span role="alert" className="ml-2 text-xs text-[var(--color-danger-ink)]">{op.message}</span>}
    </span>
  )
}
