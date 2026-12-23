"use client"

import * as React from "react"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { setTrainingCourseActiveAction } from "./actions"

export type CourseActiveTarget = { id: string; code: string; title: string; isActive: boolean }

/**
 * Activar o desactivar un curso, desde la lista y desde su ficha.
 *
 * Activar es inmediato. Desactivar pide confirmar, porque tiene consecuencias
 * que quien lo pulsa no ve: el curso deja de ofrecerse al registrar sesiones y
 * las actividades del programa preventivo vinculadas a él quedan «Pendientes de
 * habilitación» hasta que se vuelva a activar. Nada se borra ni se reescribe.
 */
export function useCourseActiveToggle({ onChanged }: { onChanged?: () => void } = {}) {
  const operation = useOperation()
  const [target, setTarget] = React.useState<CourseActiveTarget | null>(null)

  function run(course: CourseActiveTarget, active: boolean) {
    operation.run(
      () => setTrainingCourseActiveAction({ id: course.id, active }),
      (result) => {
        setTarget(null)
        toast.success(result.message ?? (active ? "Curso activado." : "Curso desactivado."))
        onChanged?.()
      },
      // Sin el diálogo abierto no hay dónde mostrar el rechazo: va como aviso.
      (result) => { if (!result.fieldErrors && !target) toast.error(result.message ?? "No se pudo cambiar el estado del curso.") },
    )
  }

  function request(course: CourseActiveTarget) {
    operation.setMessage("")
    if (course.isActive) setTarget(course)
    else run(course, true)
  }

  const dialog = (
    <ConfirmDialog
      open={target !== null}
      onOpenChange={(open) => { if (!open) { setTarget(null); operation.setMessage("") } }}
      title={target ? `Desactivar ${target.code}` : "Desactivar curso"}
      description={target
        ? `«${target.title}» deja de ofrecerse al registrar sesiones y las actividades del programa preventivo vinculadas a él quedan pendientes de habilitación hasta que lo actives de nuevo. Las sesiones ya registradas se conservan.`
        : ""}
      variant="warning"
      confirmLabel="Desactivar curso"
      loading={operation.pending}
      error={operation.messageTone === "error" ? operation.message : undefined}
      onConfirm={() => { if (target) run(target, false) }}
    />
  )

  return { request, dialog, pending: operation.pending }
}
