"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import { PROGRAM_DIFFUSION_MEDIA } from "@/lib/prevention/pdtp/program-diffusion"
import {
  recordPdtpProgramAcknowledgment,
  recordPdtpProgramDiffusion,
  recordPdtpProgramRemission,
} from "@/lib/services/pdtp/program-acknowledgments"
import type { ActionState } from "@/lib/validation/prevention"

const programIdSchema = z.string().trim().min(1).max(200)

/**
 * Toma de conocimiento: la dispara la propia página del programa al montarse
 * (no un render del servidor, que también correría en un prefetch sin que
 * nadie haya visto nada). No revalida: la constancia no cambia lo que ve quien
 * abrió la página, y la jefatura la verá en su próxima carga.
 */
export async function acknowledgePdtpProgramAction(programId: string): Promise<{ ok: boolean }> {
  const { session, error } = await guardPermission("prevention:pdtp:view")
  if (error) return { ok: false }
  const parsed = programIdSchema.safeParse(programId)
  if (!parsed.success) return { ok: false }
  try {
    const result = await recordPdtpProgramAcknowledgment(parsed.data, session.user.id)
    return { ok: result.recorded }
  } catch (err) {
    // Es un registro de fondo: un fallo no puede interrumpir a quien está
    // leyendo el programa, pero tiene que quedar a la vista en los logs.
    logger.error("[acknowledgePdtpProgramAction]", err)
    return { ok: false }
  }
}

/* ── Difusión previa y remisión al CPHS (PRG-04) ──────────────────────────────
 * Las registra quien ve la tarjeta de difusión: la jefatura que aprueba el
 * programa (`prevention:pdtp:approve`). Ninguna bloquea la activación. */

const REVALIDATE = "/prevencion/pdtp"

const diffusionSchema = z.object({
  programId: z.string().trim().min(1).max(200),
  diffusedOn: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Indica la fecha en que se difundió el programa."),
  medium: z.enum(PROGRAM_DIFFUSION_MEDIA, { message: "Indica el medio con que se difundió el programa." }),
  note: z.string().trim().max(500).optional(),
})

const remissionSchema = z.object({
  programId: z.string().trim().min(1).max(200),
  deliveredOn: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Indica la fecha de remisión."),
  receivedByName: z.string().trim().max(120).optional(),
})

function failure(error: unknown): ActionState {
  // Las reglas de estas funciones se lanzan como `new Error("texto para la persona")`.
  return actionErrorResult(error, "No se pudo registrar. Intenta nuevamente.")
}

export async function recordProgramDiffusionAction(input: z.input<typeof diffusionSchema>): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:approve")
  if (guard.error) return guard.error
  const parsed = diffusionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa los datos." }
  try {
    await recordPdtpProgramDiffusion({ ...parsed.data, userId: guard.session.user.id })
    revalidatePath(`${REVALIDATE}/${parsed.data.programId}`)
    return { ok: true, message: "Difusión a la dotación registrada." }
  } catch (error) {
    return failure(error)
  }
}

export async function recordProgramRemissionAction(input: z.input<typeof remissionSchema>): Promise<ActionState> {
  const guard = await guardPermission("prevention:pdtp:approve")
  if (guard.error) return guard.error
  const parsed = remissionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa los datos." }
  try {
    const result = await recordPdtpProgramRemission({ ...parsed.data, userId: guard.session.user.id })
    revalidatePath(`${REVALIDATE}/${parsed.data.programId}`)
    return {
      ok: true,
      message: result.inserted === 0
        ? "Este programa ya estaba registrado como remitido al comité."
        : result.committees === 1 ? "Remisión al comité registrada." : `Remisión registrada en ${result.committees} comités.`,
    }
  } catch (error) {
    return failure(error)
  }
}
