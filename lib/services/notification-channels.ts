import { and, gt, inArray, isNull, max } from "drizzle-orm"
import { db } from "@/db"
import { mantDeviceCredentials } from "@/db/schema"
import type { MechanicAppState } from "@/lib/mantencion/app-connection"

/** Credencial de dispositivo VIGENTE de esas personas: ni revocada ni vencida. Una sola definición de «tiene la app conectada». */
function liveCredentialWhere(userIds: readonly string[]) {
  return and(
    inArray(mantDeviceCredentials.userId, [...userIds]),
    isNull(mantDeviceCredentials.revokedAt),
    gt(mantDeviceCredentials.expiresAt, new Date().toISOString()),
  )
}

/**
 * De `userIds`, quienes tienen la app del mecánico conectada: una credencial de
 * dispositivo vigente (no revocada ni vencida). A ellos el aviso les lleva a la app;
 * al resto, a la página de PC.
 */
export async function resolveAppConnections(userIds: readonly string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set()
  const rows = await db
    .selectDistinct({ userId: mantDeviceCredentials.userId })
    .from(mantDeviceCredentials)
    .where(liveCredentialWhere(userIds))
  return new Set(rows.map((row) => row.userId))
}

/**
 * Lo mismo que `resolveAppConnections` pero con CUÁNDO la usó (AV-7, F9): por cada persona de `userIds`, si tiene la app conectada
 * y la última sincronización de sus credenciales vigentes (`lastUsedAt`, que la sincronización refresca como mucho cada 10
 * minutos; `null` mientras no sincronice). Quien no tiene ninguna vigente queda `connected: false` y sin fecha: lo que importa
 * al asignar es si la orden le llega a la app hoy. Sale de la misma regla de vigencia, así que «conectada» nunca discrepa de a
 * dónde abre su aviso.
 */
export async function resolveAppStates(userIds: readonly string[]): Promise<Map<string, MechanicAppState>> {
  const states = new Map<string, MechanicAppState>(userIds.map((id) => [id, { connected: false, lastUsedAt: null }]))
  if (userIds.length === 0) return states
  const rows = await db
    .select({ userId: mantDeviceCredentials.userId, lastUsedAt: max(mantDeviceCredentials.lastUsedAt) })
    .from(mantDeviceCredentials)
    .where(liveCredentialWhere(userIds))
    .groupBy(mantDeviceCredentials.userId)
  for (const row of rows) states.set(row.userId, { connected: true, lastUsedAt: row.lastUsedAt ? new Date(row.lastUsedAt).toISOString() : null })
  return states
}
