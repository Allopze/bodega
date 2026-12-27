"use client"

/** Lo que está pasando con el traslado, arriba de cualquier vista. */
import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useOperation } from "@/lib/hooks/use-operation"
import { BLOCK_MESSAGES, missingText, transferErrorMessage, type TransferBlock } from "@/lib/integrations/talana/hr/hr-messages"
import type { TransferRunView } from "@/lib/integrations/talana/hr/hr-read"
import { toast } from "@/lib/toast"
import { formatDateTime } from "@/lib/utils"
import { acceptBlockAction, transferProgressAction } from "./actions"

const POLL_MS = 4_000

const nameOf = (run: TransferRunView) => `${run.mode === "simulate" ? "La simulación" : "El traslado"} del ${formatDateTime(run.startedAt)}`

export function RunningNotice() {
  const router = useRouter()

  React.useEffect(() => {
    let left = false
    let timer: ReturnType<typeof setTimeout>
    const ask = async () => {
      // Sin señal se vuelve a preguntar.
      const progress = await transferProgressAction().catch(() => null)
      if (left) return
      if (!progress || (progress.ok && progress.running)) {
        timer = setTimeout(ask, POLL_MS)
        return
      }
      // Si se detuvo o falló, el aviso queda en la página.
      if (progress.ok && progress.status === "success") toast.success("Listo: terminó de leer Talana.")
      if (progress.ok && progress.status === "partial") toast.warning("Terminó, pero hubo personas que no se pudieron guardar. Están en «Diferencias».")
      router.refresh()
    }
    timer = setTimeout(ask, POLL_MS)
    return () => {
      left = true
      clearTimeout(timer)
    }
  }, [router])

  return (
    <Callout tone="info" title="Leyendo Talana" className="mb-4">
      Tarda unos minutos. Puedes cerrar esta página y volver después.
    </Callout>
  )
}

export function BlockedNotice({ run, block }: { run: TransferRunView; block: TransferBlock }) {
  const [open, setOpen] = React.useState(false)
  const op = useOperation()
  const { title, help, canAccept } = BLOCK_MESSAGES[block]

  function accept() {
    op.run(() => acceptBlockAction(run.id), (result) => {
      toast.success(result.message ?? "Aceptado.")
      setOpen(false)
    })
  }

  return (
    <>
      <Callout tone="danger" role="alert" title={`${nameOf(run)} se detuvo. No cambió nada en Chome.`} className="mb-4">
        <p>{title} {run.drop && missingText(run.drop)} {run.blockAccepted ? "Ya está aceptado: la próxima vez sigue adelante." : help}</p>
        {canAccept && !run.blockAccepted && (
          <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={() => setOpen(true)}>Aceptar</Button>
        )}
      </Callout>
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => { if (!next) op.setMessage(""); setOpen(next) }}
        title="¿Lo revisaste en Talana?"
        description={`La próxima vez el traslado sigue adelante y deja Chome igual que Talana.${run.drop ? ` Si entonces faltan más de ${run.drop.missing}, se vuelve a detener.` : ""}`}
        confirmLabel="Sí, aceptar"
        variant="warning"
        loading={op.pending}
        error={op.message || undefined}
        onConfirm={accept}
      />
    </>
  )
}

export function FailedNotice({ run, showing }: { run: TransferRunView; showing: string | null }) {
  return (
    <Callout tone="warning" title={`${nameOf(run)} no terminó`} className="mb-4">
      {transferErrorMessage(run.errorCode)} {showing && `Lo que ves es del ${formatDateTime(showing)}.`}
    </Callout>
  )
}
