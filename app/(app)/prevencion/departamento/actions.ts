"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { withKeptValues } from "@/lib/validation/action-values"
import type { ActionState } from "@/lib/validation/masters"
import {
  DEPARTMENT_MANAGE_PERMISSION,
  endExpert,
  registerExpert,
  savePreventionProfile,
  type DepartmentAccess,
} from "@/lib/services/prevention-department"

function text(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === "string" ? value.trim() : ""
}

function accessFrom(session: NonNullable<Awaited<ReturnType<typeof guardPermission>>["session"]>): DepartmentAccess {
  return { userId: session.user.id, userEmail: session.user.email ?? undefined, permissions: session.user.permissions }
}

function revalidate() {
  revalidatePath("/prevencion/departamento")
  revalidatePath("/prevencion/faenas")
  revalidatePath("/prevencion/faenas/[worksiteId]", "page")
}

const PROFILE_KEPT = ["adminOrganization", "additionalContributionRate", "legalRepresentativeName", "legalRepresentativeRut", "headcountDeclared", "preventionPhone"] as const
const EXPERT_KEPT = ["fullName", "rut", "seremiRegistration", "category", "weeklyHours", "contractKind", "validFrom"] as const

export async function savePreventionProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(DEPARTMENT_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }

  const headcountRaw = text(formData, "headcountDeclared")
  if (headcountRaw && !/^\d+$/.test(headcountRaw)) {
    return withKeptValues({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { headcountDeclared: ["La dotación debe ser un número entero."] } }, formData, PROFILE_KEPT)
  }
  try {
    await savePreventionProfile({
      adminOrganization: text(formData, "adminOrganization") || null,
      additionalContributionRate: text(formData, "additionalContributionRate"),
      legalRepresentativeName: text(formData, "legalRepresentativeName"),
      legalRepresentativeRut: text(formData, "legalRepresentativeRut"),
      headcountDeclared: headcountRaw ? Number(headcountRaw) : null,
      preventionPhone: text(formData, "preventionPhone"),
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: "Perfil preventivo guardado." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo guardar el perfil preventivo."), formData, PROFILE_KEPT)
  }
}

export async function registerExpertAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(DEPARTMENT_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }

  const hoursRaw = text(formData, "weeklyHours")
  try {
    await registerExpert({
      fullName: text(formData, "fullName"),
      rut: text(formData, "rut"),
      seremiRegistration: text(formData, "seremiRegistration"),
      seremiRegistrationPath: text(formData, "seremiRegistrationPath") || null,
      category: text(formData, "category"),
      weeklyHours: hoursRaw ? Number(hoursRaw) : null,
      contractKind: text(formData, "contractKind"),
      transitoryArt1: formData.get("transitoryArt1") === "on",
      validFrom: text(formData, "validFrom"),
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: "Experto registrado." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo registrar al experto."), formData, EXPERT_KEPT)
  }
}

export async function endExpertAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(DEPARTMENT_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await endExpert({
      expertId: text(formData, "expertId"),
      endedOn: text(formData, "endedOn"),
      reason: text(formData, "reason"),
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: "Designación terminada." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo terminar la designación."), formData, ["reason", "endedOn"])
  }
}
