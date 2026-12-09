"use server"

import { revalidatePath } from "next/cache"
import type { Session } from "next-auth"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { preventionRiskMatrices } from "@/db/schema"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { withKeptValues } from "@/lib/validation/action-values"
import type { ActionState } from "@/lib/validation/masters"
import { RISK_INFO_MEDIUMS, RISK_INFO_REASONS, type RiskInfoMedium, type RiskInfoReason } from "@/lib/prevention/risk-information"
import { readSignatureFromForm, type SignatureCaptureInput } from "@/lib/prevention/signatures"
import {
  RISK_INFO_RECORD_PERMISSION,
  completeRiskInformationSignatures,
  recordRiskInformation,
  type PdtpAccreditationStatus,
  voidRiskInformation,
  type RiskInformationAccess,
} from "@/lib/services/prevention-risk-information"
import { informAffectedPositions, type InformAffectedResult } from "@/lib/services/prevention-risk-information-triggers"
import { completeEvaluationWorkerSignature } from "@/lib/services/sst-module/evaluations"
import { scopeToIds } from "../actions/helpers"

const REVALIDATE = ["/prevencion", "/prevencion/informacion-riesgos"] as const

function accessFrom(session: Session): RiskInformationAccess {
  return {
    userId: session.user.id,
    userEmail: session.user.email ?? undefined,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions ?? [],
  }
}

function text(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === "string" ? value : ""
}

/** Lee una firma del formulario: `null` si no vino, error legible si vino mal formada. */
function signatureFrom(formData: FormData, prefix: string, label: string): { value: SignatureCaptureInput | null; error?: string } {
  const parsed = readSignatureFromForm(formData, prefix)
  if (!parsed) return { value: null }
  if (!parsed.success) return { value: null, error: `${label}: ${parsed.error.issues[0]?.message ?? "la firma no es válida."}` }
  return { value: parsed.data }
}

const KEPT = ["informerName", "informerRole", "substancesNotes", "reason", "medium", "manualWorkStartedOn"] as const

/** Registra la información de riesgos de una persona con sus dos firmas. */
export async function recordRiskInformationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(RISK_INFO_RECORD_PERMISSION)
  if (error) return error

  const reason = text(formData, "reason") as RiskInfoReason
  const medium = text(formData, "medium") as RiskInfoMedium
  if (!RISK_INFO_REASONS.includes(reason)) return withKeptValues({ ok: false, message: "Elige el motivo de la información." }, formData, KEPT)
  if (!RISK_INFO_MEDIUMS.includes(medium)) return withKeptValues({ ok: false, message: "Elige el medio por el que se informó." }, formData, KEPT)

  const trabajador = signatureFrom(formData, "firmaTrabajador", "Firma de la persona trabajadora")
  const informante = signatureFrom(formData, "firmaInformante", "Firma de quien informa")
  if (trabajador.error || informante.error) return withKeptValues({ ok: false, message: trabajador.error ?? informante.error }, formData, KEPT)

  try {
    const result = await recordRiskInformation({
      workerId: text(formData, "workerId"),
      pendingRecordId: text(formData, "pendingRecordId") || null,
      reason,
      medium,
      informerName: text(formData, "informerName"),
      informerRole: text(formData, "informerRole"),
      checks: {
        lugar: formData.get("check.lugar") === "on",
        riesgos: formData.get("check.riesgos") === "on",
        pts: formData.get("check.pts") === "on",
        sustancias: formData.get("check.sustancias") === "on",
      },
      substancesNotes: text(formData, "substancesNotes"),
      manualWorkStartedOn: text(formData, "manualWorkStartedOn") || null,
      signatures: { trabajador: trabajador.value, informante: informante.value },
    }, accessFrom(session))
    for (const path of REVALIDATE) revalidatePath(path)
    revalidatePath(`/prevencion/trabajador/${text(formData, "workerId")}`)
    return {
      ok: true,
      message: result.status === "firmado"
        ? `Información de riesgos registrada y firmada. ${accreditationNote(result.accreditationStatus)}`
        : "Información registrada. Queda con la firma pendiente: complétala cuando la persona pueda firmar.",
      data: { id: result.id, status: result.status },
    }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo registrar la información de riesgos."), formData, KEPT)
  }
}

/** Dice qué pasó con la acreditación de la N°15 del PDTP, para que no se pierda en silencio. */
function accreditationNote(status: PdtpAccreditationStatus | null): string {
  if (status === "acreditada") return "Se acreditó la N°15 del PDTP."
  if (status === "sin_obligacion") return "La N°15 del PDTP no se acreditó: no hay una obligación abierta para esta persona. Se reintenta cada día."
  return "La N°15 del PDTP no se pudo acreditar ahora. Se reintenta cada día."
}

/** Completa una firma que quedó pendiente en un registro. */
export async function completeRiskInformationSignaturesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(RISK_INFO_RECORD_PERMISSION)
  if (error) return error
  const trabajador = signatureFrom(formData, "firmaTrabajador", "Firma de la persona trabajadora")
  const informante = signatureFrom(formData, "firmaInformante", "Firma de quien informa")
  if (trabajador.error || informante.error) return { ok: false, message: trabajador.error ?? informante.error }
  try {
    const result = await completeRiskInformationSignatures(text(formData, "recordId"), { trabajador: trabajador.value, informante: informante.value }, accessFrom(session))
    for (const path of REVALIDATE) revalidatePath(path)
    revalidatePath(`/prevencion/trabajador/${text(formData, "workerId")}`)
    return { ok: true, message: result.status === "firmado" ? `Firma registrada: el registro quedó firmado. ${accreditationNote(result.accreditationStatus)}` : "Firma registrada. Todavía falta otra firma." }
  } catch (e) {
    return actionErrorResult(e, "No se pudo registrar la firma.")
  }
}

/** Anula un registro con su motivo. */
export async function voidRiskInformationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(RISK_INFO_RECORD_PERMISSION)
  if (error) return error
  try {
    await voidRiskInformation(text(formData, "recordId"), text(formData, "reason"), accessFrom(session))
    for (const path of REVALIDATE) revalidatePath(path)
    revalidatePath(`/prevencion/trabajador/${text(formData, "workerId")}`)
    return { ok: true, message: "Registro anulado." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo anular el registro."), formData, ["reason"])
  }
}

/** «Informar a los puestos afectados»: abre un registro pendiente por cada persona de los puestos de una MIPER nueva. */
export async function informAffectedPositionsAction(matrixId: string): Promise<ActionState & { data?: InformAffectedResult }> {
  const { session, error } = await guardPermission(RISK_INFO_RECORD_PERMISSION)
  if (error) return error
  const scope = scopeToIds(resolveWorksiteScope(session))
  try {
    // El alcance se comprueba aquí: la matriz debe ser de una faena que la persona ve.
    const [matrix] = await db.select({ worksiteId: preventionRiskMatrices.worksiteId }).from(preventionRiskMatrices).where(eq(preventionRiskMatrices.id, matrixId)).limit(1)
    if (!matrix || (scope !== "all" && !scope.includes(matrix.worksiteId))) return { ok: false, message: "La matriz no existe o está fuera de tu alcance de faenas." }
    const result = await informAffectedPositions(matrixId, session.user.id)
    for (const path of REVALIDATE) revalidatePath(path)
    const message = result.workers === 0
      ? "Ninguna persona activa de la faena tiene un cargo de los puestos de esta matriz."
      : result.created === 0
        ? "Todas las personas de esos puestos ya tenían el aviso abierto."
        : `Se abrió el aviso para ${result.created} ${result.created === 1 ? "persona" : "personas"} de ${result.positions} ${result.positions === 1 ? "puesto" : "puestos"}.`
    return { ok: true, message, data: result }
  } catch (e) {
    return actionErrorResult(e, "No se pudo informar a los puestos afectados.")
  }
}

/** Completa la firma de la persona trabajadora de un acta cerrada con «No pudo firmar». */
export async function completeActaSignatureAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission("sst:close")
  if (error) return error
  const firma = signatureFrom(formData, "firmaTrabajador", "Firma de la persona trabajadora")
  if (firma.error || !firma.value) return { ok: false, message: firma.error ?? "Firma o sube el impreso firmado." }
  const evaluationId = text(formData, "evaluationId")
  try {
    await completeEvaluationWorkerSignature(evaluationId, firma.value, scopeToIds(resolveWorksiteScope(session)), session.user.id)
    revalidatePath(`/prevencion/${evaluationId}`)
    revalidatePath("/prevencion")
    return { ok: true, message: "Firma registrada." }
  } catch (e) {
    return actionErrorResult(e, "No se pudo registrar la firma.")
  }
}
