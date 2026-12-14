/**
 * Borrador local de un formulario (OFF-2, D51): lo tecleado sobrevive a una recarga o a una señal caída, pero NO se envía
 * solo. Módulo puro, sin React, y que nunca lanza: con el almacenamiento bloqueado degrada a «no hay borrador».
 *
 * - Una clave por formulario: `chome:draft:${formKey}`. `local` (localStorage) para las pantallas con sesión, `session`
 *   (sessionStorage, muere con la pestaña) para las páginas públicas, donde no hay usuario.
 * - Cada borrador lleva a su dueño y su fecha. Al leer se borra lo vencido y lo de otra persona.
 * - Nunca guarda archivos, firmas ni tokens: sólo texto, números y booleanos, y se descartan los campos cuyo nombre lo delata.
 * - Cerrar sesión llama `clearAllLocalFormDrafts` (`use-sign-out`).
 */

export const LOCAL_FORM_DRAFT_PREFIX = "chome:draft:"
/** Pasado esto es trabajo abandonado, no un borrador. */
export const LOCAL_FORM_DRAFT_MAX_AGE_MS = 7 * 86_400_000

export type LocalDraftMode = "local" | "session"
export type LocalDraftValue = string | number | boolean | null | string[]
export type LocalDraftValues = Record<string, LocalDraftValue>

export interface LocalFormDraft {
  values: LocalDraftValues
  savedAt: string
  /** Id de envío (`useClientSubmissionId`) para que el reintento tras recargar sea el mismo registro. */
  submissionId?: string
}

interface Stored extends LocalFormDraft {
  v: 1
  userId: string | null
}

export interface LocalDraftScope {
  mode?: LocalDraftMode
  /** Dueño del borrador; `null` en las páginas públicas. */
  userId: string | null
  /** Vigencia propia al leer (el PPA público guarda 8 h, no 7 días). */
  maxAgeMs?: number
}

/** Nombres de campo que nunca se guardan: credenciales, firmas, tokens y claves. */
const FORBIDDEN_FIELD = /token|signature|firma|password|contrase|secret(?!ari)|clave|csrf|clientsubmissionid/i

function storageOf(mode: LocalDraftMode = "local"): Storage | null {
  try {
    return mode === "session" ? sessionStorage : localStorage
  } catch {
    return null
  }
}

export const localFormDraftKey = (formKey: string) => `${LOCAL_FORM_DRAFT_PREFIX}${formKey}`

/** Deja sólo lo que se puede guardar: primitivos y listas de texto; sin archivos ni campos sensibles. */
export function sanitizeDraftValues(input: Record<string, unknown>): LocalDraftValues {
  const out: LocalDraftValues = {}
  for (const [name, value] of Object.entries(input)) {
    if (FORBIDDEN_FIELD.test(name)) continue
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") out[name] = value
    else if (Array.isArray(value) && value.every((item) => typeof item === "string")) out[name] = value as string[]
  }
  return out
}

/** El borrador vigente de esta persona, o `null`. Borra de paso el vencido, el ajeno y el ilegible. */
export function readLocalFormDraft(formKey: string, scope: LocalDraftScope, now: number = Date.now()): LocalFormDraft | null {
  const storage = storageOf(scope.mode)
  if (!storage) return null
  const key = localFormDraftKey(formKey)
  try {
    const raw = storage.getItem(key)
    if (raw === null) return null
    let parsed: Stored | null = null
    try {
      const candidate = JSON.parse(raw) as Partial<Stored> | null
      if (candidate && candidate.v === 1 && typeof candidate.savedAt === "string" && candidate.values && typeof candidate.values === "object") {
        parsed = candidate as Stored
      }
    } catch {}
    const savedAt = parsed ? Date.parse(parsed.savedAt) : NaN
    if (!parsed || Number.isNaN(savedAt) || now - savedAt > (scope.maxAgeMs ?? LOCAL_FORM_DRAFT_MAX_AGE_MS) || (parsed.userId ?? null) !== scope.userId) {
      storage.removeItem(key)
      return null
    }
    return { values: parsed.values, savedAt: parsed.savedAt, submissionId: parsed.submissionId }
  } catch {
    return null
  }
}

/** Guarda el borrador. `false` si no se pudo (cuota o almacenamiento bloqueado): la pantalla no debe prometer lo que no cumple. */
export function writeLocalFormDraft(
  formKey: string,
  scope: LocalDraftScope,
  values: Record<string, unknown>,
  submissionId?: string | null,
  now: number = Date.now(),
): boolean {
  const storage = storageOf(scope.mode)
  if (!storage) return false
  try {
    const stored: Stored = {
      v: 1,
      userId: scope.userId,
      savedAt: new Date(now).toISOString(),
      values: sanitizeDraftValues(values),
      ...(submissionId ? { submissionId } : {}),
    }
    storage.setItem(localFormDraftKey(formKey), JSON.stringify(stored))
    return true
  } catch {
    return false
  }
}

export function clearLocalFormDraft(formKey: string, mode?: LocalDraftMode): void {
  try {
    storageOf(mode)?.removeItem(localFormDraftKey(formKey))
  } catch {}
}

/** Cerrar sesión: borra todos los borradores de este equipo, de cualquier formulario y persona. Síncrono y sin lanzar. */
export function clearAllLocalFormDrafts(): void {
  for (const mode of ["local", "session"] as const) {
    try {
      const storage = storageOf(mode)
      if (!storage) continue
      const stale: string[] = []
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index)
        if (key !== null && key.startsWith(LOCAL_FORM_DRAFT_PREFIX)) stale.push(key)
      }
      for (const key of stale) storage.removeItem(key)
    } catch {}
  }
}
