"use client"

import {useEffect} from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { Button } from "@/components/ui/button"
import { updateEmailNotifications } from "./actions"

const INITIAL = { ok: false as boolean, message: undefined as string | undefined }

export function EmailNotificationsForm({ enabled }: { enabled: boolean }) {
  const [state, formAction, isPending, , justSucceeded] = useFormAction(updateEmailNotifications, { initialState: INITIAL })

  // Sólo el error va a toast: el éxito lo dicen el check del botón y el «Activadas / Desactivadas» de al lado.
  useEffect(() => {
    if (!state.ok && state.message) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium text-[var(--color-text)]">Notificaciones por correo</p>
        <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">
          Recibe un correo cuando una solicitud cambie de estado.
        </p>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span className="text-xs text-[var(--color-text-subtle)]">
          {enabled ? "Activadas" : "Desactivadas"}
        </span>
        <input type="hidden" name="emailNotifications" value={enabled ? "false" : "true"} />
        <Button type="submit" variant="secondary" size="sm" loading={isPending} done={justSucceeded}>
          {enabled ? "Desactivar" : "Activar"}
        </Button>
      </div>
    </form>
  )
}
