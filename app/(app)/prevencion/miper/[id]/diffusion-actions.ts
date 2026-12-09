"use server"

import {
  getMiperDiffusion,
  linkDiffusionDocumentToMiperVersion,
  recordMiperCommitteeDelivery,
} from "@/lib/services/miper/diffusion"
import { RiskLegalDomainError } from "@/lib/services/prevention-risk-legal-errors"
import type { ActionState } from "@/lib/validation/prevention"
import { guarded, matrixIdOf, stringFieldOf } from "../action-guard"

/** La tarjeta «Difusión de esta versión» pide sus datos al montarse. Es lectura: no revalida. */
export async function loadMiperDiffusionAction(input: { matrixId: string }): Promise<ActionState> {
  return guarded("prevention:risk:view", input, async (access) => {
    const matrixId = matrixIdOf(input)
    if (!matrixId) throw new RiskLegalDomainError("MIPER requerida.")
    const view = await getMiperDiffusion(matrixId, access)
    return { view, canRegister: access.permissions.includes("prevention:risk:edit") }
  }, { revalidate: false, data: (result) => ({ ...result }) })
}

/** «Registrar entrega al CPHS» de la versión sellada vigente. */
export async function recordMiperDeliveryAction(input: { matrixId: string; deliveredOn: string; receivedByName?: string }): Promise<ActionState> {
  return guarded("prevention:risk:edit", input, async (access) => {
    const matrixId = matrixIdOf(input)
    const deliveredOn = stringFieldOf(input, "deliveredOn")
    if (!matrixId || !deliveredOn) throw new RiskLegalDomainError("Indica la fecha de entrega.")
    return recordMiperCommitteeDelivery({ matrixId, deliveredOn, receivedByName: input.receivedByName?.trim() || null }, access)
  }, {
    success: (result) => result.inserted > 0 ? "Entrega al comité registrada." : "Esta versión ya estaba registrada como entregada al comité.",
  })
}

/** Ata un documento de difusión de la faena a la versión sellada vigente. */
export async function linkMiperDiffusionDocumentAction(input: { matrixId: string; documentId: string }): Promise<ActionState> {
  return guarded("prevention:risk:edit", input, async (access) => {
    const matrixId = matrixIdOf(input)
    const documentId = stringFieldOf(input, "documentId")
    if (!matrixId || !documentId) throw new RiskLegalDomainError("Documento requerido.")
    await linkDiffusionDocumentToMiperVersion({ matrixId, documentId }, access)
  }, { success: "Documento atado a esta versión." })
}
