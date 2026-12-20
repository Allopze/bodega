"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { can, requireAuth } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import {
  createContainer,
  deleteContainer,
  updateContainer,
  type ContainerAccess,
} from "@/lib/services/prevention-containers"

const PERMISSION = "admin:containers" as const
const BASE = "/admin/contenedores"

export interface ContainerActionState {
  ok: boolean
  message?: string
  data?: Record<string, unknown>
  /** Un error por campo, todos a la vez (D2): el formulario los pinta bajo cada campo. */
  fieldErrors?: Record<string, string[]>
}

/**
 * El catálogo se refleja en tres lugares: acá, en el selector de sujeto de una
 * inspección nueva y en el de "agregar sujeto" del PDTP. Revalidar sólo esta
 * ruta dejaría a los otros dos ofreciendo un padrón viejo.
 */
function revalidateContainerViews() {
  revalidatePath(BASE)
  revalidatePath("/prevencion/inspecciones")
  revalidatePath("/prevencion/inspecciones/programacion")
  revalidatePath("/prevencion/pdtp/[programId]/ejecucion/[executionId]", "page")
}

async function run(operation: (access: ContainerAccess) => Promise<unknown>): Promise<ContainerActionState> {
  let session
  try {
    session = await requireAuth()
    if (!can(session, PERMISSION)) return { ok: false, message: "Sin permisos" }
  }
  catch { return { ok: false, message: "Sin permisos" } }

  try {
    const result = await operation({
      userId: session.user.id,
      permissions: session.user.permissions,
      scope: serviceWorksiteScope(session),
    })
    revalidateContainerViews()
    return { ok: true, data: (result ?? undefined) as Record<string, unknown> | undefined }
  } catch (error) {
    const result = actionErrorResult(error, "No se pudo completar la operación.")
    // El código repetido es un error del campo Código, no un aviso suelto sobre el diálogo.
    if (!result.fieldErrors && result.message.startsWith("Ya existe un contenedor con el código")) {
      return { ...result, fieldErrors: { code: [result.message] } }
    }
    return result
  }
}

export async function createContainerAction(input: unknown): Promise<ContainerActionState> {
  return run((access) => createContainer(input, access))
}

export async function updateContainerAction(input: unknown): Promise<ContainerActionState> {
  return run((access) => updateContainer(input, access))
}

export async function deleteContainerAction(input: unknown): Promise<ContainerActionState> {
  return run((access) => deleteContainer(input, access))
}
