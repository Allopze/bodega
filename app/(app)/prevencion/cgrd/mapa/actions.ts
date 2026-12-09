"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { ZodError } from "zod"
import { unexpectedActionError } from "@/lib/actions/safe-server-action"
import { RiskLegalDomainError } from "@/lib/services/prevention-risk-legal-errors"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  addRiskMapMarker,
  confirmRiskMapUpToDate,
  removeRiskMapMarker,
} from "@/lib/services/prevention-risk-map"
import type { RiskLegalAccess } from "@/lib/services/prevention-risk-legal"
import type { ActionState } from "@/lib/validation/prevention"

/*
 * El mapa exige `prevention:risk:edit`, no un permiso del CGRD: los marcadores
 * son entradas de la matriz IPER publicada. Mudar la pantalla a CGRD el
 * 2026-09-22 no mudó el dato. Ver
 * docs/superpowers/specs/2026-09-22-mapa-riesgos-en-cgrd-design.md.
 */
const REVALIDATE = "/prevencion/cgrd/mapa"

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): RiskLegalAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

/**
 * El error de dominio viaja con su mensaje: le dice a la persona qué hacer
 * (recargar, pedir otra firma, completar la evidencia). El resto pasa por
 * `unexpectedActionError`, que lo loguea y responde genérico para no filtrar
 * detalles de driver o SQL. Antes todo caía en el genérico.
 */
function fail(error: unknown): ActionState {
  if (error instanceof RiskLegalDomainError) return { ok: false, message: error.message }
  return unexpectedActionError(error, "prevencion/cgrd/mapa/actions")
}

async function run(access: RiskLegalAccess, operation: (access: RiskLegalAccess) => Promise<unknown>): Promise<ActionState> {
  try {
    await operation(access)
    revalidatePath(REVALIDATE)
    // El mapa alimenta el requisito Oro `risk_map` de la certificación CPHS, que
    // la cobertura del PDTP refleja.
    revalidatePath("/prevencion/pdtp/cobertura")
    return { ok: true }
  } catch (error) {
    if (error instanceof ZodError) return actionErrorResult(error, "Revisa los campos marcados.")
    return fail(error)
  }
}

export async function addRiskMapMarkerAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:risk:edit")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => addRiskMapMarker(input, access))
}

export async function removeRiskMapMarkerAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:risk:edit")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => removeRiskMapMarker(input, access))
}

export async function confirmRiskMapUpToDateAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:risk:edit")
  if (guard.error) return guard.error
  let missing = 0
  let total = 0
  const result = await run(accessFromSession(guard.session), async (access) => {
    const confirmed = await confirmRiskMapUpToDate(input, access)
    missing = confirmed.coverage.missing
    total = confirmed.coverage.total
  })
  if (!result.ok || missing === 0) return result
  return {
    ok: true,
    message: `Mapa fechado contra la MIPER vigente. Quedan ${missing} de ${total} riesgos Importantes e Intolerables sin ubicar en el plano. Ubica los que tienen un lugar físico; los de ruta o psicosociales siguen controlados en la MIPER.`,
  }
}
