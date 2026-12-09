"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardAnyPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { savePreventionIncidentPeople } from "@/lib/services/prevention-incidents"
import type { ActionState } from "@/lib/validation/masters"

/**
 * Agrega o corrige las personas de un incidente (INC-05), sexo incluido, mientras
 * el expediente no esté cerrado. Quien reporta, tría o investiga puede hacerlo;
 * el servicio vuelve a comprobar el permiso y la faena.
 */
export async function savePreventionIncidentPeopleAction(input: unknown): Promise<ActionState> {
  const guard = await guardAnyPermission(["prevention:incidents:report", "prevention:incidents:triage", "prevention:incidents:investigate"])
  if (guard.error) return guard.error
  try {
    const session = guard.session
    const result = await savePreventionIncidentPeople({
      input,
      access: {
        ctx: { userId: session.user.id },
        scope: resolveWorksiteScope(session),
        permissions: session.user.permissions,
        roles: session.user.roles ?? [],
      },
    })
    revalidatePath("/prevencion/incidentes")
    revalidatePath(`/prevencion/incidentes/${result.incidentId}`)
    return { ok: true, message: result.added + result.updated === 0 ? "No había cambios que guardar" : "Personas del incidente actualizadas" }
  } catch (error) {
    return actionErrorResult(error, "No se pudieron guardar las personas del incidente")
  }
}
