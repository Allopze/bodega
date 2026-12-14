"use server"

import { actionErrorResult } from "@/lib/actions/action-error-result"

import { revalidatePath } from "next/cache"
import { guardPermission } from "@/lib/auth/can"
import type { Permission } from "@/modules/permissions"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  acknowledgePermitCrew,
  addPermitIsolation,
  addPermitMeasurement,
  applyPermitIsolation,
  createPermitType,
  createWorkPermit,
  extendWorkPermit,
  listPermitRiskOptions,
  removePermitIsolation,
  saveJsaSteps,
  seedChomePermitTypes,
  transitionWorkPermit,
  updatePermitTypeCategory,
  verifyPermitControl,
  verifyPermitControlsBatch,
  type PermitAccess,
} from "@/lib/services/prevention-permits"
import type { ActionState } from "@/lib/validation/prevention"

const BASE = "/prevencion/permisos"

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): PermitAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

// La autorización se resuelve en cada acción, no dentro de este helper.
async function run(access: PermitAccess, operation: (access: PermitAccess) => Promise<unknown>): Promise<ActionState> {
  try {
    await operation(access)
    revalidatePath(BASE)
    // Sin esto una verificación, aislamiento o medición recién guardada sigue
    // mostrando el valor anterior al volver al detalle, porque la ruta
    // dinámica no la cubre `BASE`.
    revalidatePath(`${BASE}/[permitId]`, "page")
    return { ok: true }
  } catch (error) {
    return actionErrorResult(error, "No se pudo completar la operación.")
  }
}

const TRANSITION_PERMISSION: Record<string, Permission> = {
  pending_approval: "prevention:permits:request",
  approved: "prevention:permits:approve",
  rejected: "prevention:permits:approve",
  active: "prevention:permits:activate",
  suspended: "prevention:permits:suspend",
  closed: "prevention:permits:close",
  cancelled: "prevention:permits:request",
}

export async function createPermitTypeAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createPermitType(input, access))
}

/** Corrige la categoría y los controles mínimos de un tipo ya existente (quedó en «Otro»). */
export async function updatePermitTypeCategoryAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => updatePermitTypeCategory(input, access))
}

/** CTL-15: «Cargar tipos de Chome». Idempotente por código: no pisa lo que ya existe. */
export async function seedChomePermitTypesAction(): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:manage")
  if (guard.error) return guard.error
  try {
    const result = await seedChomePermitTypes(accessFromSession(guard.session))
    revalidatePath(BASE)
    const names = result.created.join(", ")
    return {
      ok: true,
      message: result.created.length === 0
        ? "Los tipos de Chome ya estaban cargados."
        : `Se cargaron ${result.created.length} tipo(s) de permiso: ${names}.${result.existing.length > 0 ? ` ${result.existing.length} ya existían y no se tocaron.` : ""}`,
    }
  } catch (error) {
    return actionErrorResult(error, "No se pudieron cargar los tipos de Chome.")
  }
}

/** CTL-14: peligros de la MIPER vigente de la faena (con sus controles) para vincularlos al permiso. */
export async function listPermitRiskOptionsAction(worksiteId: string) {
  const guard = await guardPermission("prevention:permits:request")
  if (guard.error) return { ok: false as const, message: guard.error.message, options: [] }
  try {
    const options = await listPermitRiskOptions(String(worksiteId ?? ""), accessFromSession(guard.session))
    return { ok: true as const, options }
  } catch (error) {
    const failure = actionErrorResult(error, "No se pudieron cargar los peligros de la MIPER.")
    return { ok: false as const, message: failure.message, options: [] }
  }
}

export async function createWorkPermitAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:request")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createWorkPermit(input, access))
}

export async function saveJsaStepsAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:request")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => saveJsaSteps(input, access))
}

export async function verifyPermitControlAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:verify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => verifyPermitControl(input, access))
}

/** PT-6 (D23): verificar en lote los controles pendientes, con declaración y excepciones una por una. */
export async function verifyPermitControlsBatchAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:verify")
  if (guard.error) return guard.error
  const access = accessFromSession(guard.session)
  try {
    const result = await verifyPermitControlsBatch(input, access)
    revalidatePath(BASE)
    revalidatePath(`${BASE}/[permitId]`, "page")
    const verified = `${result.verified} ${result.verified === 1 ? "control verificado" : "controles verificados"}`
    const exceptions = result.exceptions > 0 ? ` y ${result.exceptions} ${result.exceptions === 1 ? "marcado" : "marcados"} como no aplica` : ""
    return { ok: true, message: `${verified}${exceptions}.` }
  } catch (error) {
    return actionErrorResult(error, "No se pudieron verificar los controles.")
  }
}

export async function addPermitIsolationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:verify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => addPermitIsolation(input, access))
}

export async function applyPermitIsolationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:verify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => applyPermitIsolation(input, access))
}

export async function removePermitIsolationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:verify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => removePermitIsolation(input, access))
}

export async function addPermitMeasurementAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:verify")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => addPermitMeasurement(input, access))
}

export async function transitionWorkPermitAction(input: unknown): Promise<ActionState> {
  const toStatus = typeof input === "object" && input && "toStatus" in input ? String(input.toStatus) : ""
  const permission = TRANSITION_PERMISSION[toStatus]
  if (!permission) return { ok: false, message: "Transición de permiso no soportada." }
  const guard = await guardPermission(permission)
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => transitionWorkPermit(input, access))
}

export async function extendWorkPermitAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:approve")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => extendWorkPermit(input, access))
}

export async function acknowledgePermitCrewAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:permits:view")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => acknowledgePermitCrew(input, access))
}
