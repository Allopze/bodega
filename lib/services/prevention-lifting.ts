/**
 * lib/services/prevention-lifting.ts
 *
 * Contrato compartido de la Tanda 3 del plan normativo (Paso 0). Lo completa la
 * línea 3-A (izaje); la línea 3-B (permisos de trabajo) llama a
 * `assertLiftingPlanReady` al habilitar un permiso de categoría `izaje` y monta
 * `LiftingPlanSection` en su ficha.
 *
 * Fuera de la minería el plan de izaje es [MANDANTE]/[BP]: no se cita una ley
 * general que lo exija (art. 184 CT y art. 10 DS 44 son el deber de fondo).
 */

import { eq } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import { preventionLiftingPlans, type PreventionLiftingPlan } from "@/db/schema"

type Client = DB | Tx

export class LiftingPlanIncompleteError extends Error {
  constructor(public readonly gaps: string[]) {
    super(`El permiso de izaje no se puede habilitar: ${gaps.join("; ")}.`)
    this.name = "LiftingPlanIncompleteError"
  }
}

/** % de utilización de la grúa: (carga + accesorios) / capacidad de tabla. `null` sin capacidad. */
export function liftingUtilizationPct(plan: Pick<PreventionLiftingPlan, "loadWeightKg" | "riggingWeightKg" | "chartCapacityKg">): number | null {
  if (!plan.chartCapacityKg || plan.chartCapacityKg <= 0) return null
  return Math.round(((plan.loadWeightKg + (plan.riggingWeightKg ?? 0)) / plan.chartCapacityKg) * 1000) / 10
}

export async function getLiftingPlanForPermit(permitId: string, client: Client = db): Promise<PreventionLiftingPlan | null> {
  const [row] = await client.select().from(preventionLiftingPlans).where(eq(preventionLiftingPlans.permitId, permitId)).limit(1)
  return row ?? null
}

/**
 * Lo que falta para habilitar el permiso. Paso 0: sólo exige que el plan
 * exista y no supere el 100 % de la tabla. 3-A agrega accesorios vencidos,
 * operador/rigger/señalero y el umbral de izaje crítico.
 */
export async function getLiftingPlanGaps(permitId: string, client: Client = db): Promise<string[]> {
  const plan = await getLiftingPlanForPermit(permitId, client)
  if (!plan) return ["falta el plan de izaje"]
  const gaps: string[] = []
  const utilization = liftingUtilizationPct(plan)
  if (utilization !== null && utilization > 100) gaps.push(`la carga supera la capacidad de la tabla (${utilization} %)`)
  return gaps
}

/** Compuerta de habilitación. Lanza `LiftingPlanIncompleteError` con la lista de lo que falta. */
export async function assertLiftingPlanReady(permitId: string, client: Client = db): Promise<void> {
  const gaps = await getLiftingPlanGaps(permitId, client)
  if (gaps.length > 0) throw new LiftingPlanIncompleteError(gaps)
}
