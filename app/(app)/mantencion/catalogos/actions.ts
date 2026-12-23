"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import type { Session } from "next-auth"
import { guardPermission } from "@/lib/auth/can"
import { canEditMantCatalogs, equipmentScope, viewerFromSession } from "@/lib/services/mantencion/access"
import { MANT_CATALOG_KEYS } from "@/lib/services/mantencion/catalogs"
import {
  createCatalogEntry, renameCatalogEntry, setCatalogEntryActive, updateWorkshopEntry, workshopScopeError,
  type CreateCatalogEntryResult, type UpdateWorkshopResult,
} from "@/lib/services/mantencion/catalog-admin"
import { OT_WORKSHOP_KINDS } from "@/lib/mantencion/work-order-states"
import type { MantActionResult } from "@/lib/services/mantencion/result"

const PATH = "/mantencion/catalogos"
const PERMISSION = "mant:equipment:manage"

/*
 * Los cuatro cambios exigen `mant:equipment:manage` aquí, en el servidor: el botón
 * de la tabla y el ítem del menú sólo lo reflejan. El nombre se valida a fondo
 * en el servicio (limpieza, largo y colisión por `name_key`); aquí sólo se
 * acota la forma para no pasar basura de tamaño arbitrario.
 */
const catalogSchema = z.enum(MANT_CATALOG_KEYS as [(typeof MANT_CATALOG_KEYS)[number], ...(typeof MANT_CATALOG_KEYS)[number][]])
const idSchema = z.string().trim().min(1).max(64)
const nameSchema = z.string().max(400)
/** Talleres: propio (`interno`) o externo, y la faena donde está (id) o `null` = suelto. */
const kindSchema = z.enum(OT_WORKSHOP_KINDS)
const worksiteIdSchema = idSchema.nullable()

/**
 * Los catálogos son comunes a todas las faenas: los cambian quienes administran las pautas
 * (`canEditMantCatalogs`: el administrador de contrato y los roles globales). La supervisión los ve, pero no
 * los cambia. Un taller propio es de su faena: fuera de las de quien edita, no se toca.
 */
const NOT_EDITOR: MantActionResult<never> = { ok: false, message: "Los catálogos son comunes a todas las faenas: los cambia el administrador de contrato." }
const canEditCatalogs = (session: Session) => canEditMantCatalogs(viewerFromSession(session))
const workshopError = (session: Session, target: Parameters<typeof workshopScopeError>[1]) =>
  workshopScopeError(equipmentScope(viewerFromSession(session)), target)

const INVALID: MantActionResult<never> = { ok: false, message: "Los datos del formulario no son válidos. Recarga la página e inténtalo de nuevo." }

/**
 * `kind` y `worksiteId` sólo cuentan en los talleres, y ahí `kind` es obligatorio: el servicio responde con el campo
 * («kind», «worksiteId», «name») cuando falta o no calza (externo con faena, faena inactiva, tipo distinto del desactivado).
 */
export async function createCatalogEntryAction(
  input: { catalog: string; name: string; kind?: string; worksiteId?: string | null },
): Promise<MantActionResult<CreateCatalogEntryResult>> {
  const guard = await guardPermission(PERMISSION, PATH)
  if (guard.error) return guard.error
  if (!canEditCatalogs(guard.session)) return NOT_EDITOR
  const parsed = z.object({
    catalog: catalogSchema, name: nameSchema, kind: kindSchema.optional(), worksiteId: worksiteIdSchema.optional(),
  }).safeParse(input)
  if (!parsed.success) return INVALID
  if (parsed.data.catalog === "workshops") {
    const denied = await workshopError(guard.session, { name: parsed.data.name, worksiteId: parsed.data.worksiteId })
    if (denied) return denied
  }
  const result = await createCatalogEntry({
    catalog: parsed.data.catalog,
    name: parsed.data.name,
    kind: parsed.data.kind,
    worksiteId: parsed.data.worksiteId,
    actor: { userId: guard.session.user.id, email: guard.session.user.email },
  })
  if (result.ok) revalidatePath(PATH)
  return result
}

export async function renameCatalogEntryAction(input: { catalog: string; id: string; name: string }): Promise<MantActionResult<{ id: string; name: string }>> {
  const guard = await guardPermission(PERMISSION, PATH)
  if (guard.error) return guard.error
  if (!canEditCatalogs(guard.session)) return NOT_EDITOR
  const parsed = z.object({ catalog: catalogSchema, id: idSchema, name: nameSchema }).safeParse(input)
  if (!parsed.success) return INVALID
  if (parsed.data.catalog === "workshops") {
    const denied = await workshopError(guard.session, { id: parsed.data.id })
    if (denied) return denied
  }
  const result = await renameCatalogEntry({
    catalog: parsed.data.catalog,
    id: parsed.data.id,
    name: parsed.data.name,
    actor: { userId: guard.session.user.id, email: guard.session.user.email },
  })
  if (result.ok) {
    revalidatePath(PATH)
    // La marca se ve en la flota (`fuel_vehicles.brand`) y en los equipos de Mantención: sus páginas cambian con ella (UI-CAT-2).
    if (parsed.data.catalog === "brands") {
      revalidatePath("/flota", "layout")
      revalidatePath("/mantencion/equipos", "layout")
    }
  }
  return result
}

export async function setCatalogEntryActiveAction(input: { catalog: string; id: string; active: boolean }): Promise<MantActionResult<{ id: string; isActive: boolean }>> {
  const guard = await guardPermission(PERMISSION, PATH)
  if (guard.error) return guard.error
  if (!canEditCatalogs(guard.session)) return NOT_EDITOR
  const parsed = z.object({ catalog: catalogSchema, id: idSchema, active: z.boolean() }).safeParse(input)
  if (!parsed.success) return INVALID
  if (parsed.data.catalog === "workshops") {
    const denied = await workshopError(guard.session, { id: parsed.data.id })
    if (denied) return denied
  }
  const result = await setCatalogEntryActive({
    catalog: parsed.data.catalog,
    id: parsed.data.id,
    active: parsed.data.active,
    actor: { userId: guard.session.user.id, email: guard.session.user.email },
  })
  if (result.ok) revalidatePath(PATH)
  return result
}

/**
 * Edita un taller: nombre, faena y (sólo sin uso) tipo, en una sola acción y una sola transacción. `kind` omitido = el tipo no
 * cambia; `worksiteId` omitido = la faena no cambia; `null` = taller suelto.
 */
export async function updateWorkshopAction(
  input: { id: string; name: string; kind?: string; worksiteId?: string | null },
): Promise<MantActionResult<UpdateWorkshopResult>> {
  const guard = await guardPermission(PERMISSION, PATH)
  if (guard.error) return guard.error
  if (!canEditCatalogs(guard.session)) return NOT_EDITOR
  const parsed = z.object({
    id: idSchema, name: nameSchema, kind: kindSchema.optional(), worksiteId: worksiteIdSchema.optional(),
  }).safeParse(input)
  if (!parsed.success) return INVALID
  const denied = await workshopError(guard.session, { id: parsed.data.id, worksiteId: parsed.data.worksiteId })
  if (denied) return denied
  const result = await updateWorkshopEntry({
    id: parsed.data.id,
    name: parsed.data.name,
    kind: parsed.data.kind,
    worksiteId: parsed.data.worksiteId,
    actor: { userId: guard.session.user.id, email: guard.session.user.email },
  })
  if (result.ok) revalidatePath(PATH)
  return result
}
