"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { recordAudit } from "@/lib/audit"
import { guardPermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import { buildXlsxBuffer } from "@/lib/reports/export"
import {
  SUBSTANCES_MANAGE_PERMISSION,
  SUBSTANCES_VIEW_PERMISSION,
  listSubstances,
  recordSdsDelivery,
  retireSludgeGenerator,
  retireSubstance,
  saveSludgeGenerator,
  saveSubstance,
  saveWasteRecord,
  setTransportVehicleRecorder,
  type SubstancesAccess,
} from "@/lib/services/prevention-substances"
import { SDS_STATE_LABEL, hazardClassLabel } from "@/lib/prevention/substances"
import { formatDate, todayInChile } from "@/lib/utils"
import { withKeptValues } from "@/lib/validation/action-values"
import type { ActionState } from "@/lib/validation/masters"
import type { ExportActionResult } from "@/components/ui/export-button"

type GuardedSession = NonNullable<Awaited<ReturnType<typeof guardPermission>>["session"]>

function text(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === "string" ? value.trim() : ""
}

function accessFrom(session: GuardedSession): SubstancesAccess {
  return {
    userId: session.user.id,
    userEmail: session.user.email ?? undefined,
    scope: serviceWorksiteScope(session),
    permissions: session.user.permissions,
  }
}

function revalidate() {
  revalidatePath("/prevencion/sustancias")
  revalidatePath("/prevencion/informacion-riesgos")
}

const SUBSTANCE_KEPT = ["name", "productId", "sdsIssuedOn", "sdsVersion", "unNumber", "storage", "incompatibilities", "riskEntryId"] as const
const DELIVERY_KEPT = ["substanceId", "worksiteId", "deliveredOn", "tripOrClient", "documentType", "documentNumber"] as const
const WASTE_KEPT = ["worksiteId", "wasteName", "hazardClass", "quantity", "unit", "generatedOn", "removedOn", "carrierName", "destinationName", "sidrepReference", "notes"] as const
const GENERATOR_KEPT = ["name", "worksiteId", "sludgeClass", "authorizationNumber", "authorizationExpiresOn"] as const

export async function saveSubstanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(SUBSTANCES_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await saveSubstance({
      id: text(formData, "id") || undefined,
      name: text(formData, "name"),
      productId: text(formData, "productId"),
      sdsPath: text(formData, "sdsPath"),
      sdsIssuedOn: text(formData, "sdsIssuedOn"),
      sdsVersion: text(formData, "sdsVersion"),
      hazardClasses: formData.getAll("hazardClasses").map(String),
      unNumber: text(formData, "unNumber"),
      storage: text(formData, "storage"),
      incompatibilities: text(formData, "incompatibilities"),
      riskEntryId: text(formData, "riskEntryId"),
      positionIds: formData.getAll("positionIds").map(String),
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: text(formData, "id") ? "Sustancia actualizada." : "Sustancia registrada." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo guardar la sustancia."), formData, SUBSTANCE_KEPT)
  }
}

export async function retireSubstanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(SUBSTANCES_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await retireSubstance(text(formData, "id"), text(formData, "reason"), accessFrom(session))
    revalidate()
    return { ok: true, message: "Sustancia retirada." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo retirar la sustancia."), formData, ["reason"])
  }
}

export async function recordSdsDeliveryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(SUBSTANCES_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await recordSdsDelivery({
      substanceId: text(formData, "substanceId"),
      worksiteId: text(formData, "worksiteId"),
      deliveredOn: text(formData, "deliveredOn"),
      tripOrClient: text(formData, "tripOrClient"),
      documentType: text(formData, "documentType"),
      documentNumber: text(formData, "documentNumber"),
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: "Entrega de la hoja de datos registrada." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo registrar la entrega."), formData, DELIVERY_KEPT)
  }
}

export async function saveSludgeGeneratorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(SUBSTANCES_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await saveSludgeGenerator({
      id: text(formData, "id") || undefined,
      name: text(formData, "name"),
      worksiteId: text(formData, "worksiteId"),
      sludgeClass: text(formData, "sludgeClass"),
      authorizationNumber: text(formData, "authorizationNumber"),
      authorizationPath: text(formData, "authorizationPath"),
      authorizationExpiresOn: text(formData, "authorizationExpiresOn"),
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: text(formData, "id") ? "Generador actualizado." : "Generador registrado." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo guardar el generador."), formData, GENERATOR_KEPT)
  }
}

export async function retireSludgeGeneratorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(SUBSTANCES_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await retireSludgeGenerator(text(formData, "id"), text(formData, "reason"), accessFrom(session))
    revalidate()
    return { ok: true, message: "Generador retirado." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo retirar el generador."), formData, ["reason"])
  }
}

/** RIE-17: registro de residuos peligrosos (DS 148/2003). Una fila por retiro. */
export async function saveWasteRecordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission(SUBSTANCES_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await saveWasteRecord({
      id: text(formData, "id") || undefined,
      worksiteId: text(formData, "worksiteId"),
      wasteName: text(formData, "wasteName"),
      hazardClass: text(formData, "hazardClass"),
      quantity: text(formData, "quantity"),
      unit: text(formData, "unit"),
      generatedOn: text(formData, "generatedOn"),
      removedOn: text(formData, "removedOn"),
      carrierName: text(formData, "carrierName"),
      destinationName: text(formData, "destinationName"),
      sidrepReference: text(formData, "sidrepReference"),
      evidencePath: text(formData, "evidencePath"),
      notes: text(formData, "notes"),
    }, accessFrom(session))
    revalidate()
    return { ok: true, message: text(formData, "id") ? "Registro de residuo actualizado." : "Residuo registrado." }
  } catch (e) {
    return withKeptValues(actionErrorResult(e, "No se pudo guardar el residuo."), formData, WASTE_KEPT)
  }
}

/** Control DS 298: si el equipo lleva registrador de velocidad y distancia. */
export async function setTransportVehicleRecorderAction(input: { vehicleId: string; hasSpeedRecorder: boolean }): Promise<ActionState> {
  const { session, error } = await guardPermission(SUBSTANCES_MANAGE_PERMISSION)
  if (error || !session) return error ?? { ok: false, message: "Sesión no disponible." }
  try {
    await setTransportVehicleRecorder(input, accessFrom(session))
    revalidate()
    return { ok: true, message: input.hasSpeedRecorder ? "Registrador anotado." : "Anotado: sin registrador." }
  } catch (e) {
    return actionErrorResult(e, "No se pudo guardar el control del registrador.")
  }
}

/** Exporta el catálogo de sustancias a Excel (una fila por sustancia vigente). */
export async function exportSubstancesAction(): Promise<ExportActionResult> {
  const guard = await guardPermission(SUBSTANCES_VIEW_PERMISSION)
  if (guard.error) return guard.error
  try {
    const rows = await listSubstances(accessFrom(guard.session))
    const buffer = await buildXlsxBuffer({
      filenameBase: "sustancias-peligrosas",
      worksheetName: "Sustancias",
      headers: ["Sustancia", "Producto de bodega", "N° ONU", "Clases de peligro", "Hoja de datos", "Emisión de la HDS", "Versión de la HDS", "Almacenamiento", "Incompatibilidades", "Riesgo de la MIPER", "Puestos que la usan"],
      rows: rows.map((r) => [
        r.name, r.productName ?? "", r.unNumber ?? "", r.hazardClasses.map(hazardClassLabel).join("; "),
        SDS_STATE_LABEL[r.sdsState], r.sdsIssuedOn ? formatDate(r.sdsIssuedOn) : "", r.sdsVersion ?? "",
        r.storage ?? "", r.incompatibilities ?? "", r.riskLabel ?? "", r.positionNames.join("; "),
      ]),
    }, { session: guard.session, filters: {} })
    await recordAudit({
      userId: guard.session.user.id,
      userEmail: guard.session.user.email ?? undefined,
      action: "export",
      entityType: "prevention_substances_export",
      entityId: nanoid(),
      newState: { rows: rows.length },
    })
    return { ok: true, data: { base64: Buffer.from(buffer).toString("base64"), filename: `sustancias-peligrosas-${todayInChile()}.xlsx` } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo exportar el catálogo. Inténtalo de nuevo.")
  }
}
