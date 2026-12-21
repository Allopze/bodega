"use client"

import { Button } from "@/components/ui/button"
import { SubmitButton } from "@/components/ui/submit-button"
import { cn } from "@/lib/utils"

/**
 * Pie de los formularios de ajustes de Administración: «Descartar cambios» y «Guardar cambios», siempre
 * en el mismo lugar (abajo a la derecha del formulario) y con las mismas palabras. Va dentro del
 * `<form>`: `SubmitButton` lee el estado de envío del formulario que lo contiene.
 *
 * «Descartar cambios» recarga la pantalla: es lo único que devuelve los campos al valor guardado
 * también después de un envío rechazado, cuando el formulario conserva lo tecleado (`keep`).
 *
 * `done` es el `justSucceeded` de `useFormAction`/`useOperation`: la persona se queda en la misma
 * vista, así que el aviso de éxito es el «✓ Guardado» del botón y no un toast.
 */
export function SettingsFormFooter({
  done,
  className,
}: {
  done: boolean
  className?: string
}) {
  return (
    <div className={cn("flex justify-end gap-2", className)}>
      <Button type="button" variant="secondary" onClick={(event) => {
        event.currentTarget.form?.setAttribute("data-discarding", "")
        window.location.reload()
      }}>
        Descartar cambios
      </Button>
      <SubmitButton label="Guardar cambios" loadingLabel="Guardando…" done={done} />
    </div>
  )
}
