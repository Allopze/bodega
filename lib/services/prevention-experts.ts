/**
 * lib/services/prevention-experts.ts
 *
 * Contrato compartido de la Tanda 2 del plan normativo (Paso 0): el experto en
 * prevención vigente (arts. 50-55 DS 44). Lo leen el Departamento de Prevención
 * (2-C, que además lo registra) y el informe mensual del programa (2-D, que lo
 * firma con su nombre).
 */

import { and, desc, eq, gte, isNull, lte, or } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import { preventionExperts, type PreventionExpert } from "@/db/schema"
import { todayInChile } from "@/lib/utils"

type Client = DB | Tx

export const EXPERT_CATEGORY_LABEL: Record<"tecnico" | "profesional", string> = {
  tecnico:     "Técnico",
  profesional: "Profesional",
}

export const EXPERT_CONTRACT_LABEL: Record<"planta" | "honorarios" | "externo", string> = {
  planta:     "Contrato de planta",
  honorarios: "Honorarios",
  externo:    "Servicio externo",
}

/**
 * El experto vigente en la fecha (hoy en Chile por defecto): activo, con
 * `valid_from` ≤ fecha y sin término o con término ≥ fecha. Si hubiera más de
 * uno, el de designación más reciente. `null` si no hay ninguno registrado.
 */
export async function getActiveExpert(
  client: Client = db,
  onDate: string = todayInChile(),
): Promise<PreventionExpert | null> {
  const [row] = await client
    .select()
    .from(preventionExperts)
    .where(and(
      eq(preventionExperts.isActive, true),
      lte(preventionExperts.validFrom, onDate),
      or(isNull(preventionExperts.validTo), gte(preventionExperts.validTo, onDate)),
    ))
    .orderBy(desc(preventionExperts.validFrom), desc(preventionExperts.createdAt))
    .limit(1)
  return row ?? null
}
