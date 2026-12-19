"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { parseDecimal } from "@/lib/prevention/lifting"
import {
  LIFTING_MANAGE_PERMISSION,
  createLiftingAccessory,
  recordLiftingInspection,
  renewLiftingCertificate,
  retireLiftingAccessory,
  saveLiftingPlan,
  type LiftingAccess,
} from "@/lib/services/prevention-lifting"
import type { LiftingAccessoryInput, LiftingAccessoryInspectionInput } from "@/lib/validation/prevention-lifting"
import { withKeptValues } from "@/lib/validation/action-values"
import type { ActionState } from "@/lib/validation/masters"

function text(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === "string" ? value.trim() : ""
}

/** Número del formulario: vacío o ilegible llega como `undefined` y el esquema dice qué falta. */
function num(formData: FormData, name: string): number | undefined {
  return parseDecimal(text(formData, name)) ?? undefined
}

function accessFrom(session: NonNullable<Awaited<ReturnType<typeof guardPermission>>["session"]>): LiftingAccess {
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

function revalidate() {
  revalidatePath("/prevencion/permisos/izaje")
  revalidatePath("/prevencion/permisos/[permitId]", "page")
  revalidatePath("/prevencion/permisos")
}

const PLAN_UNIQUE = { unique: { "*": "Este permiso ya tiene un plan de izaje: recarga la página." } }
const UNIQUE = { unique: { "*": "Ya hay un accesorio con esa identificación." } }

const PLAN_KEPT = ["craneDescription", "craneIdentifier", "loadWeightKg", "riggingWeightKg", "radiusM", "configuration", "chartCapacityKg", "maxWindKmh", "powerLineClearanceM", "notes"] as const
const ACCESSORY_KEPT = ["identifier", "description", "workingLoadLimitKg", "certificateExpiresOn"] as const

export async function saveLiftingPlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(LIFTING_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    const result = await saveLiftingPlan({
      permitId: text(formData, "permitId"),
      craneDescription: text(formData, "craneDescription"),
      craneIdentifier: text(formData, "craneIdentifier") || null,
      loadWeightKg: num(formData, "loadWeightKg") as number,
      riggingWeightKg: (num(formData, "riggingWeightKg") ?? 0),
      radiusM: num(formData, "radiusM") as number,
      configuration: text(formData, "configuration"),
      chartCapacityKg: num(formData, "chartCapacityKg") as number,
      maxWindKmh: num(formData, "maxWindKmh") ?? null,
      hasAnemometer: formData.get("hasAnemometer") === "on",
      powerLinesNearby: formData.get("powerLinesNearby") === "on",
      powerLineClearanceM: num(formData, "powerLineClearanceM") ?? null,
      operatorWorkerId: text(formData, "operatorWorkerId") || null,
      riggerWorkerId: text(formData, "riggerWorkerId") || null,
      signalerWorkerId: text(formData, "signalerWorkerId") || null,
      accessoryIds: formData.getAll("accessoryId").filter((value): value is string => typeof value === "string" && value.length > 0),
      notes: text(formData, "notes") || null,
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: result.created ? "Plan de izaje guardado." : result.revertedToPending ? "Plan de izaje actualizado. El permiso vuelve a pendiente de aprobación: hay que aprobarlo de nuevo." : "Plan de izaje actualizado." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo guardar el plan de izaje.", PLAN_UNIQUE), formData, PLAN_KEPT)
  }
}

export async function createLiftingAccessoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(LIFTING_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    const { id } = await createLiftingAccessory({
      worksiteId: text(formData, "worksiteId"),
      kind: text(formData, "kind") as LiftingAccessoryInput["kind"],
      identifier: text(formData, "identifier"),
      description: text(formData, "description") || null,
      workingLoadLimitKg: num(formData, "workingLoadLimitKg") as number,
      certificatePath: text(formData, "certificatePath"),
      certificateExpiresOn: text(formData, "certificateExpiresOn"),
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: "Accesorio registrado.", data: { id } }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo registrar el accesorio.", UNIQUE), formData, ACCESSORY_KEPT)
  }
}

export async function renewLiftingCertificateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(LIFTING_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await renewLiftingCertificate({
      accessoryId: text(formData, "accessoryId"),
      certificatePath: text(formData, "certificatePath"),
      certificateExpiresOn: text(formData, "certificateExpiresOn"),
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: "Certificado renovado." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo renovar el certificado."), formData, ["certificateExpiresOn"])
  }
}

export async function inspectLiftingAccessoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(LIFTING_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    const { status } = await recordLiftingInspection({
      accessoryId: text(formData, "accessoryId"),
      inspectedOn: text(formData, "inspectedOn"),
      result: text(formData, "result") as LiftingAccessoryInspectionInput["result"],
      notes: text(formData, "notes") || null,
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: status === "fuera_de_servicio" ? "Inspección registrada: el accesorio queda fuera de servicio." : "Inspección registrada." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo registrar la inspección."), formData, ["notes", "inspectedOn"])
  }
}

export async function retireLiftingAccessoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(LIFTING_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await retireLiftingAccessory({ accessoryId: text(formData, "accessoryId"), reason: text(formData, "reason") }, accessFrom(session))
    revalidate()
    return { ok: true, message: "Accesorio dado de baja." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo dar de baja el accesorio."), formData, ["reason"])
  }
}
