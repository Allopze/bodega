"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { z, ZodError } from "zod"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  linkPdtpActivitySource,
  resolvePdtpUpdateObligation,
  type RiskLegalAccess,
} from "@/lib/services/prevention-risk-legal"
import { linkPdtpMiperControlsBulk } from "@/lib/services/pdtp/miper-coverage"
import type { ActionState } from "@/lib/validation/prevention"

const miperBulkLinkSchema = z.object({
  activityId: z.string().min(1),
  worksiteId: z.string().min(1),
  controlIds: z.array(z.string().min(1)).min(1, "Elige al menos una medida para vincular.").max(100),
  justification: z.string().trim().min(10, "La justificación debe tener al menos 10 caracteres.").max(3000),
})

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): RiskLegalAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

async function run(access: RiskLegalAccess, operation: (access: RiskLegalAccess) => Promise<unknown>): Promise<ActionState> {
  try {
    await operation(access)
    revalidatePath("/prevencion/pdtp/cobertura")
    // La ficha del programa también muestra la cobertura de la MIPER.
    revalidatePath("/prevencion/pdtp/[programId]", "page")
    return { ok: true }
  } catch (error) {
    if (error instanceof ZodError) return actionErrorResult(error, "Revisa los campos marcados.")
    // Los servicios PDTP lanzan sus reglas de negocio como `new Error("texto
    // para el operador")` y son la única pista de por qué la operación no
    // avanza. `safeActionMessage` las deja pasar y sigue ocultando los errores
    // de driver y de esquema.
    return actionErrorResult(error, "No se pudo completar la acción. Intenta nuevamente.")
  }
}

export async function linkPdtpActivitySourceAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => linkPdtpActivitySource(input, access))
}

export async function resolvePdtpUpdateObligationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => resolvePdtpUpdateObligation(input, access))
}

/**
 * PRG-01: vincula varias medidas de la MIPER vigente a una misma actividad del
 * programa, todo o nada (una sola transacción, mismas reglas que el vínculo
 * individual).
 */
export async function linkPdtpMiperControlsBulkAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), async (access) => {
    await linkPdtpMiperControlsBulk(miperBulkLinkSchema.parse(input), access)
  })
}
