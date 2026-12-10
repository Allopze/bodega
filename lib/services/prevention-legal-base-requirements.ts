/**
 * «Cargar requisitos base» (GOB-13): siembra idempotente del catálogo base de
 * requisitos legales por artículo (`lib/prevention/legal-requirements-base.ts`).
 * Crea borradores con `createLegalRequirementDraft`; un código que ya tiene
 * cualquier versión se omite, así repetir la acción no duplica nada.
 */
import { inArray } from "drizzle-orm"
import { db } from "@/db"
import { preventionLegalRequirements } from "@/db/schema"
import { BASE_LEGAL_REQUIREMENTS } from "@/lib/prevention/legal-requirements-base"
import { createLegalRequirementDraft, type RiskLegalAccess } from "@/lib/services/prevention-risk-legal"

export async function loadBaseLegalRequirements(access: RiskLegalAccess): Promise<{ created: number; skipped: number }> {
  const codes = BASE_LEGAL_REQUIREMENTS.map((item) => item.code)
  const existing = await db.select({ code: preventionLegalRequirements.code }).from(preventionLegalRequirements)
    .where(inArray(preventionLegalRequirements.code, codes))
  const present = new Set(existing.map((row) => row.code))
  let created = 0
  for (const item of BASE_LEGAL_REQUIREMENTS) {
    if (present.has(item.code)) continue
    await createLegalRequirementDraft(item, access)
    created += 1
  }
  return { created, skipped: BASE_LEGAL_REQUIREMENTS.length - created }
}
