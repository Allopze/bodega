"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { approveInspectionTemplateAction } from "../../actions"

export type BaseTemplateDraft = { id: string; name: string; version: number }

const BATCH_REASON = "Aprobación en lote de las plantillas base del catálogo (sin planilla oficial que contrastar)."

/**
 * «Aprobar plantillas base» (CTL-18 / FR-19): al empezar, programar una
 * inspección falla porque casi ninguna plantilla está aprobada. Aprueba de una
 * vez los borradores que nacen de una definición de la plataforma, sin anexo
 * oficial que contrastar, por la misma acción que el diálogo de cada fila (con
 * su permiso, su historial y el reemplazo de la versión anterior). Los anexos
 * oficiales siguen pidiendo su planilla y su paridad: no entran.
 */
export function ApproveBaseTemplatesButton({ drafts }: { drafts: BaseTemplateDraft[] }) {
  const [open, setOpen] = React.useState(false)
  const router = useRouter()
  const operation = useOperation()
  if (drafts.length === 0) return null

  const approveAll = () => {
    operation.run(async () => {
      // Una por una: cada aprobación reemplaza la vigente de su propio código y
      // tiene su lock optimista; en paralelo no ganan nada.
      const failures: string[] = []
      for (const draft of drafts) {
        const result = await approveInspectionTemplateAction({ templateId: draft.id, expectedVersion: draft.version, reason: BATCH_REASON })
        if (!result.ok) failures.push(`${draft.name}: ${result.message ?? "no se pudo aprobar"}`)
      }
      const approved = drafts.length - failures.length
      if (approved > 0) router.refresh()
      return failures.length === 0
        ? { ok: true, message: approved === 1 ? "1 plantilla aprobada." : `${approved} plantillas aprobadas.` }
        : { ok: false, message: `${approved} aprobada(s); falló: ${failures.join(" · ")}` }
    }, (result) => {
      toast.success(result.message ?? "Plantillas aprobadas.")
      setOpen(false)
    })
  }

  return (
    <>
      <Button variant="secondary" size="sm" className="mt-1 min-h-11 text-xs sm:min-h-0" onClick={() => setOpen(true)}>
        Aprobar plantillas base
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={drafts.length === 1 ? "Aprobar 1 plantilla base" : `Aprobar ${drafts.length} plantillas base`}
        description="Congela el contenido de cada borrador y reemplaza la versión aprobada anterior del mismo instrumento. Queda registrada tu aprobación en cada una. Los anexos oficiales no entran: piden su planilla."
        confirmLabel="Aprobar"
        loading={operation.pending}
        error={operation.messageTone === "error" ? operation.message : undefined}
        onConfirm={approveAll}
      >
        <ul className="max-h-40 list-inside list-disc overflow-y-auto text-sm text-[var(--color-text)]">
          {drafts.map((draft) => <li key={draft.id}>{draft.name}</li>)}
        </ul>
      </ConfirmDialog>
    </>
  )
}
