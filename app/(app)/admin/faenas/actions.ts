"use server"

import { safeActionMessage } from "@/lib/action-error"

import { revalidatePath } from "next/cache"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { worksites } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { can, canAccessWorksite, requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { worksiteSchema, type ActionState } from "@/lib/validation/masters"
import { countOf, pluralize } from "@/lib/utils"
import { isChileRegion } from "@/lib/chile-regions"
import { suggestWorksiteCode } from "./catalog-contract"
import { setWorksiteActive } from "@/lib/services/worksite-lifecycle"
import { createWorksiteTx } from "@/lib/services/worksite-create"
import { addWorksiteAliasTx, removeWorksiteAliasTx } from "@/lib/services/worksite-aliases"
import { isWorksiteKind, setWorksiteKindTx } from "@/lib/services/worksite-kind"

const REVALIDATE = "/admin/faenas"

const REGION_NOT_IN_LIST = "Elige una región de la lista."

/**
 * La región se elige de las 16 de Chile. Una faena antigua con otro valor («VIII Región») puede guardarse
 * sin cambiarlo: sólo se rechaza un texto fuera de la lista que la faena no tenía ya. Sólo lee la base en ese
 * caso (nunca al elegir una región de la lista).
 */
async function regionFieldError(region: string, worksiteId: string | undefined): Promise<string | null> {
  if (!region || isChileRegion(region)) return null
  const stored = worksiteId
    ? (await db.query.worksites.findFirst({ where: eq(worksites.id, worksiteId), columns: { region: true } }))?.region
    : null
  return region === stored ? null : REGION_NOT_IN_LIST
}

// ── Worksites ─────────────────────────────────────────────────────────────────

/** Los errores del esquema y el de la región a la vez: la persona corrige todo de una vez. */
function fieldErrorsOf(schemaErrors: Record<string, string[]>, regionError: string | null): Record<string, string[]> {
  return regionError ? { ...schemaErrors, region: [regionError] } : schemaErrors
}

export async function createWorksite(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:worksites") }
  catch { return { ok: false, message: "Sin permisos" } }
  if (resolveWorksiteScope(session).mode !== "all") {
    return { ok: false, message: "Solo usuarios con alcance global pueden crear faenas" }
  }

  // «Se genera solo»: si el código llegó vacío se propone el del nombre, como hace el formulario al teclear.
  const typedCode = String(formData.get("code") ?? "").trim()
  const region = String(formData.get("region") ?? "")
  const parsed = worksiteSchema.safeParse({
    name:     formData.get("name"),
    code:     typedCode || suggestWorksiteCode(String(formData.get("name") ?? "")),
    address:  formData.get("address") || undefined,
    region:   region || undefined,
    commune:  String(formData.get("commune") ?? "").trim() || undefined,
    adminContratoLabel: formData.get("adminContratoLabel") || undefined,
    isActive: formData.get("isActive") === "on",
  })
  const regionError = await regionFieldError(region, undefined)
  if (!parsed.success || regionError) return { ok: false, fieldErrors: fieldErrorsOf(parsed.success ? {} : (parsed.error.flatten().fieldErrors as Record<string, string[]>), regionError) }
  const d = parsed.data

  // Code uniqueness
  const exists = await db.query.worksites.findFirst({ where: eq(worksites.code, d.code) })
  if (exists) return { ok: false, fieldErrors: { code: ["Este código ya existe"] } }

  let worksiteId: string
  try {
    worksiteId = await db.transaction(async (tx) => {
      const created = await createWorksiteTx(tx, {
        name: d.name, code: d.code, address: d.address, region: d.region, commune: d.commune,
        adminContratoLabel: d.adminContratoLabel, isActive: d.isActive,
      }, { userId: session.user.id, email: session.user.email })
      return created.id
    })
  } catch (error) {
    return { ok: false, message: safeActionMessage(error, "No se pudo crear la faena") }
  }

  revalidatePath(REVALIDATE)
  return { ok: true, message: `Faena ${d.name} creada`, data: { id: worksiteId } }
}

export async function updateWorksite(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:worksites") }
  catch { return { ok: false, message: "Sin permisos" } }

  const region = String(formData.get("region") ?? "")
  const parsed = worksiteSchema.safeParse({
    id:       formData.get("id"),
    name:     formData.get("name"),
    code:     formData.get("code"),
    address:  formData.get("address") || undefined,
    region:   region || undefined,
    commune:  String(formData.get("commune") ?? "").trim() || undefined,
    adminContratoLabel: formData.get("adminContratoLabel") || undefined,
    isActive: formData.get("isActive") === "on",
  })
  const regionError = await regionFieldError(region, String(formData.get("id") ?? "") || undefined)
  if (!parsed.success || regionError) return { ok: false, fieldErrors: fieldErrorsOf(parsed.success ? {} : (parsed.error.flatten().fieldErrors as Record<string, string[]>), regionError) }
  const d = parsed.data
  if (!d.id) return { ok: false, message: "ID requerido" }

  const conflict = await db.query.worksites.findFirst({ where: eq(worksites.code, d.code) })
  if (conflict && conflict.id !== d.id) return { ok: false, fieldErrors: { code: ["Este código ya existe"] } }

  const current = await db.query.worksites.findFirst({ where: eq(worksites.id, d.id) })
  if (!current) return { ok: false, message: "Faena no encontrada" }
  if (!canAccessWorksite(session, current.id)) {
    return { ok: false, message: "No tienes acceso a esta faena" }
  }

  await db.update(worksites).set({ name: d.name, code: d.code, address: d.address ?? null, region: d.region ?? null, commune: d.commune || null, adminContratoLabel: d.adminContratoLabel || null, updatedAt: new Date().toISOString() }).where(eq(worksites.id, d.id))

  await recordAudit({ userId: session.user.id, userEmail: session.user.email ?? undefined, action: "update", entityType: "worksite", entityId: d.id, entityCode: d.code, oldState: { name: current.name }, newState: { name: d.name } })

  revalidatePath(REVALIDATE)
  return { ok: true, message: `Faena ${d.name} actualizada` }
}

export async function toggleWorksiteActive(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:worksites") }
  catch { return { ok: false, message: "Sin permisos" } }

  const id       = formData.get("id") as string
  const activate = formData.get("activate") === "true"
  if (!id) return { ok: false, message: "ID requerido" }

  // Cerrar una faena no puede dejar hallazgos abiertos sin dueño: sus acciones
  // correctivas y obligaciones pendientes se cancelan con el motivo del cierre,
  // que queda escrito en cada una. Por eso el motivo es obligatorio al
  // desactivar (y su largo mínimo lo exigen los CHECK de las dos tablas).
  const motivo = ((formData.get("motivo") as string | null) ?? "").trim()
  if (!activate && motivo.length < 10) {
    return { ok: false, message: "Indica el motivo del cierre de faena (mínimo 10 caracteres)." }
  }
  const current = await db.query.worksites.findFirst({ where: eq(worksites.id, id) })
  if (!current) return { ok: false, message: "Faena no encontrada" }
  if (!canAccessWorksite(session, current.id)) {
    return { ok: false, message: "No tienes acceso a esta faena" }
  }

  // Devolver el saldo mueve inventario real: administrar faenas no lo autoriza
  // por sí solo. Quien no tenga el permiso de bodega vacía la faena por el
  // camino normal y después la cierra.
  const returnStockToOffice = !activate && formData.get("returnStock") === "on"
  if (returnStockToOffice && !can(session, "warehouse:adjust_stock")) {
    return { ok: false, message: "Sin permisos para mover inventario: pide a bodega que vacíe la faena antes de cerrarla" }
  }

  // El servicio rechaza con mensaje accionable (saldo en bodega, fuera de
  // alcance): sin este catch el throw revienta la server action y el usuario ve
  // el error genérico de Next en vez del motivo.
  let result
  try {
    result = await setWorksiteActive({
      worksiteId: id,
      activate,
      reason: motivo,
      actorUserId: session.user.id,
      actorEmail: session.user.email ?? undefined,
      scope: resolveWorksiteScope(session),
      returnStockToOffice,
    })
  } catch (e) {
    return { ok: false, message: safeActionMessage(e, "No se pudo cambiar el estado de la faena") }
  }

  revalidatePath(REVALIDATE)
  revalidatePath("/prevencion/pdtp")
  if (!activate) {
    revalidatePath("/prevencion/capa")
    if (result.stockReturned) revalidatePath("/bodega")
    const partes = [
      result.stockReturned
        ? `${countOf(result.stockReturned.products, "producto")} ${pluralize(result.stockReturned.products, "devuelto", "devueltos")} a ${result.stockReturned.officeName}`
        : null,
      result.programsDropped > 0 ? `retirada de ${countOf(result.programsDropped, "programa")}` : null,
      result.capaCancelled > 0 ? `${result.capaCancelled} CAPA ${pluralize(result.capaCancelled, "cancelada", "canceladas")}` : null,
      result.obligationsCancelled > 0 ? `${countOf(result.obligationsCancelled, "obligación")} ${pluralize(result.obligationsCancelled, "cancelada", "canceladas")}` : null,
    ].filter(Boolean)
    return {
      ok: true,
      message: partes.length > 0 ? `Faena cerrada: ${partes.join(", ")}.` : "Faena cerrada",
    }
  }
  return { ok: true, message: "Faena reabierta" }
}

// ── Tipo y alias (Trinorma) ───────────────────────────────────────────────────

/** Permiso de administrar faenas y faena dentro del alcance de quien actúa. */
async function guardWorksiteMaster(worksiteId: string) {
  let session
  try { session = await requirePermission("admin:worksites") }
  catch { return { error: { ok: false, message: "Sin permisos" } as ActionState, session: null } }
  if (!worksiteId) return { error: { ok: false, message: "ID requerido" } as ActionState, session: null }
  if (!canAccessWorksite(session, worksiteId)) {
    return { error: { ok: false, message: "No tienes acceso a esta faena" } as ActionState, session: null }
  }
  return { error: null, session }
}

export async function setWorksiteKindAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const worksiteId = String(formData.get("id") ?? "")
  const guard = await guardWorksiteMaster(worksiteId)
  if (guard.error) return guard.error
  const kind = formData.get("kind")
  if (!isWorksiteKind(kind)) return { ok: false, message: "Elige un tipo de faena válido" }
  const { session } = guard
  try {
    const result = await db.transaction((tx) => setWorksiteKindTx(tx, { userId: session.user.id, email: session.user.email }, { worksiteId, kind }))
    if (!result.ok) return { ok: false, message: result.message }
    revalidatePath(REVALIDATE)
    return { ok: true, message: result.message }
  } catch (error) {
    return { ok: false, message: safeActionMessage(error, "No se pudo cambiar el tipo de la faena") }
  }
}

export async function addWorksiteAliasAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const worksiteId = String(formData.get("id") ?? "")
  const guard = await guardWorksiteMaster(worksiteId)
  if (guard.error) return guard.error
  const { session } = guard
  try {
    const result = await db.transaction((tx) => addWorksiteAliasTx(
      tx, { userId: session.user.id, email: session.user.email },
      { worksiteId, aliasText: String(formData.get("alias") ?? "") },
    ))
    if (!result.ok) return { ok: false, message: result.message, fieldErrors: { alias: [result.message] } }
    revalidatePath(REVALIDATE)
    return { ok: true, message: result.message }
  } catch (error) {
    return { ok: false, message: safeActionMessage(error, "No se pudo agregar el alias") }
  }
}

export async function removeWorksiteAliasAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const worksiteId = String(formData.get("id") ?? "")
  const guard = await guardWorksiteMaster(worksiteId)
  if (guard.error) return guard.error
  const { session } = guard
  try {
    const result = await db.transaction((tx) => removeWorksiteAliasTx(
      tx, { userId: session.user.id, email: session.user.email },
      { worksiteId, aliasId: String(formData.get("aliasId") ?? "") },
    ))
    if (!result.ok) return { ok: false, message: result.message }
    revalidatePath(REVALIDATE)
    return { ok: true, message: result.message }
  } catch (error) {
    return { ok: false, message: safeActionMessage(error, "No se pudo quitar el alias") }
  }
}
