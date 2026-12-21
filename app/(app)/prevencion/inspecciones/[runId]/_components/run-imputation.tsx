"use client"

import * as React from "react"
import { PdtpFactImputation } from "@/components/prevention/pdtp-fact-imputation"
import { todayInChile } from "@/lib/utils"
import type { RunViewModel } from "./run-view-types"

export type RunImputationModel = Pick<RunViewModel, "run" | "templateId" | "worksiteId">

export const NOT_LINKED_TEXT = "Esta plantilla no está vinculada al programa preventivo en esta faena."

/**
 * A qué compromiso del programa preventivo cuenta esta inspección, en la cabecera
 * de la ficha: «Se imputará a» mientras se ejecuta, «Se imputó a» una vez declarada
 * ejecutada (con la fecha en que se ejecutó). Una inspección tiene dos hechos que
 * acreditan: la ejecución y la revisión; la segunda sólo se nombra cuando alguna
 * actividad la espera, para no repetir el aviso de «no vinculada».
 *
 * Es información para quien ejecuta: no pide configurar nada del programa, y si no
 * se puede consultar no dice nada.
 */
export function RunImputation({ model, className }: { model: RunImputationModel; className?: string }) {
  const { run, templateId, worksiteId } = model
  if (run.status === "cancelled") return null
  const executed = run.status === "completed" || run.status === "reviewed"
  return (
    <div className={className}>
      <PdtpFactImputation
        instrument={{ sourceType: "inspeccion", sourceId: templateId, eventType: "execute" }}
        worksiteId={worksiteId}
        date={executed && run.executedAt ? todayInChile(run.executedAt) : undefined}
        tense={executed ? "past" : "future"}
        emptyText={NOT_LINKED_TEXT}
      />
      {run.status === "completed" && (
        <PdtpFactImputation
          instrument={{ sourceType: "inspeccion", sourceId: templateId, eventType: "review" }}
          worksiteId={worksiteId}
          prefix="Al cerrar la revisión se imputará a"
          emptyText=""
          silentWhenEmpty
        />
      )}
      {run.status === "reviewed" && (
        <PdtpFactImputation
          instrument={{ sourceType: "inspeccion", sourceId: templateId, eventType: "review" }}
          worksiteId={worksiteId}
          date={run.reviewedAt ? todayInChile(run.reviewedAt) : undefined}
          tense="past"
          emptyText=""
          silentWhenEmpty
        />
      )}
    </div>
  )
}
