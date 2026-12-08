"use client"

import type { TaeEvidenceKind } from "@/lib/validation/fuel-tae"

const DB_NAME = "tae-offline"
const DB_VERSION = 2
const SUBMISSIONS = "submissions"
const SETTINGS = "settings"

export interface QueuedTaeEvidence {
  kind: TaeEvidenceKind
  blob: Blob
  fileName: string
}

export interface QueuedTaeSubmission {
  id: string
  createdAt: string
  updatedAt: string
  accessToken: string
  worksiteId: string
  payload: Record<string, unknown>
  evidence: QueuedTaeEvidence[]
  status: "pending" | "syncing" | "synced" | "failed"
  attempts: number
  lastError?: string
  /** Campo del formulario que motivó el rechazo del servidor, para llevar al operador al paso que debe corregir. */
  lastErrorField?: string
  publicResultToken?: string
  syncedAt?: string
}

/** Retención de blobs ya sincronizados (decisión de Fase 0, 2026-07-12): 48 horas. */
export const SYNCED_RETENTION_MS = 48 * 60 * 60 * 1000

let connection: IDBDatabase | null = null

function openDb(): Promise<IDBDatabase> {
  if (connection) return Promise.resolve(connection)
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(SUBMISSIONS)) {
        const store = db.createObjectStore(SUBMISSIONS, { keyPath: "id" })
        store.createIndex("status", "status", { unique: false })
        store.createIndex("createdAt", "createdAt", { unique: false })
      }
      if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS)
    }
    request.onsuccess = () => {
      connection = request.result
      connection.onclose = () => { connection = null }
      connection.onversionchange = () => { connection?.close(); connection = null }
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  })
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function withStore<T>(name: string, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return requestValue(operation(db.transaction(name, mode).objectStore(name)))
}

export async function saveTaeAccessToken(accessToken: string) {
  await withStore(SETTINGS, "readwrite", (store) => store.put(accessToken, "accessToken"))
}

export async function getTaeAccessToken(): Promise<string | null> {
  return (await withStore(SETTINGS, "readonly", (store) => store.get("accessToken"))) ?? null
}

export async function clearTaeAccessToken() {
  await withStore(SETTINGS, "readwrite", (store) => store.delete("accessToken"))
}

export async function saveTaeAccessConfig(config: Record<string, unknown>) {
  await withStore(SETTINGS, "readwrite", (store) => store.put(config, "accessConfig"))
}

export async function clearTaeAccessConfig() {
  await withStore(SETTINGS, "readwrite", (store) => store.delete("accessConfig"))
}

export async function getTaeAccessConfig<T extends Record<string, unknown>>(): Promise<T | null> {
  return (await withStore(SETTINGS, "readonly", (store) => store.get("accessConfig"))) as T | null
}

export type TaeIdentityRole = "driver" | "supervisor"

export interface CachedTaeIdentity {
  id: string
  name: string
}

/** Identidad verificada por RUT, reutilizable sin red (Fase 0: el conductor completa el formulario). */
export async function saveTaeIdentity(scopeKey: string, role: TaeIdentityRole, identity: CachedTaeIdentity) {
  await withStore(SETTINGS, "readwrite", (store) => store.put(identity, `identity:${scopeKey}:${role}`))
}

export async function getTaeIdentity(scopeKey: string, role: TaeIdentityRole): Promise<CachedTaeIdentity | null> {
  return (await withStore(SETTINGS, "readonly", (store) => store.get(`identity:${scopeKey}:${role}`))) ?? null
}

/**
 * Borrador de la carga en curso. Se guarda en el mismo almacén de ajustes que el
 * acceso y las identidades, por faena y lugar de carga, para que cerrar el
 * navegador o perder la señal a mitad del formulario no obligue a empezar de
 * cero. Todo es "mejor esfuerzo": un navegador sin IndexedDB (modo privado)
 * simplemente no recuerda, y el formulario funciona igual.
 */
export interface TaeDraftPhoto {
  blob: Blob
  fileName: string
}

export async function saveTaeDraft(scopeKey: string, draft: Record<string, unknown>) {
  try { await withStore(SETTINGS, "readwrite", (store) => store.put(draft, `draft:${scopeKey}`)) } catch { /* sin borrador */ }
}

export async function getTaeDraft<T extends Record<string, unknown>>(scopeKey: string): Promise<T | null> {
  try { return ((await withStore(SETTINGS, "readonly", (store) => store.get(`draft:${scopeKey}`))) as T | undefined) ?? null } catch { return null }
}

export async function saveTaeDraftPhotos(scopeKey: string, photos: Partial<Record<TaeEvidenceKind, TaeDraftPhoto>>) {
  try { await withStore(SETTINGS, "readwrite", (store) => store.put(photos, `draft-photos:${scopeKey}`)) } catch { /* sin fotos guardadas */ }
}

export async function getTaeDraftPhotos(scopeKey: string): Promise<Partial<Record<TaeEvidenceKind, TaeDraftPhoto>>> {
  try { return ((await withStore(SETTINGS, "readonly", (store) => store.get(`draft-photos:${scopeKey}`))) as Partial<Record<TaeEvidenceKind, TaeDraftPhoto>> | undefined) ?? {} } catch { return {} }
}

export async function clearTaeDraft(scopeKey: string) {
  try {
    await withStore(SETTINGS, "readwrite", (store) => store.delete(`draft:${scopeKey}`))
    await withStore(SETTINGS, "readwrite", (store) => store.delete(`draft-photos:${scopeKey}`))
  } catch { /* nada que limpiar */ }
}

export async function getTaeSubmission(id: string): Promise<QueuedTaeSubmission | null> {
  return ((await withStore(SUBMISSIONS, "readonly", (store) => store.get(id))) as QueuedTaeSubmission | undefined) ?? null
}

export async function registerTaeBackgroundSync(): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false
  try {
    const registration = await navigator.serviceWorker.ready
    const sync = (registration as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync
    if (!sync) return false
    await sync.register("tae-sync")
    return true
  } catch {
    return false
  }
}

export async function enqueueTaeSubmission(accessToken: string, payload: Record<string, unknown>, evidence: QueuedTaeEvidence[]): Promise<QueuedTaeSubmission> {
  const now = new Date().toISOString()
  const item: QueuedTaeSubmission = {
    id: String(payload.clientSubmissionId),
    createdAt: now,
    updatedAt: now,
    accessToken,
    worksiteId: String(payload.worksiteId ?? ""),
    payload,
    evidence,
    status: "pending",
    attempts: 0,
  }
  await withStore(SUBMISSIONS, "readwrite", (store) => store.put(item))
  return item
}

export async function getPendingTaeSubmissions(): Promise<QueuedTaeSubmission[]> {
  const db = await openDb()
  const tx = db.transaction(SUBMISSIONS, "readonly")
  const items = await requestValue(tx.objectStore(SUBMISSIONS).index("status").getAll("pending"))
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function getFailedTaeSubmissions(): Promise<QueuedTaeSubmission[]> {
  const db = await openDb()
  const tx = db.transaction(SUBMISSIONS, "readonly")
  return requestValue(tx.objectStore(SUBMISSIONS).index("status").getAll("failed"))
}

/**
 * Estados que todavía representan trabajo de este dispositivo (auditoría
 * 2026-11-05, 5.3). `synced` es el único terminado: `pending` aún no salió,
 * `syncing` está en vuelo y `failed` el servidor lo rechazó y sigue en
 * IndexedDB esperando corrección. Antes sólo contaba `pending`, así que
 * «Finalizar en este dispositivo» se habilitaba con cargas rechazadas y les
 * borraba el acceso a sus fotos.
 */
export const UNFINISHED_TAE_STATUSES = ["pending", "syncing", "failed"] as const

export type UnfinishedTaeStatus = (typeof UNFINISHED_TAE_STATUSES)[number]

export function isUnfinishedTaeStatus(status: QueuedTaeSubmission["status"]): status is UnfinishedTaeStatus {
  return (UNFINISHED_TAE_STATUSES as readonly string[]).includes(status)
}

export interface TaeQueueCounts {
  /** Cargas que todavía viven en este dispositivo (pendientes + en vuelo + rechazadas). */
  total: number
  pending: number
  syncing: number
  /** Rechazadas por el servidor: no se van solas, hay que corregirlas o descartarlas. */
  failed: number
}

/** Cuántas cargas de cada estado no terminado hay en este dispositivo. */
export async function countTaeQueue(): Promise<TaeQueueCounts> {
  const db = await openDb()
  const tx = db.transaction(SUBMISSIONS, "readonly")
  const store = tx.objectStore(SUBMISSIONS)
  const [pending = 0, syncing = 0, failed = 0] = await Promise.all(
    UNFINISHED_TAE_STATUSES.map((status) => requestValue<number>(store.index("status").count(status))),
  )
  return { total: pending + syncing + failed, pending, syncing, failed }
}

/**
 * Cargas que impiden cerrar el acceso local del dispositivo. Incluye las
 * rechazadas: no se sincronizan solas y, si se borra el acceso, quedan sin
 * forma de volver al formulario que las corregiría.
 */
export async function countPendingTaeSubmissions(): Promise<number> {
  return (await countTaeQueue()).total
}

export async function updateTaeSubmission(id: string, patch: Partial<QueuedTaeSubmission>) {
  const db = await openDb()
  const tx = db.transaction(SUBMISSIONS, "readwrite")
  const store = tx.objectStore(SUBMISSIONS)
  const current = await requestValue(store.get(id)) as QueuedTaeSubmission | undefined
  if (!current) return
  await requestValue(store.put({ ...current, ...patch, updatedAt: new Date().toISOString() }))
}

/**
 * Recupera envíos que quedaron en `syncing` cuando el navegador se cerró.
 *
 * El plazo supera el tope de un envío con fotos (`taeSubmitTimeoutMs`, 10 min
 * con señal débil): con 5 min, abrir otra pestaña durante una subida larga
 * devolvía a `pending` una carga que seguía viajando y se subía en paralelo.
 */
export async function recoverStaleTaeSubmissions(now = Date.now(), staleMs = 11 * 60 * 1000): Promise<number> {
  const db = await openDb()
  const tx = db.transaction(SUBMISSIONS, "readwrite")
  const store = tx.objectStore(SUBMISSIONS)
  const syncing = await requestValue(store.index("status").getAll("syncing")) as QueuedTaeSubmission[]
  const stale = syncing.filter((item) => {
    const updatedAt = new Date(item.updatedAt ?? item.createdAt).getTime()
    return !Number.isFinite(updatedAt) || now - updatedAt >= staleMs
  })
  await Promise.all(stale.map((item) => requestValue(store.put({
    ...item,
    status: "pending",
    updatedAt: new Date(now).toISOString(),
    lastError: "Sincronización interrumpida; se reintentará.",
  }))))
  return stale.length
}

export async function deleteTaeSubmission(id: string) {
  await withStore(SUBMISSIONS, "readwrite", (store) => store.delete(id))
}

/**
 * Borra las cargas ya sincronizadas (con sus fotos) cuando llevan más de 48h
 * confirmadas por el servidor. Nunca toca pendientes/en curso — solo
 * "synced" con `syncedAt` vencido. Se llama de forma oportunista (al abrir
 * el formulario y tras cada sincronización exitosa), no en un timer.
 */
export async function purgeSyncedTaeSubmissions(now = Date.now()): Promise<number> {
  const db = await openDb()
  const tx = db.transaction(SUBMISSIONS, "readwrite")
  const store = tx.objectStore(SUBMISSIONS)
  const synced = await requestValue(store.index("status").getAll("synced")) as QueuedTaeSubmission[]
  const stale = synced.filter((item) => item.syncedAt && now - new Date(item.syncedAt).getTime() > SYNCED_RETENTION_MS)
  await Promise.all(stale.map((item) => requestValue(store.delete(item.id))))
  return stale.length
}
