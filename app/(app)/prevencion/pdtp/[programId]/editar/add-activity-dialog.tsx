"use client"

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { SavedActivity } from "@/components/prevention/pdtp-activity-creator/types"
import { GuidedActivityForm } from "./guided-activity-form"

/** Clases de los diálogos del creador: anchos en escritorio, pantalla completa en el teléfono. */
export const CREATOR_DIALOG_CLASS = "overflow-y-auto max-sm:h-dvh max-sm:max-h-dvh max-sm:w-full max-sm:max-w-full max-sm:rounded-none"

type Props = Omit<React.ComponentProps<typeof GuidedActivityForm>, "hideHeader" | "returnTo" | "onSaved" | "onCancel" | "programId"> & {
  programId: string
  open: boolean
  onClose: () => void
  onSaved: (saved: SavedActivity) => void
}

/**
 * «Agregar actividad» (regla A3: la pestaña es la lista y el formulario se abre
 * encima). Un clic fuera no lo cierra; al cerrarlo a propósito, lo escrito queda
 * en el borrador local del formulario y vuelve al abrirlo.
 */
export function AddActivityDialog({ open, onClose, onSaved, programId, ...formProps }: Props) {
  // Tras guardar, el foco lo pone la lista en la fila nueva, no en el botón que abrió.
  const focusGoesToRow = React.useRef(false)

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent
        stableHeight
        className={`max-w-3xl ${CREATOR_DIALOG_CLASS}`}
        onInteractOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          if (focusGoesToRow.current) event.preventDefault()
          focusGoesToRow.current = false
        }}
      >
        <DialogHeader>
          <DialogTitle>Agregar actividad</DialogTitle>
          <DialogDescription>Contesta las preguntas y guarda: queda en la lista del programa.</DialogDescription>
        </DialogHeader>
        <GuidedActivityForm
          {...formProps}
          programId={programId}
          hideHeader
          returnTo={`/prevencion/pdtp/${programId}/editar?agregar=1`}
          onSaved={(saved) => {
            focusGoesToRow.current = saved.activityId !== null
            onSaved(saved)
          }}
          onCancel={onClose}
        />
      </DialogContent>
    </Dialog>
  )
}
