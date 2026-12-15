import { createHash, randomBytes } from "node:crypto"
import { and, desc, eq, exists, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { mantDeviceCredentials, users, worksiteUsers, worksites } from "@/db/schema"
import { isUniqueViolation } from "@/lib/action-error"
import { recordAudit } from "@/lib/audit"
import { getUserRbacById } from "@/lib/auth/rbac"
import { nanoid } from "@/lib/id"
import { deleteMantAppPushForDevice } from "@/lib/services/push-subscriptions"
import type { MantActionResult } from "./result"

/**
 * Credencial de dispositivo de la app del mecánico (decisión D8 del plan).
 *
 * Se emite con la SESIÓN de la plataforma (`POST /api/mantencion/dispositivo`)
 * y es lo único que acepta `/api/mantencion/sync/*`: así la cola de una tablet
 * compartida se envía con la credencial de su autor aunque el navegador tenga
 * abierta la sesión de otra persona o ésta haya expirado. En la base sólo vive
 * el SHA-256 del token; el token en claro existe una vez, en la respuesta que
 * lo emite (y nunca va a la bitácora ni a los logs).
 */

/** Vigencia de una credencial (§9). */
export const DEVICE_CREDENTIAL_DAYS = 30
/**
 * Renovación deslizante (M11): a una credencial viva a la que le quedan menos de estos días se le suma la vigencia completa
 * cuando el teléfono, con señal, lo pide (`renewDeviceCredential`). Es la misma ventana con que la app renueva sola con sesión
 * (`RENEW_BEFORE_MS` del cliente); quien usa la app al menos una vez cada ~23 días no la vuelve a ver vencer.
 */
export const DEVICE_RENEW_WINDOW_DAYS = 7
/** `lastUsedAt` se refresca como mucho cada 10 minutos: la sync golpea seguido y no hay que escribir en cada llamada. */
const LAST_USED_REFRESH_MS = 10 * 60 * 1000

export type DeviceCredentialStatus = "vigente" | "vencida" | "revocada"

export interface DeviceCredentialRow {
  id: string
  userId: string
  userName: string
  userEmail: string
  deviceId: string
  label: string | null
  createdAt: string
  expiresAt: string
  lastUsedAt: string | null
  revokedAt: string | null
  status: DeviceCredentialStatus
  /**
   * Faenas de la persona que quien mira puede ver (`listDeviceCredentials` con `actor`): dice de qué faena es
   * cada teléfono sin mostrar las de otras faenas. Ausente cuando la fila no vino de esa consulta.
   */
  worksiteNames?: string[]
}

export function hashDeviceToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

/**
 * Quien administra dispositivos. El alcance sale de la sesión: `mant:devices:manage`
 * por sí solo no abre las credenciales de otra faena.
 */
export interface DeviceCredentialActor {
  userId: string
  isGlobal: boolean
  viewAll: boolean
  worksiteIds: readonly string[]
}

/** `null` = todas las faenas. */
function deviceWorksiteScope(actor: DeviceCredentialActor): string[] | null {
  return actor.isGlobal || actor.viewAll ? null : [...actor.worksiteIds]
}

/** «Ese dispositivo no es de tu faena.» — el mismo texto para lista y revocación. */
export const DEVICE_OUT_OF_SCOPE = "Ese dispositivo no es de tu faena."

/** Índice parcial que deja una sola credencial viva por (usuario, dispositivo). */
const LIVE_UNIQUE = "mant_device_credentials_live_unique"

/** ¿El dueño de la credencial comparte alguna faena con quien administra? */
async function ownerSharesWorksite(client: Pick<Tx, "select">, actor: DeviceCredentialActor, ownerId: string): Promise<boolean> {
  if (actor.isGlobal || actor.viewAll) return true
  const scope = deviceWorksiteScope(actor)
  if (!scope || scope.length === 0) return false
  const rows = await client
    .select({ worksiteId: worksiteUsers.worksiteId })
    .from(worksiteUsers)
    .where(and(eq(worksiteUsers.userId, ownerId), inArray(worksiteUsers.worksiteId, scope)))
    .limit(1)
  return rows.length > 0
}

/**
 * Alcance de un llamador que no lo pasó. Las acciones siempre lo pasan; esto
 * cubre a los llamadores históricos (pruebas, scripts) sin dejar la revocación
 * abierta: el RBAC se relee de la base, igual que en la sincronización.
 */
async function actorFromRbac(userId: string): Promise<DeviceCredentialActor | null> {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) return null
  return {
    userId: rbac.id,
    isGlobal: rbac.isGlobal,
    viewAll: rbac.permissions.includes("mant:records:view_all"),
    worksiteIds: rbac.worksiteIds,
  }
}

/** La jefatura revocó un dispositivo de esta persona después de que empezó su sesión web. */
export class DeviceReissueBlockedError extends Error {
  constructor() {
    super("Tu acceso a la app en este dispositivo fue revocado. Cierra sesión y vuelve a entrar con tu contraseña para conectarlo de nuevo.")
    this.name = "DeviceReissueBlockedError"
  }
}

/**
 * Emite una credencial nueva para (usuario, dispositivo) y revoca la vigente
 * anterior en la MISMA transacción: el índice parcial único deja a lo más una
 * viva por par, así que revocar primero es obligatorio, no cortesía.
 */
export async function issueDeviceCredential(input: {
  userId: string
  deviceId: string
  label?: string | null
  actorEmail?: string | null
  /**
   * Inicio (ms) de la sesión web que pide la credencial. Si alguien de jefatura
   * revocó un dispositivo de esta persona DESPUÉS de ese instante, no se emite:
   * revocar no servía, porque la app volvía a pedir una credencial con la
   * misma sesión (una tablet robada conserva la cookie). Se exige iniciar
   * sesión de nuevo, con contraseña. `undefined` (llamadores sin sesión, como
   * las pruebas) no aplica el bloqueo. Auditoría 2026-11-11.
   */
  sessionIssuedAt?: number
}): Promise<{ token: string; expiresAt: string; credentialId: string }> {
  const token = randomBytes(32).toString("base64url")
  const now = new Date()
  const expiresAt = new Date(now.getTime() + DEVICE_CREDENTIAL_DAYS * 86_400_000).toISOString()
  const label = input.label?.trim() ? input.label.trim().slice(0, 120) : null

  // Dos emisiones simultáneas del mismo par chocaban al confirmar el índice
  // parcial y respondían 500 en un endpoint cuyo contrato es «emitir/reemplazar».
  const run = async (): Promise<string> => {
    const credentialId = nanoid()
    await db.transaction(async (tx) => {
      // Serializa por (usuario, dispositivo): la segunda transacción ve la fila de la primera.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${input.userId}:${input.deviceId}`}))`)
      if (input.sessionIssuedAt !== undefined) {
        // Cualquier dispositivo, no sólo éste: borrar los datos de la app genera otro `deviceId`.
        const [blocked] = await tx.select({ id: mantDeviceCredentials.id }).from(mantDeviceCredentials).where(and(
          eq(mantDeviceCredentials.userId, input.userId),
          isNotNull(mantDeviceCredentials.revokedBy),
          gt(mantDeviceCredentials.revokedAt, new Date(input.sessionIssuedAt).toISOString()),
        )).limit(1)
        if (blocked) throw new DeviceReissueBlockedError()
      }
      const replaced = await tx
        .update(mantDeviceCredentials)
        .set({ revokedAt: now.toISOString(), revokedBy: null })
        .where(and(
          eq(mantDeviceCredentials.userId, input.userId),
          eq(mantDeviceCredentials.deviceId, input.deviceId),
          isNull(mantDeviceCredentials.revokedAt),
        ))
        .returning({ id: mantDeviceCredentials.id })
      await tx.insert(mantDeviceCredentials).values({
        id: credentialId,
        userId: input.userId,
        deviceId: input.deviceId,
        tokenHash: hashDeviceToken(token),
        label,
        createdAt: now.toISOString(),
        expiresAt,
      })
      await recordAudit({
        userId: input.userId,
        userEmail: input.actorEmail ?? undefined,
        action: "create",
        entityType: "mant_device_credential",
        entityId: credentialId,
        entityCode: input.deviceId,
        newState: { deviceId: input.deviceId, label, expiresAt, replacedCredentialIds: replaced.map((row) => row.id) },
      }, tx)
    })
    return credentialId
  }

  let credentialId: string
  try {
    credentialId = await run()
  } catch (error) {
    // Red de seguridad fuera de este proceso: si el INSERT chocó con una fila viva
    // confirmada por otro nodo, el reintento la revoca y deja exactamente una viva.
    if (!isUniqueViolation(error, LIVE_UNIQUE)) throw error
    credentialId = await run()
  }

  return { token, expiresAt, credentialId }
}

/**
 * Renueva sola (M11) una credencial VIVA a la que le quedan menos de `DEVICE_RENEW_WINDOW_DAYS`: `expires_at` pasa a ahora + 30 días,
 * con el mismo token (el teléfono sólo guarda la fecha nueva). Una revocada o vencida NUNCA se renueva (`null`: el llamador contesta
 * «entra de nuevo»); revocar sigue mandando porque la fila se bloquea igual que en `revokeDeviceCredential` y la decisión se toma con
 * lo que ya está confirmado. Fuera de la ventana no escribe nada y devuelve la fecha vigente (el teléfono puede resincronizar la suya).
 * `createdAt` no cambia: restablecer la contraseña sigue invalidando las anteriores (AUTH-003). Cada renovación queda en la bitácora.
 */
export async function renewDeviceCredential(
  credentialId: string,
  options: { actorEmail?: string | null; now?: number } = {},
): Promise<{ expiresAt: string; renewed: boolean } | null> {
  const now = options.now ?? Date.now()
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: mantDeviceCredentials.id,
        userId: mantDeviceCredentials.userId,
        deviceId: mantDeviceCredentials.deviceId,
        expiresAt: mantDeviceCredentials.expiresAt,
        revokedAt: mantDeviceCredentials.revokedAt,
      })
      .from(mantDeviceCredentials)
      .where(eq(mantDeviceCredentials.id, credentialId))
      .for("update")
      .limit(1)
    if (!row || row.revokedAt) return null
    const current = Date.parse(row.expiresAt)
    if (!Number.isFinite(current) || current <= now) return null
    if (current - now >= DEVICE_RENEW_WINDOW_DAYS * 86_400_000) return { expiresAt: new Date(current).toISOString(), renewed: false }

    const expiresAt = new Date(now + DEVICE_CREDENTIAL_DAYS * 86_400_000).toISOString()
    await tx.update(mantDeviceCredentials).set({ expiresAt }).where(eq(mantDeviceCredentials.id, row.id))
    await recordAudit({
      userId: row.userId,
      userEmail: options.actorEmail ?? undefined,
      action: "update",
      entityType: "mant_device_credential",
      entityId: row.id,
      entityCode: row.deviceId,
      oldState: { expiresAt: new Date(current).toISOString() },
      newState: { expiresAt },
      reason: "Renovación automática al sincronizar con señal",
    }, tx)
    return { expiresAt, renewed: true }
  })
}

/**
 * Por qué no vale una credencial que `authenticateDeviceToken` ya rechazó. `revoked`: jefatura la desconectó
 * (`revokedBy` lleva a quien lo hizo). `expired`: venció, o la reemplazó otra emisión del mismo teléfono (entrar de
 * nuevo). `unknown`: un token que no existe. Sólo elige el aviso que ve el teléfono; no escribe nada.
 */
export async function deviceCredentialRejection(token: string): Promise<"revoked" | "expired" | "unknown"> {
  if (!token || token.length > 200) return "unknown"
  const [row] = await db
    .select({ revokedAt: mantDeviceCredentials.revokedAt, revokedBy: mantDeviceCredentials.revokedBy, expiresAt: mantDeviceCredentials.expiresAt })
    .from(mantDeviceCredentials)
    .where(eq(mantDeviceCredentials.tokenHash, hashDeviceToken(token)))
    .limit(1)
  if (!row) return "unknown"
  if (row.revokedAt) return row.revokedBy ? "revoked" : "expired"
  return Date.parse(row.expiresAt) <= Date.now() ? "expired" : "unknown"
}

/**
 * `null` si el token no existe, venció o fue revocado: el llamador no distingue
 * entre los tres (a la app le toca lo mismo: entrar de nuevo).
 */
export async function authenticateDeviceToken(
  token: string,
): Promise<{ credentialId: string; userId: string; deviceId: string; createdAt: string } | null> {
  if (!token || token.length > 200) return null
  const [row] = await db
    .select({
      id: mantDeviceCredentials.id,
      userId: mantDeviceCredentials.userId,
      deviceId: mantDeviceCredentials.deviceId,
      createdAt: mantDeviceCredentials.createdAt,
      lastUsedAt: mantDeviceCredentials.lastUsedAt,
    })
    .from(mantDeviceCredentials)
    .where(and(
      eq(mantDeviceCredentials.tokenHash, hashDeviceToken(token)),
      isNull(mantDeviceCredentials.revokedAt),
      sql`${mantDeviceCredentials.expiresAt} > now()`,
    ))
    .limit(1)
  if (!row) return null

  const stale = !row.lastUsedAt || Date.now() - Date.parse(row.lastUsedAt) > LAST_USED_REFRESH_MS
  if (stale) {
    // Una falla de este refresco no debe tumbar una sincronización válida.
    await db.update(mantDeviceCredentials)
      .set({ lastUsedAt: new Date().toISOString() })
      .where(eq(mantDeviceCredentials.id, row.id))
      .catch(() => undefined)
  }
  return { credentialId: row.id, userId: row.userId, deviceId: row.deviceId, createdAt: row.createdAt }
}

/**
 * Como `authenticateDeviceToken` (mismo filtro de hash, revocación y vencimiento)
 * pero SIN efectos: no refresca `lastUsedAt`. Lo usa el aviso de estado de las
 * apps del teléfono (`/api/pwa/aviso`), que sólo quiere saber de quién es la
 * credencial y no debe contar como «uso» en la pantalla de dispositivos.
 */
export async function findDeviceCredentialOwner(
  token: string,
): Promise<{ userId: string; deviceId: string; createdAt: string } | null> {
  if (!token || token.length > 200) return null
  const [row] = await db
    .select({
      userId: mantDeviceCredentials.userId,
      deviceId: mantDeviceCredentials.deviceId,
      createdAt: mantDeviceCredentials.createdAt,
    })
    .from(mantDeviceCredentials)
    .where(and(
      eq(mantDeviceCredentials.tokenHash, hashDeviceToken(token)),
      isNull(mantDeviceCredentials.revokedAt),
      sql`${mantDeviceCredentials.expiresAt} > now()`,
    ))
    .limit(1)
  return row ?? null
}

/**
 * Lista para la pantalla de dispositivos de jefatura (la más reciente primero).
 * Con `actor`, sólo salen las credenciales de personas que comparten alguna de
 * sus faenas: los correos de otras faenas no se listan. El filtro va en SQL
 * (`exists`), así que un usuario con varias faenas no se duplica.
 */
export async function listDeviceCredentials(filter?: {
  userId?: string
  actor?: DeviceCredentialActor
}): Promise<DeviceCredentialRow[]> {
  const scope = filter?.actor ? deviceWorksiteScope(filter.actor) : null
  const rows = await db
    .select({
      id: mantDeviceCredentials.id,
      userId: mantDeviceCredentials.userId,
      userName: users.name,
      userEmail: users.email,
      deviceId: mantDeviceCredentials.deviceId,
      label: mantDeviceCredentials.label,
      createdAt: mantDeviceCredentials.createdAt,
      expiresAt: mantDeviceCredentials.expiresAt,
      lastUsedAt: mantDeviceCredentials.lastUsedAt,
      revokedAt: mantDeviceCredentials.revokedAt,
    })
    .from(mantDeviceCredentials)
    .innerJoin(users, eq(users.id, mantDeviceCredentials.userId))
    .where(and(
      filter?.userId ? eq(mantDeviceCredentials.userId, filter.userId) : undefined,
      scope
        ? exists(
          db.select({ one: sql`1` }).from(worksiteUsers).where(and(
            eq(worksiteUsers.userId, mantDeviceCredentials.userId),
            inArray(worksiteUsers.worksiteId, scope),
          )),
        )
        : undefined,
    ))
    .orderBy(desc(mantDeviceCredentials.createdAt))
  // Las faenas de cada persona, sólo las que quien mira alcanza: el dato de «de qué faena es» no abre otras.
  const userIds = [...new Set(rows.map((row) => row.userId))]
  const worksiteRows = userIds.length === 0 || (scope && scope.length === 0)
    ? []
    : await db
      .select({ userId: worksiteUsers.userId, name: worksites.name })
      .from(worksiteUsers)
      .innerJoin(worksites, eq(worksites.id, worksiteUsers.worksiteId))
      .where(and(
        inArray(worksiteUsers.userId, userIds),
        scope ? inArray(worksiteUsers.worksiteId, scope) : undefined,
      ))
      .orderBy(worksites.name)
  const namesByUser = new Map<string, string[]>()
  for (const row of worksiteRows) namesByUser.set(row.userId, [...(namesByUser.get(row.userId) ?? []), row.name])
  const now = Date.now()
  return rows.map((row) => ({
    ...row,
    status: row.revokedAt ? "revocada" : Date.parse(row.expiresAt) <= now ? "vencida" : "vigente",
    worksiteNames: namesByUser.get(row.userId) ?? [],
  }))
}

/**
 * Revoca una credencial. NO verifica el permiso `mant:devices:manage`: lo hace
 * quien llama (la server action de jefatura). Sí verifica el ALCAZANCE: sólo se
 * revoca el dispositivo de alguien que comparta faena con quien revoca (o de
 * cualquiera, si es global o ve todas las faenas). Así una jefatura delegada no
 * deja sin sincronizar a la planta entera.
 */
export async function revokeDeviceCredential(input: {
  credentialId: string
  actorUserId: string
  actorEmail?: string | null
  actor?: DeviceCredentialActor
}): Promise<MantActionResult> {
  const actor = input.actor ?? await actorFromRbac(input.actorUserId)
  if (!actor) return { ok: false, message: "No se pudo verificar tu alcance: recarga la página e inténtalo de nuevo." }

  return db.transaction(async (tx): Promise<MantActionResult> => {
    // Se bloquea la credencial: dos revocaciones simultáneas no auditan dos veces.
    const [credential] = await tx
      .select({
        id: mantDeviceCredentials.id,
        userId: mantDeviceCredentials.userId,
        deviceId: mantDeviceCredentials.deviceId,
        revokedAt: mantDeviceCredentials.revokedAt,
      })
      .from(mantDeviceCredentials)
      .where(eq(mantDeviceCredentials.id, input.credentialId))
      .for("update")
      .limit(1)
    // Mismo mensaje para «no existe» y «ya estaba revocada»: no se confirma el id.
    if (!credential || credential.revokedAt) return { ok: false, message: "Esa credencial no existe o ya estaba revocada." }
    if (!(await ownerSharesWorksite(tx, actor, credential.userId))) return { ok: false, message: DEVICE_OUT_OF_SCOPE }

    const now = new Date().toISOString()
    await tx.update(mantDeviceCredentials)
      .set({ revokedAt: now, revokedBy: input.actorUserId })
      .where(eq(mantDeviceCredentials.id, credential.id))
    // Una tablet robada conserva la cookie de la plataforma: revocar sólo la credencial de la app
    // la dejaba entrando por la web. Se cierran todas las sesiones de la persona (AUTH-003: el
    // callback JWT descarta las anteriores a `sessionsValidFrom`, y la sincronización también).
    await tx.update(users).set({ sessionsValidFrom: now, updatedAt: now }).where(eq(users.id, credential.userId))
    // Un teléfono desconectado deja de recibir avisos (web push): su suscripción muere con la credencial.
    await deleteMantAppPushForDevice(tx, credential.userId, credential.deviceId)
    await recordAudit({
      userId: input.actorUserId,
      userEmail: input.actorEmail ?? undefined,
      action: "status_change",
      entityType: "mant_device_credential",
      entityId: credential.id,
      entityCode: credential.deviceId,
      oldState: { status: "vigente", userId: credential.userId },
      newState: { status: "revocada", userId: credential.userId },
    }, tx)
    return { ok: true, message: "Dispositivo desconectado. También se cerraron sus sesiones en la plataforma: tendrá que entrar de nuevo con su contraseña en todos sus equipos." }
  })
}
