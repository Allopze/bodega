"use server"

import { eq } from "drizzle-orm"
import { db } from "@/db"
import { preventionIncidents } from "@/db/schema"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { scopeAllows } from "@/lib/services/prevention-incident-access"
import { listPermissionHolders, type PermissionHoldersResult } from "@/lib/services/permission-holders"

/**
 * Quién puede aprobar la revisión de calidad RE-20 (INC-24): la persona que
 * mira la etapa 5 sin el permiso, o que integra el equipo, necesita saber a
 * quién pedírsela. El componente es cliente, así que lo consulta por acá.
 * Sólo devuelve nombres de personas con el permiso, que ya se muestran como
 * responsables dentro del expediente.
 */
export async function listRe20QualityReviewersAction(
  incidentId: string,
): Promise<{ ok: true; holders: PermissionHoldersResult } | { ok: false }> {
  const guard = await guardPermission("prevention:incidents:view")
  if (guard.error) return { ok: false }
  const [incident] = await db
    .select({ worksiteId: preventionIncidents.worksiteId })
    .from(preventionIncidents)
    .where(eq(preventionIncidents.id, incidentId))
    .limit(1)
  // INC-24: sin alcance sobre la faena del incidente no se revela quién revisa allí.
  if (!incident || !scopeAllows(resolveWorksiteScope(guard.session), incident.worksiteId)) return { ok: false }
  const holders = await listPermissionHolders({
    permission: "prevention:incidents:review_quality",
    worksiteId: incident.worksiteId,
    excludeUserId: guard.session.user.id,
  })
  return { ok: true, holders }
}
