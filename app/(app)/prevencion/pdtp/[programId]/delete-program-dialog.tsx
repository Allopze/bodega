"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { countOf } from "@/lib/utils"
import { deletePdtpProgramAction } from "../actions"

export type DeletableProgram = { id: string; title: string; version: number; activityCount: number }

/**
 * Confirmación para eliminar un borrador completo. La comparten «Más acciones» de la
 * ficha y «Zona de peligro» del editor. Qué se puede borrar lo decide el servicio
 * (`deletePdtpProgram`); si se niega, el motivo queda en el diálogo.
 */
export function DeleteProgramDialog({ program, open, onOpenChange, returnFocusRef }: {
  program: DeletableProgram
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocusRef?: React.RefObject<HTMLElement | null>
}) {
  const router = useRouter()
  const { pending, message, setMessage, run } = useOperation()

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!next) setMessage(""); onOpenChange(next) }}
      title="Eliminar el programa completo"
      description={`Se borrarán «${program.title}» v${program.version}, sus ${countOf(program.activityCount, "actividad", "actividades")} y todas las hojas asociadas. Esta acción no se puede deshacer.`}
      confirmLabel="Eliminar definitivamente"
      variant="destructive"
      loading={pending}
      error={message || undefined}
      returnFocusRef={returnFocusRef}
      onConfirm={() => {
        const formData = new FormData()
        formData.set("programId", program.id)
        run(() => deletePdtpProgramAction(null, formData), () => {
          toast.success("Programa eliminado")
          // `replace`: «Atrás» no debe volver a la ficha de un programa que ya no existe.
          router.replace("/prevencion/pdtp/programas")
        })
      }}
    />
  )
}
