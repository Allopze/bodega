"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { guardAnyPermission, guardPermission } from "@/lib/auth/can"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { parseZ } from "@/lib/actions/parse-z"
import { civilDate } from "@/lib/validation/dates"
import type { ExportActionResult } from "@/components/ui/export-button"
import { assignWorkOrdersSchema, createWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { actorFromSession, workOrderVehicleId } from "@/lib/services/mantencion/work-orders/action-support"
import { revalidateQueueOfWorkOrder } from "@/lib/services/mantencion/queue-revalidation"
import { createWorkOrder } from "@/lib/services/mantencion/work-orders/create"
import { assignWorkOrders, type AssignBatchResult } from "@/lib/services/mantencion/work-orders/transitions"
import { exportWorkOrders } from "@/lib/services/mantencion/work-orders/export"
import { WORK_ORDER_TABS, type WorkOrderListFilters } from "@/lib/services/mantencion/work-orders/query"
import type { ActionState } from "@/lib/validation/masters"
import { revalidateVehicleFicha } from "@/lib/routing/revalidate-vehicle-ficha"

/**
 * Acciones de la lista de órdenes de trabajo. Cada una pide su permiso en el
 * servidor (el botón de la página sólo lo refleja) y el servicio vuelve a
 * comprobar permiso y alcance de faena: aquí no se confía en la interfaz.
 *
 * `createWorkOrderAction` es para `useActionState` con el `<form>` del Sheet
 * «Nueva orden». El formulario envía un campo `payload` con el JSON del
 * `createWorkOrderSchema` (las dos listas de ítems no caben bien en FormData
 * plano). Devuelve `data.id` para navegar al detalle.
 */

const PATH = "/mantencion/ot"

export async function createWorkOrderAction(_prev: ActionState, formData: FormData): Promise<ActionState & { data?: { id: string; folio: string } }> {
  const guard = await guardAnyPermission(["mant:ot:create"], PATH)
  if (guard.error) return guard.error

  const raw = formData.get("payload")
  let payload: unknown
  try {
    payload = typeof raw === "string" ? JSON.parse(raw) : null
  } catch {
    payload = null
  }
  const parsed = parseZ(createWorkOrderSchema, payload)
  if (!parsed.ok) return parsed

  try {
    const result = await createWorkOrder(actorFromSession(guard.session), parsed.data)
    if (!result.ok) {
      return { ok: false, message: result.message, ...(result.field ? { fieldErrors: { [result.field]: [result.message] } } : {}) }
    }
    revalidatePath(PATH)
    revalidateVehicleFicha(parsed.data.vehicleId)
    // Una OT nueva es trabajo de la cola de alguien: por asignar para la jefatura, por ingresar si ya nace asignada.
    await revalidateQueueOfWorkOrder(result.value.id)
    return { ok: true, message: `Orden ${result.value.folio} creada.`, data: { id: result.value.id, folio: result.value.folio } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo crear la orden de trabajo. Inténtalo de nuevo.")
  }
}

export interface AssignWorkOrdersActionState {
  ok: boolean
  message?: string
  fieldErrors?: Record<string, string[]>
  /** Qué OT quedaron con el mecánico y cuáles no, con su motivo. `ok` es `true` si se asignó al menos una. */
  data?: AssignBatchResult
}

/**
 * «Asignar a…» en lote desde «Por asignar». El permiso grueso se pide aquí (`mant:ot:manage`, el mismo que «Asignar» en
 * la ficha) y el servicio vuelve a comprobar, OT por OT y bajo bloqueo, el permiso, el alcance de faena y la versión,
 * con la misma auditoría y el mismo aviso al mecánico que la asignación de a una.
 */
export async function assignWorkOrdersAction(input: unknown): Promise<AssignWorkOrdersActionState> {
  const guard = await guardPermission("mant:ot:manage", PATH)
  if (guard.error) return guard.error
  const parsed = parseZ(assignWorkOrdersSchema, input)
  if (!parsed.ok) return parsed
  try {
    const result = await assignWorkOrders(actorFromSession(guard.session), parsed.data)
    if (!result.ok) return { ok: false, message: result.message, ...(result.field ? { fieldErrors: { [result.field]: [result.message] } } : {}) }
    const { assigned, failed } = result.value
    if (assigned.length > 0) {
      revalidatePath(PATH)
      for (const { workOrderId } of assigned) {
        revalidatePath(`${PATH}/${workOrderId}`)
        const vehicleId = await workOrderVehicleId(workOrderId)
        if (vehicleId) revalidateVehicleFicha(vehicleId)
        // La OT pasa de la cola «por asignar» de la jefatura a la del mecánico.
        await revalidateQueueOfWorkOrder(workOrderId)
      }
    }
    const total = assigned.length + failed.length
    const message = failed.length === 0
      ? `${assigned.length === 1 ? "1 orden asignada" : `${assigned.length} órdenes asignadas`}.`
      : assigned.length === 0
        ? (new Set(failed.map((item) => item.message)).size === 1 ? failed[0]!.message : "No se asignó ninguna orden.")
        : `Se asignaron ${assigned.length} de ${total} órdenes.`
    return { ok: assigned.length > 0, message, data: result.value }
  } catch (error) {
    return actionErrorResult(error, "No se pudieron asignar las órdenes. Inténtalo de nuevo.")
  }
}

const exportFiltersSchema = z.object({
  tab: z.enum(WORK_ORDER_TABS),
  worksiteId: z.string().max(64).optional(),
  vehicleId: z.string().max(64).optional(),
  assignedToUserId: z.string().max(64).optional(),
  from: civilDate().optional(),
  to: civilDate().optional(),
  /** Día de cierre (`?cerradaDesde=&cerradaHasta=`): comparte `workOrdersWhere` con la lista. */
  closedFrom: civilDate().optional(),
  closedTo: civilDate().optional(),
  q: z.string().max(100).optional(),
  /** `?repuestos=pendientes`: el Excel comparte `workOrdersWhere` con la lista; sin este campo el esquema lo descartaría. */
  partsPending: z.boolean().optional(),
  /** Resultados de una búsqueda (SIM-OT-10): el Excel trae lo mismo que la lista, de todos los estados. */
  allStates: z.boolean().optional(),
})

/**
 * Excel con los mismos filtros de la lista. Mismo contrato que `ExportButton` (base64). Exportar exige además
 * `mant:export` (OT-12): ver OT no basta, como en el resto de los Excel de Mantención.
 */
export async function exportWorkOrdersAction(filters: Omit<WorkOrderListFilters, "page" | "pageSize">): Promise<ExportActionResult> {
  const guard = await guardAnyPermission(["mant:ot:view_worksite", "mant:ot:view_all", "mant:ot:execute"], PATH)
  if (guard.error) return guard.error
  const exportGuard = await guardPermission("mant:export", PATH)
  if (exportGuard.error) return exportGuard.error
  const parsed = exportFiltersSchema.safeParse(filters)
  if (!parsed.success) return { ok: false, message: "Los filtros de la exportación no son válidos." }
  try {
    return await exportWorkOrders({ session: guard.session, filters: parsed.data })
  } catch (error) {
    return actionErrorResult(error, "No se pudo generar el Excel. Inténtalo de nuevo.")
  }
}
