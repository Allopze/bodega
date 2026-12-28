"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { guardPermission } from "@/lib/auth/can"
import type { HrActor } from "@/lib/hr/types"
import { transferErrorMessage } from "@/lib/integrations/talana/hr/hr-messages"
import {
  CHANGE_OUTCOMES, ISSUE_OUTCOMES, listTransferItems, loadTransferOverview, transferProgress,
} from "@/lib/integrations/talana/hr/hr-read"
import { receiptProgress } from "@/lib/integrations/talana/hr/hr-receipts"
import { acceptTransferBlock, bringAbsenceToChome, explainTransferItem, withdrawExplanation } from "@/lib/integrations/talana/hr/hr-review"
import {
  CONTACT_MODES, loadHrTransferSettings, saveHrTransferSettings, SENDING_MODES, TRANSFER_MODES, type HrTransferSettings,
} from "@/lib/integrations/talana/hr/hr-settings"
import { HR_TRANSFER_JOB, runHrTransfer, type HrTransferMode } from "@/lib/integrations/talana/hr/hr-transfer"
import { loadTalanaConfig } from "@/lib/integrations/talana/talana-settings"
import { logger } from "@/lib/logger"
import { buildXlsxBuffer } from "@/lib/reports/export-module/excel-builder"
import { startCronJobInBackground } from "@/lib/services/cron-lock"
import { HrError, loadHrActor } from "@/lib/services/hr/actor"
import { markOutboxHandled } from "@/lib/services/hr/talana-outbox"
import { openHrWorksite, returnHrWorksite } from "@/lib/services/hr/worksites"
import { pluralize, todayInChile } from "@/lib/utils"
import type { ActionState } from "@/lib/validation/masters"
import { TRANSFER_PATH } from "./labels"
import { reportNotes, transferReport } from "./report"

const GENERIC = "No se pudo completar la acción. Inténtalo de nuevo."

const settingsSchema = z.object({ mode: z.enum(TRANSFER_MODES), sending: z.enum(SENDING_MODES), contacts: z.enum(CONTACT_MODES) })

function failure(error: unknown): { ok: false; message: string } {
  if (error instanceof HrError) return { ok: false, message: error.message }
  // Sólo el nombre del error: el mensaje de la base trae los parámetros, y ahí va de quién es y de qué.
  logger.error("[rrhh/traslado]", error instanceof Error ? error.name : typeof error)
  return { ok: false, message: GENERIC }
}

/** Con el permiso, corre `work` a nombre de quien lo pide y vuelve a leer la página. */
async function manage(work: (actor: HrActor) => Promise<string | void>): Promise<ActionState> {
  const guard = await guardPermission("rrhh:transfer:manage")
  if (guard.error) return guard.error
  try {
    const message = await work(await loadHrActor(guard.session))
    revalidatePath(TRANSFER_PATH)
    return { ok: true, ...(message && { message }) }
  } catch (error) {
    return failure(error)
  }
}

/** Parte en segundo plano, con el mismo candado de la tarea de cada mañana: tarda minutos y la página muestra el avance. */
export async function startTransferAction(mode: HrTransferMode): Promise<ActionState> {
  return manage(async (actor) => {
    if (mode !== "simulate" && (await loadHrTransferSettings()).mode !== "apply") {
      throw new HrError("Para aplicar, primero elige «Aplicar» en «Configurar».", "conflict")
    }
    if (!(await loadTalanaConfig()).hasCredentials) throw new HrError(transferErrorMessage("TALANA_NOT_CONFIGURED"))
    const started = await startCronJobInBackground(HR_TRANSFER_JOB, () =>
      runHrTransfer({ trigger: "manual", mode: mode === "simulate" ? "simulate" : "apply", actorUserId: actor.userId }))
    if (started === "busy") throw new HrError("Ya hay un traslado en curso. Espera a que termine.", "conflict")
  })
}

export async function transferProgressAction(): Promise<{ ok: true; running: boolean; status: string | null } | { ok: false; message: string }> {
  const guard = await guardPermission("rrhh:transfer:manage")
  if (guard.error) return guard.error
  try {
    return { ok: true, ...await transferProgress(await loadHrActor(guard.session)) }
  } catch (error) {
    return failure(error)
  }
}

export async function saveTransferSettingsAction(settings: HrTransferSettings): Promise<ActionState> {
  return manage(async (actor) => {
    await saveHrTransferSettings(settingsSchema.parse(settings), { userId: actor.userId })
    return "Configuración guardada."
  })
}

export async function acceptBlockAction(runId: string): Promise<ActionState> {
  return manage(async (actor) => {
    await acceptTransferBlock(actor, runId)
    return "Aceptado. Ya puedes volver a intentarlo."
  })
}

export async function explainItemAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return manage(async (actor) => {
    await explainTransferItem(actor, { itemId: String(formData.get("itemId")), explanation: String(formData.get("explanation") ?? "") })
    return "Explicación guardada."
  })
}

export async function withdrawExplanationAction(itemId: string): Promise<ActionState> {
  return manage(async (actor) => {
    await withdrawExplanation(actor, itemId)
    return "Explicación quitada: vuelve a estar pendiente."
  })
}

export async function bringAbsenceAction(itemId: string): Promise<ActionState> {
  return manage(async (actor) => {
    await bringAbsenceToChome(actor, itemId)
    return "La ausencia quedó en Chome."
  })
}

export async function markOutboxHandledAction(outboxId: string): Promise<ActionState> {
  return manage(async (actor) => {
    await markOutboxHandled(actor, outboxId)
    return "Anotado. Se confirma solo cuando el traslado lo vea en Talana."
  })
}

export async function openWorksiteAction(worksiteId: string): Promise<ActionState> {
  return manage(async (actor) => {
    const { switched, waiting } = await openHrWorksite(actor, worksiteId)
    return `Faena abierta: ${switched} ${pluralize(switched, "persona pasó", "personas pasaron")} a Chome.`
      + (waiting > 0 ? ` ${waiting} ${pluralize(waiting, "sigue", "siguen")} en Talana hasta que se lea su saldo.` : "")
  })
}

export async function returnWorksiteAction(input: { worksiteId: string; reason: string }): Promise<ActionState> {
  return manage(async (actor) => {
    const { returned } = await returnHrWorksite(actor, input)
    return `Listo: ${returned} ${returned === 1 ? "persona vuelve" : "personas vuelven"} a registrar sus ausencias en Talana.`
  })
}

/** El último traslado que terminó, con nombre y RUT. */
export async function exportTransferAction() {
  const guard = await guardPermission("rrhh:transfer:manage")
  if (guard.error) return guard.error
  try {
    const actor = await loadHrActor(guard.session)
    const { completed } = await loadTransferOverview(actor)
    if (!completed) return { ok: false as const, message: "Todavía no hay un traslado que descargar." }
    const [issues, changes, receipts] = await Promise.all([
      listTransferItems(actor, completed.id, ISSUE_OUTCOMES), listTransferItems(actor, completed.id, CHANGE_OUTCOMES), receiptProgress(),
    ])
    const buffer = await buildXlsxBuffer(
      transferReport({ completed, issues, changes, unavailable: receipts.unavailable }), { session: guard.session, notes: reportNotes(completed) },
    )
    await recordAudit({
      userId: actor.userId, action: "export", entityType: "hr_transfer", entityId: completed.id,
      newState: { diferencias: issues.length, cambios: changes.length },
    })
    return {
      ok: true as const,
      data: { base64: Buffer.from(buffer).toString("base64"), filename: `traslado-rrhh_${todayInChile()}.xlsx` },
    }
  } catch (error) {
    return failure(error)
  }
}
