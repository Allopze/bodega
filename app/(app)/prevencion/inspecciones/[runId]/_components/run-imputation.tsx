import { FactImputationLine } from "@/components/prevention/pdtp-fact-imputation"
import type { RunViewModel } from "./run-view-types"

export type RunImputationModel = Pick<RunViewModel, "run" | "imputation">

export const NOT_LINKED_TEXT = "Esta plantilla no está vinculada al programa preventivo en esta faena."

/**
 * A qué compromiso del programa preventivo cuenta esta inspección, en la cabecera
 * de la ficha: «Se imputará a» mientras se ejecuta, «Se imputó a» una vez declarada
 * ejecutada. Una inspección tiene dos hechos que acreditan: la ejecución y la
 * revisión; la segunda sólo se nombra cuando alguna actividad la espera, para no
 * repetir el aviso de «no vinculada».
 *
 * La respuesta llega calculada por la página (`run-imputation-data.ts`): esta
 * pantalla funciona sin conexión y no consulta nada al montarse. Es información
 * para quien ejecuta: no pide configurar nada del programa, y lo que no se pudo
 * consultar no se dice.
 */
export function RunImputation({ model, className }: { model: RunImputationModel; className?: string }) {
  const { run, imputation } = model
  if (run.status === "cancelled" || !imputation) return null
  const executed = run.status === "completed" || run.status === "reviewed"
  const { execute, review } = imputation
  const showReview = executed && review !== null && review.length > 0
  if (execute === null && !showReview) return null
  return (
    <div className={className}>
      {execute !== null && (
        <FactImputationLine
          activities={execute}
          prefix={executed ? "Se imputó a" : "Se imputará a"}
          emptyText={NOT_LINKED_TEXT}
        />
      )}
      {showReview && review && (
        <FactImputationLine
          activities={review}
          prefix={run.status === "completed" ? "Al cerrar la revisión se imputará a" : "Se imputó a"}
        />
      )}
    </div>
  )
}
