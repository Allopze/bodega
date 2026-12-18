"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import { assertInspectionOperationEnabled, type InspectionAccess } from "@/lib/services/prevention-inspections"
import { discardIntakePage, registerIntakePage } from "@/lib/services/prevention-inspections/paper-intake"
import type { RegisterIntakePageInput } from "@/lib/services/prevention-inspections/paper-intake-types"
import type { ActionState } from "@/lib/validation/prevention"

const QUEUE = "/mantencion/reportes-turno"

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): InspectionAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

/** La cola y la revisión se vuelven a leer, y también las bandejas de Inspecciones y Mantención que cuentan estos reportes. */
function revalidateQueue() {
  revalidateOperationalViews([QUEUE, "/prevencion/inspecciones", "/mantencion/panel"])
  revalidatePath(`${QUEUE}/[pageId]`, "page")
}

const text = z.string().max(4000).nullable()
const shortText = z.string().max(200).nullable()
const meter = z.string().max(20).nullable()
/** Una persona de la lista (`w:` trabajador, `u:` cuenta): los nombres no se escriben, se eligen. */
const personKey = z.string().regex(/^[wu]:\S{1,80}$/, "Elige a la persona de la lista.").nullable()

const registerSchema = z.object({
  pageId: z.string().min(1),
  vehicleId: z.string().min(1, "Elige el equipo del reporte."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Indica la fecha del turno."),
  folio: shortText,
  turno: shortText,
  area: shortText,
  operadorEntrante: personKey,
  operadorSaliente: personKey,
  horometroInicio: meter,
  horometroTermino: meter,
  controlMantencion: z.record(z.string(), z.string().max(200)),
  marks: z.array(z.object({
    itemId: z.string().min(1).max(100),
    result: z.enum(["conforming", "non_conforming", "not_applicable"]),
    comment: text,
  })).max(100),
  observaciones: text,
  solucionado: text,
  closing: z.object({
    result: z.enum(["operativo", "operativo_con_observaciones", "fuera_de_servicio"]),
    restrictions: text,
    signatures: z.object({ entrante: z.boolean(), saliente: z.boolean(), supervisor: z.boolean() }),
    supervisor: personKey,
  }),
})

/**
 * Registra la página revisada como el Reporte de Equipos del equipo y el día. El servicio exige
 * `execute` e `ingest`, valida contra la plantilla aprobada y deja la página pendiente si algo falla.
 * Devuelve la ejecución creada o completada y la siguiente página pendiente para «Registrar y siguiente».
 */
export async function registerIntakePageAction(input: RegisterIntakePageInput): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:ingest")
  if (guard.error) return guard.error
  try {
    await assertInspectionOperationEnabled()
    const parsed = registerSchema.parse(input)
    const result = await registerIntakePage(parsed, accessFromSession(guard.session))
    revalidateQueue()
    return { ok: true, data: { ...result } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo registrar el reporte.")
  }
}

const discardSchema = z.object({
  pageId: z.string().min(1),
  reason: z.string().trim().min(1, "Indica el motivo.").max(300),
})

export async function discardIntakePageAction(input: { pageId: string; reason: string }): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:ingest")
  if (guard.error) return guard.error
  try {
    await assertInspectionOperationEnabled()
    const parsed = discardSchema.parse(input)
    const result = await discardIntakePage(parsed, accessFromSession(guard.session))
    revalidateQueue()
    return { ok: true, data: { nextPendingPageId: result.nextPendingPageId } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo descartar la página.")
  }
}
