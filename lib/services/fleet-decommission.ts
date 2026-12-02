/**
 * Baja y reactivación de un equipo de la flota (2026-12-02).
 *
 * «Dado de baja» es terminal en el uso normal: el equipo deja de recibir OT y programación preventiva
 * (por `is_active = false`, que ya leen la programación, las OT y los pedidos), pero conserva su historial.
 * Se guarda como estado `baja` más `is_active = false`, la misma definición de baja que usa Mantención
 * (`retireEquipment`). El motivo, la fecha y quien la hizo quedan en el intervalo operacional abierto
 * (`reason`, `started_at`, `changed_by`), sin columnas nuevas.
 *
 * La reactivación es excepcional: sólo la autoriza el permiso `flota:reactivate` (administrador) y vuelve
 * como `operativo`. Las dos operaciones validan en el servidor; las acciones sólo añaden el permiso y el alcance.
 */
import { and, eq, inArray, isNull } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { fuelVehicleOperationalIntervals, fuelVehicles, mantWorkOrders } from "@/db/schema"
import { OT_OPEN_STATUSES } from "@/lib/mantencion/work-order-states"
import { setVehicleOperationalStatus } from "@/lib/services/fleet-operational-status"
import { recordFleetActivation } from "@/lib/services/mantencion/equipment/status"
import { chileDayStartInstant, formatDate, todayInChile } from "@/lib/utils"
import { isValidReason, reasonRequiredMessage } from "@/lib/validation/reason-thresholds"

export interface DecommissionActor {
  userId: string
  email?: string | null
}

/** Qué faenas puede tocar quien actúa (`canAccessWorksite` de la sesión). */
export interface DecommissionScope {
  canAccess: (worksiteId: string) => boolean
}

/** Forma de `OperationResult.fieldErrors`: el campo y sus mensajes. */
export type DecommissionFieldErrors = Record<string, string[]>

export type DecommissionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: DecommissionFieldErrors }

const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Fecha civil real (`YYYY-MM-DD`): rechaza el 30 de febrero, que una comparación de texto dejaría pasar. */
export function isRealPlainDate(value: string): boolean {
  if (!PLAIN_DATE.test(value)) return false
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === value
}

function fail(message: string, fieldErrors?: DecommissionFieldErrors): DecommissionResult {
  return fieldErrors ? { ok: false, message, fieldErrors } : { ok: false, message }
}

function validateReason(reason: string): string[] | undefined {
  return isValidReason(reason) ? undefined : [reasonRequiredMessage("el motivo")]
}

/** Lo que el servicio de baja no deja pasar: motivo corto, fecha inválida o futura. */
export function validateDecommissionInput(input: { reason: string; effectiveOn: string }, now: Date = new Date()): DecommissionFieldErrors | null {
  const fieldErrors: DecommissionFieldErrors = {}
  const reason = validateReason(input.reason)
  if (reason) fieldErrors.reason = reason
  if (!isRealPlainDate(input.effectiveOn)) fieldErrors.effectiveOn = ["Indica la fecha de la baja"]
  else if (input.effectiveOn > todayInChile(now)) fieldErrors.effectiveOn = ["La fecha de la baja no puede ser posterior a hoy"]
  return Object.keys(fieldErrors).length > 0 ? fieldErrors : null
}

/** ¿El equipo está dado de baja? Lo usan las guardas de las OT (creación) antes de escribir nada. */
export async function isVehicleDecommissioned(tx: Tx, vehicleId: string): Promise<boolean> {
  const [row] = await tx.select({ status: fuelVehicles.operationalStatus }).from(fuelVehicles).where(eq(fuelVehicles.id, vehicleId)).limit(1)
  return row?.status === "baja"
}

/**
 * Da de baja un equipo. Exige: motivo, fecha civil no futura, el equipo no dado de baja ya, ninguna OT abierta y
 * una fecha posterior al inicio del estado vigente. Quien llama comprueba el permiso (`flota:decommission`).
 */
export async function decommissionVehicle(
  actor: DecommissionActor,
  input: { vehicleId: string; reason: string; effectiveOn: string },
  scope: DecommissionScope,
  now: Date = new Date(),
): Promise<DecommissionResult> {
  const fieldErrors = validateDecommissionInput(input, now)
  if (fieldErrors) return fail("Revisa los datos de la baja", fieldErrors)
  const reason = input.reason.trim()
  const today = todayInChile(now)

  return db.transaction(async (tx) => {
    const [vehicle] = await tx.select({
      code: fuelVehicles.code,
      worksiteId: fuelVehicles.worksiteId,
      operationalStatus: fuelVehicles.operationalStatus,
    }).from(fuelVehicles).where(eq(fuelVehicles.id, input.vehicleId)).limit(1).for("update")
    if (!vehicle) return fail("Ese equipo ya no existe. Recarga la página.")
    if (!scope.canAccess(vehicle.worksiteId)) return fail("No puedes dar de baja equipos de esta faena.")
    if (vehicle.operationalStatus === "baja") return fail("El equipo ya está dado de baja.")

    const [openOrder] = await tx.select({ folio: mantWorkOrders.folio })
      .from(mantWorkOrders)
      .where(and(eq(mantWorkOrders.vehicleId, input.vehicleId), inArray(mantWorkOrders.status, [...OT_OPEN_STATUSES])))
      .limit(1)
    if (openOrder) return fail(`El equipo tiene una orden de trabajo abierta (${openOrder.folio}): ciérrala o anúlala antes de dar de baja el equipo.`)

    const [open] = await tx.select({ startedAt: fuelVehicleOperationalIntervals.startedAt })
      .from(fuelVehicleOperationalIntervals)
      .where(and(eq(fuelVehicleOperationalIntervals.vehicleId, input.vehicleId), isNull(fuelVehicleOperationalIntervals.endedAt)))
      .limit(1)
    // Hoy, la baja queda en el instante actual; una fecha pasada, al comienzo de ese día en Chile.
    const at = input.effectiveOn === today ? now.toISOString() : chileDayStartInstant(input.effectiveOn)
    if (open && Date.parse(at) <= Date.parse(open.startedAt)) {
      return fail(`La fecha de la baja debe ser posterior al inicio del estado actual (${formatDate(open.startedAt)}).`, {
        effectiveOn: ["La fecha de la baja es anterior al estado actual del equipo"],
      })
    }

    await setVehicleOperationalStatus(tx, {
      vehicleId: input.vehicleId,
      status: "baja",
      reason,
      actorUserId: actor.userId,
      actorEmail: actor.email ?? null,
      at,
      auditState: { isActive: false, effectiveOn: input.effectiveOn },
    })
    await tx.update(fuelVehicles).set({ isActive: false, updatedAt: at }).where(eq(fuelVehicles.id, input.vehicleId))
    await recordFleetActivation(tx, actor, input.vehicleId, false, reason)
    return { ok: true, message: `${vehicle.code ?? "El equipo"} quedó dado de baja desde ${formatDate(at)}.` }
  })
}

/**
 * Reactivación excepcional de un equipo dado de baja: vuelve como `operativo`, con motivo. Quien llama exige
 * `flota:reactivate`.
 */
export async function reactivateVehicle(
  actor: DecommissionActor,
  input: { vehicleId: string; reason: string },
  scope: DecommissionScope,
  now: Date = new Date(),
): Promise<DecommissionResult> {
  const reasonErrors = validateReason(input.reason)
  if (reasonErrors) return fail("Explica el motivo de la reactivación", { reason: reasonErrors })
  const reason = input.reason.trim()

  return db.transaction(async (tx) => {
    const [vehicle] = await tx.select({
      code: fuelVehicles.code,
      worksiteId: fuelVehicles.worksiteId,
      operationalStatus: fuelVehicles.operationalStatus,
    }).from(fuelVehicles).where(eq(fuelVehicles.id, input.vehicleId)).limit(1).for("update")
    if (!vehicle) return fail("Ese equipo ya no existe. Recarga la página.")
    if (!scope.canAccess(vehicle.worksiteId)) return fail("No puedes reactivar equipos de esta faena.")
    if (vehicle.operationalStatus !== "baja") return fail("El equipo no está dado de baja.")

    const [open] = await tx.select({ startedAt: fuelVehicleOperationalIntervals.startedAt })
      .from(fuelVehicleOperationalIntervals)
      .where(and(eq(fuelVehicleOperationalIntervals.vehicleId, input.vehicleId), isNull(fuelVehicleOperationalIntervals.endedAt)))
      .limit(1)
    // El intervalo de la baja nunca queda posterior a «ahora»; aun así, el cierre debe ser estrictamente posterior a su inicio.
    const floor = open ? Date.parse(open.startedAt) + 1 : 0
    const at = new Date(Math.max(now.getTime(), floor)).toISOString()

    await setVehicleOperationalStatus(tx, {
      vehicleId: input.vehicleId,
      status: "operativo",
      reason: `Reactivado: ${reason}`,
      actorUserId: actor.userId,
      actorEmail: actor.email ?? null,
      at,
      auditState: { isActive: true },
    })
    await tx.update(fuelVehicles).set({ isActive: true, updatedAt: at }).where(eq(fuelVehicles.id, input.vehicleId))
    await recordFleetActivation(tx, actor, input.vehicleId, true, reason)
    return { ok: true, message: `${vehicle.code ?? "El equipo"} volvió a estar operativo.` }
  })
}
