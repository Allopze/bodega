"use client"

import * as React from "react"
import { CloudArrowUp, WifiSlash, QrCode, CircleNotch } from "@phosphor-icons/react"
import { toast } from "@/lib/toast"
import { countOf } from "@/lib/utils"
import {
  countPendingTaeSubmissions,
  countTaeQueue,
  clearTaeAccessConfig,
  clearTaeAccessToken,
  deleteTaeSubmission,
  getFailedTaeSubmissions,
  getPendingTaeSubmissions,
  getTaeAccessConfig,
  getTaeAccessToken,
  purgeSyncedTaeSubmissions,
  recoverStaleTaeSubmissions,
  registerTaeBackgroundSync,
  saveTaeAccessConfig,
  type QueuedTaeSubmission,
} from "@/lib/pwa/tae-offline-queue"
import { BigButton } from "@/components/combustibles/field-load/big-controls"
import { FieldLoadWizard, type ResumeRequest } from "@/components/combustibles/field-load/field-load-wizard"
import { TAE_REQUEST_TIMEOUT_MS } from "@/components/combustibles/field-load/request-timeout"
import type { FieldLoadConfig, SubmitOutcome } from "@/components/combustibles/field-load/types"
import { TaeOutbox } from "./tae-outbox"
import { createPublicEnqueuer, createPublicSubmitter, sendQueued, TaeSubmissionError } from "./tae-submitter"

/** Cada cuánto se reintenta sola la cola mientras el teléfono dice estar en línea. */
const RETRY_INTERVAL_MS = 45_000

/** Configuración guardada por una versión anterior: sin medios de suministro el formulario no abre. */
function normalizeCachedConfig(cached: FieldLoadConfig & Record<string, unknown>): FieldLoadConfig {
  return { ...cached, supplyMedia: cached.supplyMedia ?? [] }
}

/**
 * PWA pública de carga en terreno (enlace QR). Aquí vive lo propio del canal
 * público: el acceso guardado, la cola sin conexión y las cargas rechazadas; el
 * formulario por pasos es el mismo que usa el registro autenticado.
 */
export function TaeForm() {
  const [accessToken, setAccessToken] = React.useState<string | null>(null)
  const [config, setConfig] = React.useState<FieldLoadConfig | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [pendingCount, setPendingCount] = React.useState(0)
  const [pending, setPending] = React.useState<QueuedTaeSubmission[]>([])
  const [failed, setFailed] = React.useState<QueuedTaeSubmission[]>([])
  const [online, setOnline] = React.useState(true)
  const [syncing, setSyncing] = React.useState(false)
  const [resume, setResume] = React.useState<ResumeRequest | null>(null)
  const resumeIdRef = React.useRef<string | null>(null)
  const refreshQueue = React.useCallback(async () => {
    try {
      // Las rechazadas no se van solas: se muestran aparte y no entran en
      // «sin enviar» (auditoría 2026-11-05, 5.3).
      const [cola, pendingItems, failedItems] = await Promise.all([countTaeQueue(), getPendingTaeSubmissions(), getFailedTaeSubmissions()])
      setPendingCount(cola.pending + cola.syncing)
      setPending(pendingItems)
      setFailed(failedItems)
    } catch { /* sin cola (navegador sin IndexedDB) */ }
  }, [])
  React.useEffect(() => {
    setOnline(navigator.onLine)
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    addEventListener("online", goOnline)
    addEventListener("offline", goOffline)
    return () => { removeEventListener("online", goOnline); removeEventListener("offline", goOffline) }
  }, [])
  React.useEffect(() => {
    void recoverStaleTaeSubmissions().then(refreshQueue)
    void purgeSyncedTaeSubmissions()
  }, [refreshQueue])
  React.useEffect(() => {
    if (!("serviceWorker" in navigator)) return
    const refresh = () => { void refreshQueue() }
    navigator.serviceWorker.addEventListener("message", refresh)
    return () => navigator.serviceWorker.removeEventListener("message", refresh)
  }, [refreshQueue])
  React.useEffect(() => {
    const controller = new AbortController()
    let active = true
    void (async () => {
      const token = await getTaeAccessToken()
      if (!active) return
      if (!token) { setLoading(false); return }
      setAccessToken(token)
      /*
       * La configuración guardada se muestra de inmediato (UIUX-10): antes el
       * formulario esperaba la respuesta de `/api/tae/access` y con la señal
       * colgada la persona veía un círculo girando, sin campos ni botones, hasta
       * que el navegador cortaba la conexión. La validación sigue en segundo
       * plano con tiempo máximo y, si el servidor revoca el enlace, se cierra el
       * acceso y se avisa.
       */
      let cachedShown = false
      try {
        const cached = await getTaeAccessConfig<FieldLoadConfig & Record<string, unknown>>()
        if (!active) return
        if (cached) { setConfig(normalizeCachedConfig(cached)); setLoading(false); cachedShown = true }
      } catch { /* sin configuración guardada */ }

      let rejectedByServer = false
      try {
        const response = await fetch("/api/tae/access", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken: token }),
          signal: AbortSignal.timeout(TAE_REQUEST_TIMEOUT_MS),
        })
        if (!response.ok) {
          rejectedByServer = true
          throw new Error()
        }
        const body = await response.json() as { ok: boolean; data?: FieldLoadConfig }
        if (!body.ok || !body.data) {
          rejectedByServer = true
          throw new Error()
        }
        if (!active) return
        setConfig(body.data)
        await saveTaeAccessConfig(body.data as unknown as Record<string, unknown>)
      } catch {
        if (!active) return
        if (rejectedByServer) {
          await Promise.all([clearTaeAccessToken(), clearTaeAccessConfig()])
          setAccessToken(null)
          setConfig(null)
          toast.error("El acceso TAE guardado fue revocado o ya no está disponible. Escanea un QR vigente.")
          return
        }
        // Sin respuesta (sin señal o tiempo agotado) vale lo guardado: el envío
        // lo revalida. Si ya se mostró, repetir el aviso no aporta nada.
        if (!cachedShown) toast.warning("Usando la última configuración guardada. Se validará al sincronizar.")
      } finally { if (active) setLoading(false) }
      if (!active) return
      await refreshQueue()
      if (await countPendingTaeSubmissions()) void registerTaeBackgroundSync()
    })()
    return () => { active = false; controller.abort() }
  }, [refreshQueue])
  /*
   * Una sola pasada de la cola a la vez (revisión 2026-12-08). El intervalo de
   * 45 s, el evento `online` y «Enviar ahora» se pisaban, y con fotos y señal
   * débil una pasada dura más que el intervalo: la pasada vieja seguía con su
   * lista y volvía a subir la carga que la nueva ya estaba subiendo. No duplicaba
   * (el servidor es idempotente), pero gastaba los datos del teléfono.
   */
  const syncInFlightRef = React.useRef(false)
  const syncPending = React.useCallback(async () => {
    if (!accessToken || !navigator.onLine || syncInFlightRef.current) return
    syncInFlightRef.current = true
    setSyncing(true)
    try {
      const items = await getPendingTaeSubmissions()
      for (const item of items) {
        try {
          await sendQueued({ ...item, accessToken: item.accessToken || accessToken })
        } catch (error) {
          if (!(error instanceof TaeSubmissionError) || error.retryable) break
        }
      }
      await refreshQueue()
      await purgeSyncedTaeSubmissions()
    } finally {
      syncInFlightRef.current = false
      setSyncing(false)
    }
  }, [accessToken, refreshQueue])
  React.useEffect(() => { if (online) void syncPending() }, [online, syncPending])

  /*
   * Reintento propio cada 45 s mientras el teléfono dice estar en línea
   * (UIUX-88): el evento `online` no vuelve a dispararse si el servidor responde
   * 503 estando conectado, y la sincronización en segundo plano del service
   * worker no existe en Safari/iOS. Sin esto la cola quedaba quieta hasta
   * reabrir la app.
   */
  React.useEffect(() => {
    if (!online || !accessToken || pendingCount === 0) return
    const id = setInterval(() => { void syncPending() }, RETRY_INTERVAL_MS)
    return () => clearInterval(id)
  }, [online, accessToken, pendingCount, syncPending])
  const submitter = React.useMemo(
    () => accessToken ? createPublicSubmitter(accessToken, refreshQueue) : null,
    [accessToken, refreshQueue],
  )
  const enqueuer = React.useMemo(
    () => accessToken ? createPublicEnqueuer(accessToken, refreshQueue) : null,
    [accessToken, refreshQueue],
  )
  const identityTransport = React.useMemo(
    () => accessToken ? { url: "/api/tae/identity", body: (rut: string) => ({ accessToken, rut }) } : null,
    [accessToken],
  )
  function fixFailed(item: QueuedTaeSubmission) {
    resumeIdRef.current = item.id
    setResume({ nonce: `${item.id}:${Date.now()}`, payload: item.payload, evidence: item.evidence, message: item.lastError ?? "La plataforma rechazó esta carga.", field: item.lastErrorField })
  }
  /** Reintenta una carga concreta: si el servidor está caído, la franja general se detiene en la primera. */
  async function retryOne(item: QueuedTaeSubmission) {
    if (!accessToken || !online) return
    // Comparte la guarda de `syncPending`: con una pasada en vuelo, esta misma
    // carga subiría dos veces a la vez (no duplica, pero gasta los datos).
    if (syncInFlightRef.current) {
      toast.info("Ya se están enviando las cargas pendientes.")
      return
    }
    syncInFlightRef.current = true
    try {
      await sendQueued({ ...item, accessToken: item.accessToken || accessToken })
      toast.success("Carga enviada")
    } catch (error) {
      toast.error(error instanceof TaeSubmissionError ? error.message : "No se pudo enviar la carga. Se reintentará sola.")
    } finally {
      syncInFlightRef.current = false
    }
    await refreshQueue()
  }
  function handleOutcome(outcome: SubmitOutcome, resumed: boolean) {
    // La carga corregida ya salió (o quedó en cola): la rechazada original sobra.
    if (resumed && resumeIdRef.current && (outcome.kind === "sent" || outcome.kind === "queued")) {
      const id = resumeIdRef.current
      resumeIdRef.current = null
      void deleteTaeSubmission(id).then(refreshQueue)
    }
  }
  const discard = (id: string) => void deleteTaeSubmission(id).then(refreshQueue)

  if (loading) return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-3 px-4">
      {/* role="status" + texto: el `CircleNotch` solo no anunciaba nada y en
          pantalla era un círculo sin explicación (UIUX-10). */}
      <CircleNotch aria-hidden className="animate-spin text-[var(--color-primary)]" size={30} />
      <p role="status" className="text-base font-semibold text-[var(--color-text)]">Abriendo el formulario…</p>
    </main>
  )
  /*
  * Sin acceso configurado el formulario no se puede abrir, pero las cargas
   * rechazadas y sus fotos siguen en IndexedDB (auditoría 2026-11-05, 5.3). Antes
   * este `return` las ocultaba todas: la persona veía «Escanea el QR TAE» y
   * perdía la única pantalla desde la que podía corregirlas o descartarlas.
   * El outbox se muestra igual; sin acceso, corregir pide primero un QR vigente.
   */
  if (!config || !submitter) return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg items-center px-4">
      <div className="w-full">
        <div className="rounded-[var(--radius-2xl)] border border-(--color-border) bg-(--color-surface) p-6 text-center">
          <QrCode className="mx-auto text-[var(--color-primary)]" size={34} />
          <h1 className="mt-4 text-h2">Escanea el QR TAE</h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">Este dispositivo aún no tiene un acceso TAE configurado.</p>
          {pendingCount > 0 && (
            <p role="status" className="mt-3 text-sm text-[var(--color-warning-ink)]">
              Quedan {countOf(pendingCount, "carga")} en este dispositivo. No se pierden: se envían solas al recuperar señal o al volver a abrir el formulario con un acceso vigente.
            </p>
          )}
        </div>
        <div className="mt-5">
          <TaeOutbox
            pending={[]}
            failed={failed}
            onFix={() => toast.error("Escanea el QR TAE vigente para corregir y reenviar esta carga. Sus datos y fotos siguen guardados en este dispositivo.")}
            onDiscard={discard}
          />
        </div>
      </div>
    </main>
  )
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-6">
      <header className="mb-6 border-b border-(--color-rule) pb-4">
        <h1 className="text-xl font-semibold">Carga de combustible</h1>
        <p className="mt-1 text-base text-[var(--color-text-muted)]">{config.worksite.name}{config.loadingPoint ? ` · ${config.loadingPoint.name}` : ""}</p>
        <p className="mt-3 flex items-center gap-1.5 text-sm text-[var(--color-text-muted)]" aria-live="polite">{online ? <CloudArrowUp size={16} /> : <WifiSlash size={16} />}{online ? "Conectado" : "Sin conexión"}{pendingCount > 0 ? ` · ${countOf(pendingCount, "carga")} sin enviar` : ""}{failed.length > 0 ? ` · ${countOf(failed.length, "carga")} rechazada${failed.length === 1 ? "" : "s"}` : ""}</p>
      </header>

      {pendingCount > 0 ? (
        // Franja, no una línea de texto gris: la cola es trabajo que puede
        // perderse y antes sólo se adivinaba en el encabezado (UIUX-88).
        <section aria-labelledby="tae-pendientes-title" className="mb-5 space-y-3 rounded-[var(--radius-md)] border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 id="tae-pendientes-title" className="text-lg font-semibold text-[var(--color-warning-ink)]">
                {countOf(pendingCount, "carga")} sin enviar
              </h2>
              <p className="text-sm text-[var(--color-warning-ink)]">Están guardadas en este teléfono con sus fotos. Se envían solas al recuperar señal; también puedes empujarlas ahora.</p>
            </div>
            <BigButton type="button" variant="secondary" onClick={() => void syncPending()} disabled={syncing || !online}>
              {syncing ? <><CircleNotch size={22} className="animate-spin" aria-hidden="true" /> Enviando…</> : "Enviar ahora"}
            </BigButton>
          </div>
        </section>
      ) : null}

      <TaeOutbox
        pending={pending}
        failed={failed}
        onFix={fixFailed}
        onDiscard={discard}
        onRetry={(item) => void retryOne(item)}
      />

      <FieldLoadWizard
        config={config}
        scopeKey={`${config.worksite.id}:${config.loadingPoint?.id ?? "none"}`}
        submit={submitter}
        enqueue={enqueuer ?? undefined}
        identityTransport={identityTransport}
        resume={resume}
        onOutcome={handleOutcome}
      />
    </main>
  )
}
