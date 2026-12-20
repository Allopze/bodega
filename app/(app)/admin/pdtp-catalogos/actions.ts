"use server"

import { revalidatePath } from "next/cache"
import { recordAudit } from "@/lib/audit"
import { requirePermission } from "@/lib/auth/can"
import { isUniqueViolation, safeActionMessage } from "@/lib/action-error"
import {
  parseDefaultScopeRoles,
  upsertPdtpResponsible,
  upsertPdtpSheet,
  setPdtpResponsibleActive,
  setPdtpSheetActive,
  type PdtpResponsibleInput,
  type PdtpSheetInput,
} from "@/lib/services/pdtp/admin-catalogs"
import type { ActionState } from "@/lib/validation/masters"
import { listRoleSlugs } from "@/lib/services/pdtp/admin-catalogs"
import {
  createCatalogActivity,
  createCatalogActivityRevision,
  publishCatalogActivity,
  retireCatalogActivity,
} from "@/lib/services/pdtp/catalog-activities"

const REVALIDATE = "/admin/pdtp-catalogos"

function errorState(message: string): ActionState {
  return { ok: false, message }
}

type FieldErrors = Record<string, string[]>

function getFormString(form: FormData, key: string): string | undefined {
  const raw = form.get(key)
  if (typeof raw !== "string") return undefined
  const trimmed = raw.trim()
  return trimmed.length ? trimmed : undefined
}

export async function savePdtpResponsibleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:pdtp_catalog")
  } catch {
    return errorState("Sin permisos")
  }

  const input: PdtpResponsibleInput = {
    id: getFormString(formData, "id"),
    slug: getFormString(formData, "slug") ?? "",
    displayName: getFormString(formData, "displayName") ?? "",
    roleName: getFormString(formData, "roleName"),
    kind: getFormString(formData, "kind") ?? "",
    notes: getFormString(formData, "notes"),
  }
  // Todos los errores a la vez: quien corrige no debe descubrirlos de a uno.
  const fieldErrors: FieldErrors = {}
  if (!input.displayName) fieldErrors.displayName = ["Ingresa el nombre del responsable"]
  else if (input.displayName.length > 120) fieldErrors.displayName = ["El nombre admite hasta 120 caracteres"]
  if (!input.kind) fieldErrors.kind = ["Elige el tipo de responsable"]
  if (input.notes && input.notes.length > 500) fieldErrors.notes = ["Las notas admiten hasta 500 caracteres"]
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors }

  try {
    const row = await upsertPdtpResponsible(input)
    if (!row) return errorState("El responsable no se pudo guardar")
    await recordAudit({
      userId:     session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:     "update",
      entityType: "pdtp_responsible",
      entityId:   row.slug,
      newState:   { displayName: row.displayName, kind: row.kind },
    })
    revalidatePath(REVALIDATE)
    return { ok: true, message: `Responsable ${row.displayName} guardado` }
  } catch (err) {
    return errorState(safeActionMessage(err, "No se pudo guardar el responsable"))
  }
}

export async function savePdtpSheetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:pdtp_catalog")
  } catch {
    return errorState("Sin permisos")
  }

  const code = getFormString(formData, "code") ?? ""
  const label = getFormString(formData, "label") ?? ""
  const area = getFormString(formData, "area") ?? ""
  const programId = getFormString(formData, "programId")
  // Todos los errores a la vez: quien corrige no debe descubrirlos de a uno.
  const fieldErrors: FieldErrors = {}
  if (!label) fieldErrors.label = ["Ingresa el nombre de la hoja"]
  if (!code) fieldErrors.code = ["Ingresa el código de la hoja"]
  if (!area) fieldErrors.area = ["Ingresa el área de la hoja"]
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors }

  const registry = await listRoleSlugs()
  const defaultScopeRoles = parseDefaultScopeRoles(formData.get("defaultScopeRoles"), registry)
  const input: PdtpSheetInput = {
    id: getFormString(formData, "id"),
    code,
    programId: programId ?? null,
    label,
    area,
    defaultScopeRoles,
  }

  try {
    const row = await upsertPdtpSheet(input)
    if (!row) return errorState("La hoja no se pudo guardar")
    await recordAudit({
      userId:     session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:     "update",
      entityType: "pdtp_sheet",
      entityId:   row.id,
      newState:   { code: row.code, label: row.label, defaultScopeRoles: row.defaultScopeRoles },
    })
    revalidatePath(REVALIDATE)
    return { ok: true, message: `Hoja ${row.code} guardada` }
  } catch (err) {
    if (isUniqueViolation(err, "pdtp_sheets_program_code_unique")) {
      return { ok: false, fieldErrors: { code: ["Ya existe una hoja con este código en el programa elegido."] } }
    }
    return errorState(safeActionMessage(err, "No se pudo guardar la hoja"))
  }
}

export async function togglePdtpResponsibleActiveAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:pdtp_catalog")
  } catch {
    return errorState("Sin permisos")
  }

  const slug = (formData.get("slug") as string | null)?.trim()
  const activate = formData.get("activate") === "true"
  if (!slug) return errorState("Falta el responsable")

  try {
    const { row, previousIsActive } = await setPdtpResponsibleActive(slug, activate)
    await recordAudit({
      userId:     session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:     "update",
      entityType: "pdtp_responsible",
      entityId:   row.slug,
      oldState:   { isActive: previousIsActive },
      newState:   { isActive: activate },
    })
    revalidatePath(REVALIDATE)
    return { ok: true, message: activate ? `Responsable ${row.displayName} activado` : `Responsable ${row.displayName} desactivado` }
  } catch (err) {
    return errorState(safeActionMessage(err, "No se pudo cambiar el estado del responsable"))
  }
}

export async function togglePdtpSheetActiveAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:pdtp_catalog")
  } catch {
    return errorState("Sin permisos")
  }

  const id = (formData.get("id") as string | null)?.trim()
  const activate = formData.get("activate") === "true"
  if (!id) return errorState("Falta la hoja")

  try {
    const { row, previousIsActive } = await setPdtpSheetActive(id, activate)
    await recordAudit({
      userId:     session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:     "update",
      entityType: "pdtp_sheet",
      entityId:   row.id,
      oldState:   { isActive: previousIsActive },
      newState:   { isActive: activate },
    })
    revalidatePath(REVALIDATE)
    return { ok: true, message: activate ? `Hoja ${row.code} activada` : `Hoja ${row.code} desactivada` }
  } catch (err) {
    return errorState(safeActionMessage(err, "No se pudo cambiar el estado de la hoja"))
  }
}

export async function savePdtpCatalogActivityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:pdtp_catalog")
  } catch {
    return errorState("Sin permisos")
  }
  const id = getFormString(formData, "id")
  const input = {
    title: getFormString(formData, "title") ?? "",
    description: getFormString(formData, "description") ?? "",
    executionGuidance: getFormString(formData, "executionGuidance") ?? "",
  }
  const code = getFormString(formData, "code") ?? ""
  const changeNote = getFormString(formData, "changeNote") ?? ""

  // Todos los errores a la vez: quien corrige no debe descubrirlos de a uno.
  const fieldErrors: FieldErrors = {}
  if (!id) {
    // El servicio normaliza a mayúsculas; aquí se valida el mismo formato con un mensaje que dice qué falta.
    if (!code) fieldErrors.code = ["Ingresa el código de la actividad"]
    else if (!/^PDT-[A-Z0-9][A-Z0-9-]{2,116}[A-Z0-9]$/.test(code.toUpperCase())) {
      fieldErrors.code = ["El código debe comenzar con PDT- y usar letras, números o guiones (ej.: PDT-CAP-INDUCCION)."]
    }
  }
  if (!input.title) fieldErrors.title = ["Ingresa el título de la actividad"]
  else if (input.title.length < 3 || input.title.length > 80) fieldErrors.title = ["El título debe tener entre 3 y 80 caracteres"]
  if (!input.description) fieldErrors.description = ["Describe la actividad"]
  else if (input.description.length < 3) fieldErrors.description = ["La descripción es muy corta"]
  if (!input.executionGuidance) fieldErrors.executionGuidance = ["Indica cómo se ejecuta la actividad"]
  else if (input.executionGuidance.length < 2) fieldErrors.executionGuidance = ["La guía de ejecución es muy corta"]
  if (id) {
    if (!changeNote) fieldErrors.changeNote = ["Explica por qué cambias la actividad"]
    else if (changeNote.length < 10) fieldErrors.changeNote = ["Explica el cambio en al menos 10 caracteres"]
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors }

  try {
    const row = id
      ? await createCatalogActivityRevision({
        catalogActivityId: id,
        ...input,
        changeNote,
        createdByUserId: session.user.id,
      })
      : await createCatalogActivity({
        code,
        ...input,
        createdByUserId: session.user.id,
      })
    await recordAudit({
      userId: session.user.id, userEmail: session.user.email ?? undefined,
      action: "create", entityType: "pdtp_catalog_activity_revision",
      entityId: id ?? row.id, newState: { title: input.title },
    })
    revalidatePath(REVALIDATE)
    return { ok: true, message: id ? "Nueva revisión creada" : "Actividad creada como borrador" }
  } catch (error) {
    if (!id && isUniqueViolation(error)) {
      return { ok: false, fieldErrors: { code: ["Ya existe una actividad con este código."] } }
    }
    return errorState(safeActionMessage(error, "No se pudo guardar la actividad"))
  }
}

export async function publishPdtpCatalogActivityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:pdtp_catalog") } catch { return errorState("Sin permisos") }
  const id = getFormString(formData, "id")
  if (!id) return errorState("Falta la actividad")
  try {
    await publishCatalogActivity(id)
    await recordAudit({ userId: session.user.id, userEmail: session.user.email ?? undefined, action: "update", entityType: "pdtp_catalog_activity", entityId: id, newState: { status: "active" } })
    revalidatePath(REVALIDATE)
    return { ok: true, message: "Actividad publicada" }
  } catch (error) { return errorState(safeActionMessage(error, "No se pudo publicar la actividad")) }
}

export async function retirePdtpCatalogActivityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:pdtp_catalog") } catch { return errorState("Sin permisos") }
  const id = getFormString(formData, "id")
  const reason = getFormString(formData, "reason") ?? ""
  if (!id) return errorState("Falta la actividad")
  if (!reason) return { ok: false, fieldErrors: { reason: ["Indica el motivo del retiro"] } }
  if (reason.length < 10) return { ok: false, fieldErrors: { reason: ["Explica el motivo en al menos 10 caracteres"] } }
  try {
    await retireCatalogActivity(id, reason, undefined, session.user.id)
    await recordAudit({ userId: session.user.id, userEmail: session.user.email ?? undefined, action: "update", entityType: "pdtp_catalog_activity", entityId: id, newState: { status: "retired", reason } })
    revalidatePath(REVALIDATE)
    return { ok: true, message: "Actividad retirada; el historial permanece disponible" }
  } catch (error) { return errorState(safeActionMessage(error, "No se pudo retirar la actividad")) }
}
