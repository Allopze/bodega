import { STORE, idbGet, idbGetAll, idbGetAllByIndex, idbPut, idbDelete } from "./db"
import { emit } from "./events"
import { deletePhotos } from "./photo-store"
import { draftKey, draftPhotoIds, normalizeDraft, type FlowDraft } from "./flow-types"
import { listQueue } from "./queue"

/**
 * Borradores: uno por cuenta y tipo de registro. Se guardan solos con un breve
 * debounce y se sueltan al firmar (misma transacción que entra a la cola) o al
 * descartar. Las fotos de un borrador sólo se borran al descartarlo, y nunca las
 * que un envío vivo (p. ej. un rechazado que se está corrigiendo) sigue usando.
 *
 * Orden que se garantiza al quitar o repetir una foto: primero el borrador guardado
 * deja de referenciarla, y sólo después se borra el blob (ver `releasePhoto`).
 */

interface StoredDraft {
  key: string
  userId: string
  kind: "P" | "C"
  updatedAt: string
  draft: FlowDraft
}

/**
 * Escrituras de borradores y liberaciones de fotos en fila: cada una ve el resultado
 * de la anterior. Así una liberación nunca mira el almacenamiento mientras un guardado
 * que todavía puede contener la foto se está escribiendo.
 */
let inLine: Promise<unknown> = Promise.resolve()
function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const run = inLine.then(task)
  inLine = run.catch(() => undefined)
  return run
}

/** Borradores programados o en escritura que todavía no están en el almacenamiento: sus fotos cuentan como usadas. */
const unsavedDrafts = new Set<FlowDraft>()

/**
 * Fotos que el mecánico quitó o repitió mientras un borrador (guardado o programado) todavía
 * las referenciaba. Se sueltan en cuanto se guarda un borrador que ya no las tiene.
 */
const deferredPhotos = new Set<string>()

export async function loadDraft(userId: string, kind: "P" | "C"): Promise<FlowDraft | null> {
  const stored = await idbGet<StoredDraft>(STORE.drafts, draftKey(userId, kind))
  return stored ? normalizeDraft(stored.draft) : null
}

/** Los borradores de una cuenta, el más reciente primero. */
export async function listDrafts(userId: string): Promise<FlowDraft[]> {
  const stored = await idbGetAllByIndex<StoredDraft>(STORE.drafts, "userId", userId)
  return stored.map((entry) => normalizeDraft(entry.draft)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** Fotos que los envíos en la cola todavía necesitan. */
async function queuedPhotoIds(): Promise<Set<string>> {
  return new Set((await listQueue()).flatMap((item) => (item.type === "record" ? item.photoIds : [])))
}

/** Las fotos de un borrador. Un borrador de un formato muy anterior, sin `photos`, no referencia ninguna. */
function photoIdsOf(draft: FlowDraft): string[] {
  return draft.photos ? draftPhotoIds(draft) : []
}

/** Fotos que un borrador guardado o todavía sin guardar (programado o en escritura) referencia. */
async function draftHeldPhotoIds(): Promise<Set<string>> {
  // Se toma la lista de pendientes antes de leer el almacenamiento: lo que se programe después es posterior a esta liberación.
  const pending = [...unsavedDrafts]
  const ids = new Set<string>()
  for (const draft of pending) for (const id of photoIdsOf(draft)) ids.add(id)
  for (const entry of await idbGetAll<StoredDraft>(STORE.drafts)) for (const id of photoIdsOf(normalizeDraft(entry.draft))) ids.add(id)
  return ids
}

/**
 * Borra las fotos quitadas que ya nada necesita: ni un borrador (guardado o pendiente) ni un envío.
 * Si el borrador no se pudo escribir, la foto se queda y se intenta en el siguiente guardado.
 */
async function settleDeferredPhotos(): Promise<void> {
  if (deferredPhotos.size === 0) return
  const held = new Set([...(await draftHeldPhotoIds()), ...(await queuedPhotoIds())])
  const ready = [...deferredPhotos].filter((id) => !held.has(id))
  if (ready.length === 0) return
  await deletePhotos(ready)
  for (const id of ready) deferredPhotos.delete(id)
}

/**
 * Guarda el borrador y, ya escrito sin las fotos que dejó, suelta las que el mecánico quitó.
 * Un fallo al guardar deja el borrador (y sus fotos) como estaban: no se borra nada.
 */
export async function saveDraft(draft: FlowDraft): Promise<void> {
  const stored: StoredDraft = { key: draftKey(draft.userId, draft.kind), userId: draft.userId, kind: draft.kind, updatedAt: draft.updatedAt, draft }
  await inOrder(async () => {
    await idbPut(STORE.drafts, stored)
    // Si la liberación falla, la foto queda pendiente y se vuelve a intentar en el siguiente guardado.
    await settleDeferredPhotos().catch(() => undefined)
  })
  emit("drafts")
}

/** Descarta el borrador y sus fotos (menos las que otro envío todavía usa). */
export async function discardDraft(draft: FlowDraft): Promise<void> {
  await inOrder(async () => {
    const inUse = await queuedPhotoIds()
    await idbDelete(STORE.drafts, draftKey(draft.userId, draft.kind))
    await deletePhotos(draftPhotoIds(draft).filter((id) => !inUse.has(id)))
    await settleDeferredPhotos().catch(() => undefined)
  })
  emit("drafts")
}

/**
 * Quita una foto que el mecánico repitió o quitó. Nunca se borra una foto que un envío
 * todavía necesita, ni una que un borrador guardado o pendiente de guardar aún referencia:
 * en ese caso queda pendiente y se suelta después, cuando ya nada la necesite (al guardar el
 * borrador sin ella, o al salir de la cola el envío que la retenía, por ejemplo al firmar la
 * corrección de un rechazado). Así el blob nunca desaparece antes de que algo deje de usarlo.
 */
export function releasePhoto(photoId: string): Promise<void> {
  return inOrder(async () => {
    if ((await queuedPhotoIds()).has(photoId) || (await draftHeldPhotoIds()).has(photoId)) {
      deferredPhotos.add(photoId)
      return
    }
    deferredPhotos.delete(photoId)
    await deletePhotos([photoId])
  })
}

/**
 * Suelta las fotos quitadas que ya nada necesita. La firma la llama después de encolar el registro:
 * las del registro quedan retenidas por la cola y no se tocan.
 */
export function releaseDeferredPhotos(): Promise<void> {
  return inOrder(async () => { await settleDeferredPhotos().catch(() => undefined) })
}

/** Espera a que terminen las escrituras de borradores ya pedidas. La firma la usa antes de sacar el borrador. */
export function waitForDraftWrites(): Promise<void> {
  return inOrder(async () => undefined)
}

/** Todas las fotos que un borrador o un envío todavía necesitan (para la limpieza de huérfanas). */
export async function referencedPhotoIds(userIds: readonly string[]): Promise<Set<string>> {
  const ids = new Set<string>()
  for (const userId of userIds) for (const draft of await listDrafts(userId)) for (const id of draftPhotoIds(draft)) ids.add(id)
  for (const item of await listQueue()) if (item.type === "record") for (const id of item.photoIds) ids.add(id)
  return ids
}

export interface DraftSaver {
  /** Programa el guardado; varios cambios seguidos se guardan una sola vez. */
  schedule(draft: FlowDraft): void
  /** Guarda ya lo pendiente (al salir de la app o cambiar de pantalla). */
  flush(): Promise<void>
  /** Descarta lo pendiente sin guardarlo. */
  cancel(): void
}

export function createDraftSaver(options: { delayMs?: number; onError: (error: unknown) => void }): DraftSaver {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: FlowDraft | null = null
  const write = async () => {
    const draft = pending
    pending = null
    timer = null
    if (!draft) return
    try { await saveDraft(draft) } catch (error) { options.onError(error) } finally { unsavedDrafts.delete(draft) }
  }
  return {
    schedule(draft) {
      // El pendiente que se reemplaza deja de contar; el nuevo cuenta desde ya: una foto que todavía lleva no se suelta antes de guardar.
      if (pending) unsavedDrafts.delete(pending)
      pending = draft
      unsavedDrafts.add(draft)
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { void write() }, options.delayMs ?? 400)
    },
    async flush() {
      if (timer) clearTimeout(timer)
      await write()
    },
    cancel() {
      if (timer) clearTimeout(timer)
      timer = null
      if (pending) unsavedDrafts.delete(pending)
      pending = null
    },
  }
}

/** Sólo para pruebas: olvida los pendientes y las fotos por soltar de una prueba anterior. */
export function resetDraftWritesForTests(): void {
  unsavedDrafts.clear()
  deferredPhotos.clear()
}
