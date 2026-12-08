"use client"

import * as React from "react"
import {
  clearTaeDraft,
  getTaeDraft,
  getTaeDraftPhotos,
  saveTaeDraft,
  saveTaeDraftPhotos,
  type TaeDraftPhoto,
} from "@/lib/pwa/tae-offline-queue"
import type { TaeEvidenceKind } from "@/lib/validation/fuel-tae"
import type { FieldDraftIdentity, FieldLoadDraft, FieldLoadPhotos, FieldLoadStep } from "./types"

interface StoredDraft extends Record<string, unknown> {
  draft: FieldLoadDraft
  step: FieldLoadStep
  /** Ausente en los borradores guardados antes de la revisión 2026-12-08 (M4). */
  identity?: FieldDraftIdentity
}

function nullableId(value: unknown): string | null {
  return typeof value === "string" && value ? value : null
}

/** El borrador viene de IndexedDB: lo que no tenga la forma esperada se trata como «sin verificación». */
function storedIdentity(value: unknown): FieldDraftIdentity | undefined {
  if (typeof value !== "object" || value === null) return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.loadAlias !== "string" || !raw.loadAlias) return undefined
  return { loadAlias: raw.loadAlias, driverWorkerId: nullableId(raw.driverWorkerId), supervisorWorkerId: nullableId(raw.supervisorWorkerId) }
}

/**
 * Persiste la carga en curso (campos y fotos) en el dispositivo y la restaura al
 * volver. Todo es opcional: sin `scopeKey` o sin IndexedDB no hace nada.
 */
export function useFieldDraft({
  scopeKey,
  draft,
  step,
  photos,
  identity,
  enabled,
  onRestore,
}: {
  scopeKey: string | null
  draft: FieldLoadDraft
  step: FieldLoadStep
  photos: FieldLoadPhotos
  /**
   * Alias de la carga y personas verificadas por RUT. Va en el borrador para que
   * recargar la página no obligue a verificar de nuevo, cosa que sin señal no se
   * puede (revisión 2026-12-08, M4).
   */
  identity?: FieldDraftIdentity
  /** Se activa cuando el formulario ya se restauró o se descartó: evita pisar el borrador guardado con el vacío inicial. */
  enabled: boolean
  /** Devuelve `false` si el borrador ya no corresponde (p. ej. el equipo dejó de existir). */
  onRestore: (restored: { draft: FieldLoadDraft; step: FieldLoadStep; photos: FieldLoadPhotos; identity?: FieldDraftIdentity }) => boolean
}) {
  const restoreRef = React.useRef(onRestore)
  React.useEffect(() => { restoreRef.current = onRestore })
  const [restored, setRestored] = React.useState(false)
  const [ready, setReady] = React.useState(false)

  React.useEffect(() => {
    if (!scopeKey) { setReady(true); return }
    let active = true
    void (async () => {
      const stored = await getTaeDraft<StoredDraft>(scopeKey)
      if (!active) return
      if (stored?.draft?.vehicleId) {
        const storedPhotos = await getTaeDraftPhotos(scopeKey)
        const files: FieldLoadPhotos = {}
        for (const [kind, photo] of Object.entries(storedPhotos) as Array<[TaeEvidenceKind, TaeDraftPhoto]>) {
          if (photo?.blob) files[kind] = new File([photo.blob], photo.fileName, { type: photo.blob.type })
        }
        if (!active) return
        if (restoreRef.current({ draft: stored.draft, step: stored.step ?? "vehicle", photos: files, identity: storedIdentity(stored.identity) })) setRestored(true)
      }
      setReady(true)
    })()
    return () => { active = false }
  }, [scopeKey])

  // El guardado diferido que está esperando su turno, para que `discard` pueda cancelarlo.
  const pendingSaveRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  // Por valor y no por objeto: quien llama arma `identity` en cada pintado.
  const loadAlias = identity?.loadAlias
  const driverWorkerId = identity?.driverWorkerId ?? null
  const supervisorWorkerId = identity?.supervisorWorkerId ?? null

  React.useEffect(() => {
    if (!scopeKey || !ready || !enabled) return
    const timer = setTimeout(() => {
      pendingSaveRef.current = null
      void saveTaeDraft(scopeKey, loadAlias ? { draft, step, identity: { loadAlias, driverWorkerId, supervisorWorkerId } } : { draft, step })
    }, 400)
    pendingSaveRef.current = timer
    return () => {
      clearTimeout(timer)
      if (pendingSaveRef.current === timer) pendingSaveRef.current = null
    }
  }, [scopeKey, ready, enabled, draft, step, loadAlias, driverWorkerId, supervisorWorkerId])

  React.useEffect(() => {
    if (!scopeKey || !ready || !enabled) return
    const stored: Partial<Record<TaeEvidenceKind, TaeDraftPhoto>> = {}
    for (const [kind, file] of Object.entries(photos) as Array<[TaeEvidenceKind, File | undefined]>) {
      if (file) stored[kind] = { blob: file, fileName: file.name }
    }
    void saveTaeDraftPhotos(scopeKey, stored)
  }, [scopeKey, ready, enabled, photos])

  const discard = React.useCallback(() => {
    setRestored(false)
    // Con un envío rápido el guardado diferido de la carga que se acaba de mandar todavía no corrió: si se deja,
    // llega después del borrado y la devuelve como «carga a medias» al abrir el formulario otra vez (y se puede enviar dos veces).
    if (pendingSaveRef.current) {
      clearTimeout(pendingSaveRef.current)
      pendingSaveRef.current = null
    }
    if (scopeKey) void clearTaeDraft(scopeKey)
  }, [scopeKey])

  return { restored, discard, ready }
}
