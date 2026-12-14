import { and, gt, inArray, isNull } from "drizzle-orm"
import { db } from "@/db"
import { mantDeviceCredentials } from "@/db/schema"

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
    .where(and(
      inArray(mantDeviceCredentials.userId, [...userIds]),
      isNull(mantDeviceCredentials.revokedAt),
      gt(mantDeviceCredentials.expiresAt, new Date().toISOString()),
    ))
  return new Set(rows.map((row) => row.userId))
}
