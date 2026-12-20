"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/db"
import { recordAudit } from "@/lib/audit"
import { requirePermission } from "@/lib/auth/can"
import { isUniqueViolation, safeActionMessage } from "@/lib/action-error"
import {
  listDocumentCategories,
  seedDefaultCategories,
  setDocumentCategoryActive,
  setDocumentTypeActive,
  upsertDocumentCategory,
  upsertDocumentType,
} from "@/lib/services/prevention-documents/taxonomy"
import type { ActionState } from "@/lib/validation/masters"
import { SST_DOCUMENT_CONFIDENTIALITIES } from "@/lib/validation/prevention-module/sst-documents"
import { replacePdtpAccreditationBindings } from "@/lib/services/pdtp/accreditation-bindings"
import { CATEGORY_CODE_FORMAT, CATEGORY_CODE_FORMAT_MESSAGE } from "./labels"

const REVALIDATE = "/admin/taxonomia-sst"

function errorState(message: string): ActionState {
  return { ok: false, message }
}

function readFormNumber(form: FormData, key: string): number {
  const raw = form.get(key)
  if (typeof raw !== "string" || !raw.trim()) return 0
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

function readFormBool(form: FormData, key: string, fallback: boolean): boolean {
  const raw = form.get(key)
  if (raw === null) return fallback
  return raw === "on" || raw === "true" || raw === "1"
}

type FieldErrors = Record<string, string[]>

/**
 * Número entero opcional del formulario. Vacío es válido (`value` undefined);
 * un texto que no es un entero marca `invalid`, y el llamador decide el mensaje.
 */
function readOptionalInteger(form: FormData, key: string): { value?: number; invalid: boolean } {
  const raw = (form.get(key) as string | null)?.trim()
  if (!raw) return { invalid: false }
  const n = Number(raw)
  return Number.isInteger(n) ? { value: n, invalid: false } : { invalid: true }
}

/**
 * "43" o "36, 43" → [43] / [36, 43]. Vacío es "no acredita nada", que es el
 * caso de casi todos los tipos documentales.
 */
function readActivityNumbers(formData: FormData, field: string): number[] {
  const raw = (formData.get(field) as string | null)?.trim()
  if (!raw) return []
  return [...new Set(raw.split(/[\s,]+/).map((part) => Number.parseInt(part, 10)).filter((n) => Number.isInteger(n) && n > 0))]
    .sort((a, b) => a - b)
}

/**
 * Qué hacer con el snapshot numérico del tipo. `undefined` lo conserva: desde
 * que el formulario cablea identidades de catálogo, los números dejaron de ser
 * la configuración vigente y quedan como red de un rollback anterior al
 * segundo despliegue. Una selección vacía sí los apaga, porque el fallback de
 * `resolvePdtpAccreditationTarget` reviviría lo que el admin destildó.
 */
function legacyActivityNumbers(formData: FormData, numbersField: string, catalogField: string): number[] | undefined {
  if (!formData.has(catalogField)) return readActivityNumbers(formData, numbersField)
  return readCatalogActivityIds(formData, catalogField).length > 0 ? undefined : []
}

function readCatalogActivityIds(formData: FormData, field: string): string[] {
  try {
    const value = JSON.parse(String(formData.get(field) ?? "[]"))
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && id.length > 0) : []
  } catch { return [] }
}

export async function saveDocumentCategoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:document_taxonomy")
  } catch {
    return errorState("Sin permisos")
  }

  const slug = (formData.get("slug") as string | null)?.trim() ?? ""
  const name = (formData.get("name") as string | null)?.trim() ?? ""
  const description = (formData.get("description") as string | null)?.trim() || undefined
  const isNew = formData.get("isNew") === "true"

  // Todos los errores a la vez: quien corrige no debe descubrirlos de a uno.
  const fieldErrors: FieldErrors = {}
  if (!name) fieldErrors.name = ["Ingresa el nombre de la categoría"]
  else if (name.length > 120) fieldErrors.name = ["El nombre admite hasta 120 caracteres"]
  if (!slug) fieldErrors.slug = ["Ingresa el código de la categoría"]
  else if (slug.length > 60) fieldErrors.slug = ["El código admite hasta 60 caracteres"]
  else if (!CATEGORY_CODE_FORMAT.test(slug)) fieldErrors.slug = [CATEGORY_CODE_FORMAT_MESSAGE]
  if (description && description.length > 500) fieldErrors.description = ["La descripción admite hasta 500 caracteres"]
  const sortOrderRaw = (formData.get("sortOrder") as string | null)?.trim()
  if (sortOrderRaw && !Number.isInteger(Number(sortOrderRaw))) fieldErrors.sortOrder = ["Ingresa un número entero"]
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors }

  // Crear con un código que ya existe reescribiría esa categoría en silencio
  // (el alta es un upsert por código): se avisa en el campo.
  if (isNew) {
    const existing = await listDocumentCategories(false)
    if (existing.some((category) => category.slug === slug)) {
      return { ok: false, fieldErrors: { slug: ["Ya existe una categoría con este código. Cámbialo para crear una nueva."] } }
    }
  }

  try {
    const row = await upsertDocumentCategory({
      slug,
      name,
      description,
      sortOrder: readFormNumber(formData, "sortOrder"),
      isActive: readFormBool(formData, "isActive", true),
    })
    if (!row) return errorState("La categoría no se pudo guardar")

    await recordAudit({
      userId:     session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:     "update",
      entityType: "sst_document_category",
      entityId:   row.slug,
      newState:   { name: row.name, isActive: row.isActive, sortOrder: row.sortOrder },
    })

    revalidatePath(REVALIDATE)
    return { ok: true, message: `Categoría ${row.name} guardada` }
  } catch (err) {
    return errorState(safeActionMessage(err, "No se pudo guardar la categoría"))
  }
}

export async function saveDocumentTypeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:document_taxonomy")
  } catch {
    return errorState("Sin permisos")
  }

  const categorySlug = (formData.get("categorySlug") as string | null)?.trim() ?? ""
  const code = (formData.get("code") as string | null)?.trim() ?? ""
  const name = (formData.get("name") as string | null)?.trim() ?? ""
  const id = (formData.get("id") as string | null)?.trim() || undefined
  const defaultConfidentiality = (formData.get("defaultConfidentiality") as string | null || "publico_interno").trim()
  const validity = readOptionalInteger(formData, "defaultValidityMonths")
  const defaultValidityMonths = validity.value
  // Vacío apaga la entrega a la dotación; el campo siempre viaja en el form.
  const distribution = readOptionalInteger(formData, "distributionDueDays")
  const distributionDueDays = distribution.value ?? null
  const description = (formData.get("description") as string | null)?.trim() || undefined

  // Todos los errores a la vez: quien corrige no debe descubrirlos de a uno.
  const fieldErrors: FieldErrors = {}
  if (!categorySlug) fieldErrors.categorySlug = ["Selecciona una categoría"]
  if (!name) fieldErrors.name = ["Ingresa el nombre del tipo de documento"]
  else if (name.length > 160) fieldErrors.name = ["El nombre admite hasta 160 caracteres"]
  if (!code) fieldErrors.code = ["Ingresa el código del tipo de documento"]
  else if (code.length > 40) fieldErrors.code = ["El código admite hasta 40 caracteres"]
  if (description && description.length > 500) fieldErrors.description = ["La descripción admite hasta 500 caracteres"]
  if (!(SST_DOCUMENT_CONFIDENTIALITIES as readonly string[]).includes(defaultConfidentiality)) {
    fieldErrors.defaultConfidentiality = ["Elige una confidencialidad de la lista"]
  }
  if (validity.invalid || (defaultValidityMonths !== undefined && (defaultValidityMonths < 1 || defaultValidityMonths > 600))) {
    fieldErrors.defaultValidityMonths = ["Ingresa una cantidad entera de meses, entre 1 y 600"]
  }
  if (distribution.invalid || (distribution.value !== undefined && (distribution.value < 1 || distribution.value > 365))) {
    fieldErrors.distributionDueDays = ["Ingresa un plazo entero de días, entre 1 y 365"]
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors }

  try {
    const row = await db.transaction(async (tx) => {
      const saved = await upsertDocumentType({
        id,
        categorySlug,
        code,
        name,
        description,
        defaultConfidentiality,
        defaultValidityMonths,
        requiresApproval: readFormBool(formData, "requiresApproval", true),
        requiresAcknowledgment: readFormBool(formData, "requiresAcknowledgment", false),
        distributionDueDays,
        pdtpActivityNumbers: legacyActivityNumbers(formData, "pdtpActivityNumbers", "pdtpCatalogActivityIds"),
        pdtpAcknowledgmentActivityNumbers: legacyActivityNumbers(formData, "pdtpAcknowledgmentActivityNumbers", "pdtpAcknowledgmentCatalogActivityIds"),
        isActive: readFormBool(formData, "isActive", true),
      }, tx)
      if (!saved) throw new Error("El tipo no se pudo guardar")
      await replacePdtpAccreditationBindings({ sourceType: "documento", sourceId: saved.id, eventType: "publish", catalogActivityIds: readCatalogActivityIds(formData, "pdtpCatalogActivityIds"), updatedByUserId: session.user.id }, tx)
      await replacePdtpAccreditationBindings({ sourceType: "documento", sourceId: saved.id, eventType: "acknowledge", catalogActivityIds: readCatalogActivityIds(formData, "pdtpAcknowledgmentCatalogActivityIds"), updatedByUserId: session.user.id }, tx)
      return saved
    })

    await recordAudit({
      userId:     session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:     "update",
      entityType: "sst_document_type",
      entityId:   row.id,
      newState:   { categorySlug: row.categorySlug, code: row.code, name: row.name, isActive: row.isActive },
    })

    revalidatePath(REVALIDATE)
    return { ok: true, message: `Tipo ${row.name} guardado` }
  } catch (err) {
    if (isUniqueViolation(err, "sst_document_types_category_code_unique")) {
      return { ok: false, fieldErrors: { code: ["Ya existe un tipo con este código en la categoría."] } }
    }
    return errorState(safeActionMessage(err, "No se pudo guardar el tipo de documento"))
  }
}

export async function setDocumentCategoryStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:document_taxonomy")
  } catch {
    return errorState("Sin permisos")
  }

  const slug = (formData.get("slug") as string | null)?.trim()
  const activate = formData.get("activate") === "true"
  if (!slug) return errorState("Falta la categoría")

  try {
    const { row, previousIsActive } = await setDocumentCategoryActive(slug, activate)
    await recordAudit({
      userId:     session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:     "update",
      entityType: "sst_document_category",
      entityId:   row.slug,
      oldState:   { isActive: previousIsActive },
      newState:   { isActive: activate },
    })
    revalidatePath(REVALIDATE)
    return { ok: true, message: activate ? `Categoría ${row.name} activada` : `Categoría ${row.name} desactivada` }
  } catch (err) {
    return errorState(safeActionMessage(err, "No se pudo cambiar el estado de la categoría"))
  }
}

export async function setDocumentTypeStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:document_taxonomy")
  } catch {
    return errorState("Sin permisos")
  }

  const id = (formData.get("id") as string | null)?.trim()
  const activate = formData.get("activate") === "true"
  if (!id) return errorState("Falta el tipo de documento")

  try {
    const { row, previousIsActive } = await setDocumentTypeActive(id, activate)
    await recordAudit({
      userId:     session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:     "update",
      entityType: "sst_document_type",
      entityId:   row.id,
      oldState:   { isActive: previousIsActive },
      newState:   { isActive: activate },
    })
    revalidatePath(REVALIDATE)
    return { ok: true, message: activate ? `Tipo ${row.name} activado` : `Tipo ${row.name} desactivado` }
  } catch (err) {
    return errorState(safeActionMessage(err, "No se pudo cambiar el estado del tipo de documento"))
  }
}

export async function seedDefaultDocumentCategoriesAction(_prev: ActionState): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:document_taxonomy")
  } catch {
    return errorState("Sin permisos")
  }

  try {
    await seedDefaultCategories()
    await recordAudit({
      userId:     session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:     "update",
      entityType: "sst_document_taxonomy",
      entityId:   "seed",
      newState:   { seeded: true },
    })
    revalidatePath(REVALIDATE)
    return { ok: true, message: "Taxonomía sugerida cargada" }
  } catch (err) {
    return errorState(safeActionMessage(err, "No se pudo cargar la taxonomía sugerida"))
  }
}
