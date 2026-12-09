"use server"

import { headers } from "next/headers"
import { ZodError } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { alcotestControlExtraSchema } from "@/lib/prevention/alcotest-control"
import { trustedAuditIp } from "@/lib/security/login-rate-limit-ip"
import {
  openAlcoholInvestigation,
  recordAlcoholTest,
  recordAlcoholTestDispatch,
} from "@/lib/services/prevention-alcotest"
import { recordAlcotestSlotStatus } from "@/lib/services/prevention-alcotest-slots"
import type { WorksiteScope } from "@/lib/services/pdtp/helpers"
import {
  alcoholTestDispatchSchema,
  alcoholTestRegisterSchema,
  type ActionState,
} from "@/lib/validation/prevention"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"

function scopeFromSession(session: NonNullable<Awaited<ReturnType<typeof guardPermission>>["session"]>): WorksiteScope {
  const scope = resolveWorksiteScope(session)
  return scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []
}

async function run(
  permission: "prevention:alcotest:register" | "prevention:alcotest:dispatch",
  operation: (context: { userId: string; roles: string[]; scope: WorksiteScope }) => Promise<unknown>,
): Promise<ActionState> {
  const guard = await guardPermission(permission)
  if (guard.error) return guard.error
  try {
    await operation({
      userId: guard.session!.user.id,
      roles: guard.session!.user.roles,
      scope: scopeFromSession(guard.session!),
    })
    revalidateOperationalViews(["/prevencion/alcotest"])
    return { ok: true }
  } catch (error) {
    if (error instanceof ZodError) {
      return { ok: false, message: "Revisa los campos marcados.", fieldErrors: error.flatten().fieldErrors as Record<string, string[]> }
    }
    return actionErrorResult(error, "No se pudo completar la acción. Intenta nuevamente.")
  }
}

export async function recordAlcoholTestAction(input: unknown): Promise<ActionState> {
  return run("prevention:alcotest:register", ({ userId, roles, scope }) => {
    const parsed = alcoholTestRegisterSchema.parse(input)
    // PRG-09: selección, consentimiento (con firma), valor medido; el RIOHS vigente lo resuelve el servicio.
    const control = alcotestControlExtraSchema.parse(input)
    return recordAlcoholTest({ ...parsed, ...control }, userId, roles, scope)
  })
}

/**
 * «Abrir investigación reservada» desde un control positivo. Sólo con
 * `prevention:reserved_case:investigate`: el resultado no se comparte con nadie
 * más. Devuelve el N° y el id del caso para ir a él.
 */
export async function openAlcoholInvestigationAction(testId: string): Promise<ActionState> {
  const guard = await guardPermission("prevention:reserved_case:investigate")
  if (guard.error) return guard.error
  try {
    const requestHeaders = await headers()
    const created = await openAlcoholInvestigation({
      testId,
      ctx: {
        userId: guard.session.user.id,
        userEmail: guard.session.user.email ?? undefined,
        ip: trustedAuditIp(requestHeaders),
        userAgent: requestHeaders.get("user-agent") ?? undefined,
      },
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    return { ok: true, message: `Investigación reservada abierta con el N° ${created.code}.`, data: { caseId: created.id, code: created.code } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo abrir la investigación. Inténtalo de nuevo.")
  }
}

export async function recordAlcoholTestDispatchAction(input: unknown): Promise<ActionState> {
  return run("prevention:alcotest:dispatch", ({ userId, scope }) => {
    const parsed = alcoholTestDispatchSchema.parse(input)
    return recordAlcoholTestDispatch(parsed, userId, scope)
  })
}

/**
 * Declara una casilla del programa como no hecha o no aplicable.
 *
 * Mismo permiso que registrar el control, que es la decisión ya tomada para los
 * otros módulos: quien puede declarar que algo se hizo puede declarar que no, y
 * partir el permiso convertiría "no aplica" en un trámite que nadie hace.
 */
export async function recordAlcotestSlotStatusAction(input: unknown): Promise<ActionState> {
  return run("prevention:alcotest:register", ({ userId, roles, scope }) =>
    recordAlcotestSlotStatus(input, { userId, roles, scope }))
}
