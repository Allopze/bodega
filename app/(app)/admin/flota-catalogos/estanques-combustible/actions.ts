"use server"

import { revalidatePath } from "next/cache"
import { eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { fuelStorageLocations } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { requirePermission as requireAuth } from "@/lib/auth/can"
import { canAccessWorksite } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import type { ActionState } from "@/lib/validation/masters"
import { revalidateFuel } from "@/lib/combustibles/revalidate"

const PATH = "/admin/flota-catalogos/estanques-combustible"
const OTHER_WORKSITE: ActionState = { ok: false, message: "Revisa los datos", fieldErrors: { worksiteId: ["No administras esa faena"] } }
const locationSchema = z.object({ worksiteId: z.string().min(1, "Selecciona una faena"), productId: z.string().min(1, "Selecciona un producto"), name: z.string().trim().min(2, "Indica un nombre").max(120), capacityLiters: z.coerce.number().positive("La capacidad debe ser mayor a cero").optional(), taeCardNumber: z.string().trim().max(60).nullish(), notes: z.string().trim().max(1000).optional() })
function data(formData: FormData) { const capacity = String(formData.get("capacityLiters") ?? "").trim(); return { worksiteId: String(formData.get("worksiteId") ?? ""), productId: String(formData.get("productId") ?? ""), name: String(formData.get("name") ?? ""), capacityLiters: capacity || undefined, taeCardNumber: String(formData.get("taeCardNumber") ?? "").trim() || null, notes: String(formData.get("notes") ?? "").trim() || undefined } }
export async function createFuelStorageLocationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session: Awaited<ReturnType<typeof requireAuth>>
  try { session = await requireAuth("admin:fleet_catalog") } catch { return { ok: false, message: "No tienes permisos para administrar estanques" } }
  const parsed = locationSchema.safeParse(data(formData))
  if (!parsed.success) return { ok: false, message: "Revisa los datos", fieldErrors: parsed.error.flatten().fieldErrors }
  if (!canAccessWorksite(session, parsed.data.worksiteId)) return OTHER_WORKSITE
  const id = `fuel-storage-${nanoid()}`
  try {
    await db.transaction(async (tx) => {
      await tx.insert(fuelStorageLocations).values({ id, ...parsed.data })
      await recordAudit({ userId: session.user.id, userEmail: session.user.email ?? undefined, action: "create", entityType: "fuel_storage_location", entityId: id, newState: parsed.data }, tx)
    })
    revalidatePath(PATH)
    revalidateFuel()
    return { ok: true, message: "Estanque creado", data: { id } }
  } catch {
    return { ok: false, message: "No se pudo crear: ya existe un estanque con ese nombre en la faena, o esa tarjeta TAE ya está asociada a otro estanque del mismo producto" }
  }
}

export async function updateFuelStorageLocationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session: Awaited<ReturnType<typeof requireAuth>>
  try { session = await requireAuth("admin:fleet_catalog") } catch { return { ok: false, message: "No tienes permisos para administrar estanques" } }
  const id = String(formData.get("id") ?? "")
  if (!id) return { ok: false, message: "ID requerido" }
  const parsed = locationSchema.safeParse(data(formData))
  if (!parsed.success) return { ok: false, message: "Revisa los datos", fieldErrors: parsed.error.flatten().fieldErrors }
  if (!canAccessWorksite(session, parsed.data.worksiteId)) return OTHER_WORKSITE
  const current = await db.query.fuelStorageLocations.findFirst({ where: eq(fuelStorageLocations.id, id) })
  if (!current || !canAccessWorksite(session, current.worksiteId)) return { ok: false, message: "Estanque no encontrado" }
  const next = { ...parsed.data, updatedAt: new Date().toISOString() }
  try {
    await db.transaction(async (tx) => {
      await tx.update(fuelStorageLocations).set(next).where(eq(fuelStorageLocations.id, id))
      await recordAudit({ userId: session.user.id, userEmail: session.user.email ?? undefined, action: "update", entityType: "fuel_storage_location", entityId: id, oldState: current, newState: next }, tx)
    })
    revalidatePath(PATH)
    revalidateFuel()
    return { ok: true, message: "Estanque actualizado" }
  } catch {
    return { ok: false, message: "No se pudo actualizar el estanque" }
  }
}

export async function setFuelStorageLocationStatusAction(id: string, isActive: boolean): Promise<ActionState> {
  let session: Awaited<ReturnType<typeof requireAuth>>
  try { session = await requireAuth("admin:fleet_catalog") } catch { return { ok: false, message: "No tienes permisos para administrar estanques" } }
  const current = await db.query.fuelStorageLocations.findFirst({ where: eq(fuelStorageLocations.id, id) })
  if (!current || !canAccessWorksite(session, current.worksiteId)) return { ok: false, message: "Estanque no encontrado" }
  try {
    await db.transaction(async (tx) => {
      await tx.update(fuelStorageLocations).set({ isActive, updatedAt: new Date().toISOString() }).where(eq(fuelStorageLocations.id, id))
      await recordAudit({ userId: session.user.id, userEmail: session.user.email ?? undefined, action: "update", entityType: "fuel_storage_location", entityId: id, oldState: { isActive: current.isActive }, newState: { isActive } }, tx)
    })
    revalidatePath(PATH)
    revalidateFuel()
    return { ok: true, message: isActive ? "Estanque activado" : "Estanque desactivado" }
  } catch {
    return { ok: false, message: "No se pudo actualizar el estado" }
  }
}
