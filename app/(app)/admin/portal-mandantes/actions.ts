"use server"

import { revalidatePath } from "next/cache"
import { safeActionMessage } from "@/lib/action-error"
import { guardPermission } from "@/lib/auth/can"
import { ClientPortalError, mandantesActor } from "@/lib/services/client-portal/actor"
import { savePortalBlocks } from "@/lib/services/client-portal/settings"
import type { ActionState } from "@/lib/validation/masters"

export async function savePortalBlocksAction(input: { clientId: string; blocks: string[] }): Promise<ActionState> {
  const { session, error } = await guardPermission("mandantes:configure", "/mandantes")
  if (error) return error
  try {
    const { clientName, blocks } = await savePortalBlocks(mandantesActor(session), input)
    for (const path of ["/admin/portal-mandantes", "/mandantes", "/portal"]) revalidatePath(path, "layout")
    return { ok: true, message: blocks.length > 0 ? `${clientName} ya ve lo que elegiste` : `${clientName} ya no ve nada en su portal` }
  } catch (cause) {
    return { ok: false, message: cause instanceof ClientPortalError ? cause.message : safeActionMessage(cause, "No se pudo guardar") }
  }
}
