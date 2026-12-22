"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useOperation } from "@/lib/hooks/use-operation"
import { createPdtpRevisionAction } from "../actions"

/**
 * Abre la revisión del programa activo. Se confirma porque un clic por
 * curiosidad dejaba un borrador a la vista de todos en el historial, y nada
 * decía que el programa vigente seguía igual.
 */
export function CreatePdtpRevisionButton({ sourceProgramId, label = "Crear revisión" }: { sourceProgramId: string; label?: string }) {
  const router = useRouter()
  const operation = useOperation()
  const [confirming, setConfirming] = useState(false)

  function createRevision() {
    operation.run(
      async () => {
        const result = await createPdtpRevisionAction(sourceProgramId)
        return {
          ...result,
          data: result.programId
            ? { programId: result.programId, programStatus: result.programStatus }
            : undefined,
        }
      },
      (result) => {
        const programId = typeof result.data?.programId === "string" ? result.data.programId : undefined
        const programStatus = typeof result.data?.programStatus === "string" ? result.data.programStatus : "draft"
        if (programId) router.push(programStatus === "draft" ? `/prevencion/pdtp/${programId}/editar` : `/prevencion/pdtp/${programId}`)
      },
    )
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button size="sm" variant="secondary" loading={operation.pending} onClick={() => setConfirming(true)}>{label}</Button>
      {operation.message && <span className="text-xs text-[var(--color-danger)]" role="status">{operation.message}</span>}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Crear una revisión del programa"
        description="Se abre un borrador con una copia del programa para corregirlo. El programa vigente sigue igual hasta que la revisión se apruebe y se active. Si ya hay una revisión abierta, se abre ésa."
        confirmLabel="Crear revisión"
        loading={operation.pending}
        onConfirm={() => { setConfirming(false); createRevision() }}
      />
    </span>
  )
}
