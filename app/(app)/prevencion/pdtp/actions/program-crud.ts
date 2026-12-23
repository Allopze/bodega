"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { redirect } from "next/navigation"
import { ZodError } from "zod"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { readNewProgramWorksiteIds } from "../nuevo/new-program-worksites"
import {
  createAnnualPdtpProgram,
  createPdtpRevision,
  decidePdtpRevisionDiff,
  updatePdtpProgram,
  deletePdtpProgram as deletePdtpProgramService,
  createPdtpSheet,
  deletePdtpSheet as deletePdtpSheetService,
} from "@/lib/services/prevention-pdtp"
import type { ActionState } from "@/lib/validation/prevention"
import {
  pdtpProgramCreateSchema,
  pdtpProgramUpdateSchema,
  pdtpProgramDeleteSchema,
  pdtpSheetCreateSchema,
  pdtpSheetDeleteSchema,
} from "@/lib/validation/prevention"

const REVALIDATE = "/prevencion/pdtp"

function fail(error: unknown): ActionState {
  if (error instanceof ZodError) {
    return {
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: error.flatten().fieldErrors as Record<string, string[]>,
    }
  }
  // Los servicios PDTP lanzan sus reglas de negocio como `new Error("texto
  // para el operador")` y son la única pista de por qué la operación no
  // avanza. `safeActionMessage` las deja pasar y sigue ocultando los errores
  // de driver y de esquema.
  return actionErrorResult(error, "No se pudo completar la acción. Intenta nuevamente.")
}

// ── Program CRUD ─────────────────────────────────────────────────────────────

export async function createPdtpProgramAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState & { programId?: string }> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error
  const session = guard.session

  let programId: string
  try {
    const parsed = pdtpProgramCreateSchema.parse({
      year: formData.get("year"),
      origin: formData.get("origin") || undefined,
      sourceProgramId: formData.get("sourceProgramId") || undefined,
    })
    // PRG-16: las faenas elegidas viajan al servicio y se aplican en la misma transacción
    // que crea el programa; si no se pueden aplicar, el programa tampoco se crea.
    const worksiteScope = resolveWorksiteScope(session)
    const worksiteIds = readNewProgramWorksiteIds(formData)
    const result = await createAnnualPdtpProgram({
      year: parsed.year,
      userId: session.user.id,
      source: parsed.origin === "previous_program" && parsed.sourceProgramId
        ? { kind: "previous_program", programId: parsed.sourceProgramId }
        : parsed.origin === "base" ? { kind: "base" } : undefined,
      ...(worksiteIds.length > 0 ? { worksiteIds, worksiteScope: worksiteScope.mode === "all" ? "all" as const : worksiteScope.ids } : {}),
    })
    // PREV-C03.1: si el año ya existía no se crea otro ni se reemplaza; se
    // avisa en vez de redirigir en silencio a un programa que quizá se creó
    // con otro origen.
    if (!result.created) {
      return {
        ok: false,
        message: `El programa ${parsed.year} ya existe (v${result.program.version}); no se creó otro.`,
        programId: result.programId,
      }
    }
    programId = result.programId
  } catch (e) {
    return fail(e)
  }
  revalidatePath(REVALIDATE)
  redirect(`${REVALIDATE}/${programId}/editar`)
}

export async function createPdtpRevisionAction(sourceProgramId: string): Promise<ActionState & { programId?: string; programStatus?: string }> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error
  if (typeof sourceProgramId !== "string" || sourceProgramId.trim().length === 0) {
    return { ok: false, message: "Programa de origen no válido." }
  }
  const sourceId = sourceProgramId.trim()
  try {
    const result = await createPdtpRevision({ sourceProgramId: sourceId, userId: guard.session.user.id })
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${sourceId}`)
    revalidatePath(`${REVALIDATE}/${result.programId}`)
    return { ok: true, programId: result.programId, programStatus: result.program.status }
  } catch (error) {
    return fail(error)
  }
}

export async function decidePdtpRevisionDiffAction(input: {
  programId: string
  activityIdentity: string
  decision: "applied" | "kept"
}): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error
  if (!input || typeof input !== "object"
    || typeof input.programId !== "string" || input.programId.trim().length === 0
    || typeof input.activityIdentity !== "string" || input.activityIdentity.trim().length === 0
    || (input.decision !== "applied" && input.decision !== "kept")) {
    return { ok: false, message: "La diferencia seleccionada no es válida." }
  }
  const programId = input.programId.trim()
  const activityIdentity = input.activityIdentity.trim()
  try {
    await decidePdtpRevisionDiff({ programId, activityIdentity, decision: input.decision, userId: guard.session.user.id })
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${programId}`)
    revalidatePath(`${REVALIDATE}/${programId}/editar`)
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

export async function updatePdtpProgramAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error
  const session = guard.session

  try {
    // La UI envía la meta en porcentaje entero (90) porque es como el usuario
    // la expresa; el modelo la guarda como fracción 0-1 (0.90), que es lo que
    // valida el CHECK de la tabla y compara `compliance.ts`. `Math.round`
    // evita que un 90.5 termine redondeado en silencio por numeric(5,2).
    const percent = formData.get("complianceTargetPercent")
    // Un campo enviado vacío no es «no lo cambies»: se rechaza, o la pantalla diría «Guardado».
    const title = formData.get("title")
    const blank: Record<string, string[]> = {}
    if (title !== null && !String(title).trim()) blank.title = ["Escribe el título del programa."]
    if (percent !== null && !String(percent).trim()) blank.complianceTargetPercent = ["Escribe la meta de cumplimiento."]
    if (Object.keys(blank).length > 0) return { ok: false, fieldErrors: blank }
    const parsed = pdtpProgramUpdateSchema.parse({
      programId: formData.get("programId"),
      title: title ?? undefined,
      complianceTarget: percent
        ? Math.round(Number(percent)) / 100
        : formData.get("complianceTarget") || undefined,
    })
    await updatePdtpProgram(parsed.programId!, parsed, session.user.id)
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${parsed.programId}`)
    revalidatePath(`${REVALIDATE}/${parsed.programId}/editar`)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function deletePdtpProgramAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error

  try {
    const parsed = pdtpProgramDeleteSchema.parse({ programId: formData.get("programId") })
    await deletePdtpProgramService(parsed.programId, guard.session.user.id)
    revalidatePath(REVALIDATE)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

// ── Sheet management ─────────────────────────────────────────────────────────

export async function createPdtpSheetAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error

  try {
    const parsed = pdtpSheetCreateSchema.parse({
      programId: formData.get("programId"),
      code: formData.get("code"),
      label: formData.get("label"),
      area: formData.get("area"),
    })
    await createPdtpSheet(parsed, guard.session.user.id)
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${parsed.programId}/editar`)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}

export async function deletePdtpSheetAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:program:manage")
  if (guard.error) return guard.error

  try {
    const parsed = pdtpSheetDeleteSchema.parse({
      sheetId: formData.get("sheetId"),
      programId: formData.get("programId"),
    })
    await deletePdtpSheetService(parsed.sheetId, parsed.programId, guard.session.user.id)
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${parsed.programId}/editar`)
    return { ok: true }
  } catch (e) {
    return fail(e)
  }
}
