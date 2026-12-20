"use server"

import { revalidatePath } from "next/cache"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { roles } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { requirePermission } from "@/lib/auth/can"
import type { ActionState } from "@/lib/validation/masters"
import { roleSlug } from "@/lib/auth/role-identifier"
import {
  assertPermissionsExist,
  createRoleWithPermissions,
  RoleIdentifierInUseError,
  updateRoleWithPermissions,
  type RoleInput,
} from "@/lib/services/admin-roles"

const REVALIDATE = "/admin/roles"

function parseIds(raw: FormDataEntryValue | null): string[] {
  if (typeof raw !== "string" || !raw.trim()) return []
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
}

export async function saveRoleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:roles")
  } catch {
    return { ok: false, message: "Sin permisos" }
  }

  const id = (formData.get("id") as string | null)?.trim() || undefined
  const rawName = (formData.get("name") as string | null)?.trim() ?? ""
  const label = (formData.get("label") as string | null)?.trim() ?? ""
  const description = (formData.get("description") as string | null)?.trim() || undefined
  const isGlobal = formData.get("isGlobal") === "on"
  const permissionIds = parseIds(formData.get("permissionIds"))

  // La etiqueta es lo que la persona escribe; el identificador se deriva de ella
  // si no se tocó. Se juzgan los dos campos a la vez, cada error bajo el suyo.
  const name = rawName || label
  const fieldErrors: Record<string, string[]> = {}
  if (!label) fieldErrors.label = ["Completa este campo"]
  else if (label.length > 80) fieldErrors.label = ["Máximo 80 caracteres"]
  if (name && !roleSlug(name)) {
    fieldErrors[rawName ? "name" : "label"] = ["Usa al menos una letra o un número"]
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors }

  const input: RoleInput = { id, name, label, description, isGlobal, permissionIds }

  try {
    await assertPermissionsExist(permissionIds)
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }

  try {
    if (id) {
      // Protected roles cannot be renamed into another protected slug's space; the service
      // enforces keeping at least one permission for administrador.
      const [current] = await db.select().from(roles).where(eq(roles.id, id)).limit(1)
      if (!current) return { ok: false, message: "Rol no encontrado" }

      const updated = await updateRoleWithPermissions(id, input, {
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
      })

      await recordAudit({
        userId: session.user.id,
        userEmail: session.user.email ?? undefined,
        action: "update",
        entityType: "role",
        entityId: id,
        entityCode: updated.name,
        newState: { label: updated.label, isGlobal: updated.isGlobal, permissionIds: updated.permissionIds },
      })

      revalidatePath(REVALIDATE)
      return { ok: true, message: `Rol ${updated.label} actualizado`, data: { id } }
    }

    const created = await createRoleWithPermissions(input, {
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
    })

    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "create",
      entityType: "role",
      entityId: created.id,
      entityCode: created.name,
      newState: { label: created.label, isGlobal: created.isGlobal, permissionIds: created.permissionIds },
    })

    revalidatePath(REVALIDATE)
    return { ok: true, message: `Rol ${created.label} creado`, data: { id: created.id } }
  } catch (err) {
    // D4: el identificador de un rol en uso no cambia; el motivo va bajo su campo.
    if (err instanceof RoleIdentifierInUseError) return { ok: false, fieldErrors: { name: [err.message] } }
    return { ok: false, message: (err as Error).message }
  }
}
