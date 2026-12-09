"use server"

import { actionErrorResult } from "@/lib/actions/action-error-result"

import { revalidatePath } from "next/cache"
import { guardAnyPermission, guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  addExposureGroupMember,
  createExposureAgent,
  createExposureGroup,
  createSurveillanceProgram,
  enrollGroupInSurveillance,
  recordExposureMeasurement,
  recordHygieneMeasurementSlotStatus,
  recordSurveillanceOutcome,
  setExposureAgentActionLevel,
  setProtocolApplicability,
  type HygieneAccess,
} from "@/lib/services/prevention-hygiene"
import { OCCUPATIONAL_HEALTH_PERMISSIONS } from "@/lib/prevention/occupational-health"
import type { Permission } from "@/modules/permissions"
import {
  createAdminOrgRequest,
  recordPositionTransfer,
  respondAdminOrgRequest,
  saveIncidentDiep,
  type OccupationalHealthAccess,
} from "@/lib/services/prevention-occupational-health"
import type { ActionState } from "@/lib/validation/prevention"

const BASE = "/prevencion/higiene"

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): HygieneAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

// La autorización se resuelve en cada acción, no dentro de este helper.
async function run(access: HygieneAccess, operation: (access: HygieneAccess) => Promise<unknown>): Promise<ActionState> {
  try {
    await operation(access)
    revalidatePath(BASE)
    // Sin esto un integrante, una medición o una matrícula recién guardada
    // sigue mostrando el valor anterior al volver al detalle, porque las
    // rutas dinámicas no las cubre `BASE`.
    revalidatePath(`${BASE}/grupos/[groupId]`, "page")
    revalidatePath(`${BASE}/programas/[programId]`, "page")
    return { ok: true }
  } catch (error) {
    return actionErrorResult(error, "No se pudo completar la operación.")
  }
}

export async function createExposureAgentAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createExposureAgent(input, access))
}

/** RIE-18: fija el nivel de acción de un agente en su unidad. */
export async function setExposureAgentActionLevelAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => setExposureAgentActionLevel(input, access))
}

export async function createExposureGroupAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:assess")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createExposureGroup(input, access))
}

export async function addExposureGroupMemberAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:assess")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => addExposureGroupMember(input, access))
}

export async function recordExposureMeasurementAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:measure")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordExposureMeasurement(input, access))
}

export async function createSurveillanceProgramAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:assess")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createSurveillanceProgram(input, access))
}

export async function enrollGroupInSurveillanceAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:assess")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => enrollGroupInSurveillance(input, access))
}

export async function recordSurveillanceOutcomeAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:assess")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordSurveillanceOutcome(input, access))
}

/**
 * Declara la casilla N°45 de una faena como no hecha o no aplicable. El permiso
 * es el del hecho —el mismo que registra la medición—, como en las demás
 * familias de casillas del programa.
 */
export async function recordHygieneMeasurementSlotStatusAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:measure")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => recordHygieneMeasurementSlotStatus(input, access))
}

/** Declara si un protocolo MINSAL aplica a una faena (DS 44 título V). */
export async function setProtocolApplicabilityAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:hygiene:assess")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => setProtocolApplicability(input, access))
}

/* ── Salud ocupacional (RIE-19, INC-07) ───────────────────────────────────── */

async function runOccupational(
  permissions: Permission[],
  operation: (access: OccupationalHealthAccess) => Promise<unknown>,
): Promise<ActionState> {
  const guard = await guardAnyPermission(permissions)
  if (guard.error) return guard.error
  const access = accessFromSession(guard.session)
  try {
    await operation(access)
    revalidatePath(BASE)
    revalidatePath(`${BASE}/programas/[programId]`, "page")
    // La sección DIEP vive en el detalle del incidente.
    revalidatePath("/prevencion/incidentes/[id]", "page")
    return { ok: true }
  } catch (error) {
    return actionErrorResult(error, "No se pudo completar la operación.")
  }
}

/** Solicitud al organismo administrador (evaluación, calificación o ingreso a vigilancia). */
export async function createAdminOrgRequestAction(input: unknown): Promise<ActionState> {
  return runOccupational(OCCUPATIONAL_HEALTH_PERMISSIONS.request, (access) => createAdminOrgRequest(input, access))
}

/** Respuesta del organismo administrador a una solicitud (sus prescripciones obligan: art. 70 DS 44). */
export async function respondAdminOrgRequestAction(input: unknown): Promise<ActionState> {
  return runOccupational(OCCUPATIONAL_HEALTH_PERMISSIONS.request, (access) => respondAdminOrgRequest(input, access))
}

/** Traslado de puesto por enfermedad profesional (art. 69 DS 44). */
export async function recordPositionTransferAction(input: unknown): Promise<ActionState> {
  return runOccupational(OCCUPATIONAL_HEALTH_PERMISSIONS.transfer, (access) => recordPositionTransfer(input, access))
}

/** Datos de la DIEP de un incidente de presunta enfermedad profesional. */
export async function saveIncidentDiepAction(input: unknown): Promise<ActionState> {
  return runOccupational(OCCUPATIONAL_HEALTH_PERMISSIONS.diep, (access) => saveIncidentDiep(input, access))
}
