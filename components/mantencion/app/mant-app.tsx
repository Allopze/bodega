"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { MANT_SIN_OT_MESSAGE, type CorrectionSeed } from "@/lib/mantencion/contracts"
import { openApp, type BootstrapResult } from "@/lib/mantencion/client/bootstrap"
import { loadStoredCatalog, refreshCatalog } from "@/lib/mantencion/client/catalog-sync"
import { discardDraft, listDrafts } from "@/lib/mantencion/client/drafts"
import { equipmentLabel } from "@/lib/mantencion/client/fleet-view"
import { draftHasContent, newDraft, type FlowDraft } from "@/lib/mantencion/client/flow-types"
import { setMeta } from "@/lib/mantencion/client/meta"
import { dropMissingPhotos, draftFromRejected, draftFromSeed } from "@/lib/mantencion/client/flow-record"
import { discardRejectedRecord, queueStats } from "@/lib/mantencion/client/queue"
import { isOnline } from "@/lib/mantencion/client/signal"
import { signOutToMantLogin } from "@/lib/mantencion/client/session"
import type { DeviceAccount, QueueRecordItem, StoredCatalog } from "@/lib/mantencion/client/types"
import { plural } from "@/lib/mantencion/format"
import { AppActionsProvider, AppDataProvider, TOAST_MS, type AppActions } from "./app-context"
import { AppUpdater } from "./app-updater"
import { Broken, Loading, NeedSignal, NoPermission, Revoked, SlowPlatform } from "./boot-screens"
import { ChoiceDialog, ConfirmDialog, CONTENT_ID, MODALS_ID } from "./dialog"
import { DoneScreen } from "./done-screen"
import { FlowScreen } from "./flow-screen"
import { HomeScreen } from "./home-screen"
import { PinSetup } from "./pin-setup"
import { useCorrectionLink } from "./use-correction-link"
import { useDeviceData } from "./use-device-data"
import { useMantRuntime } from "./use-mant-runtime"

type Screen = { name: "home" } | { name: "flow"; draft: FlowDraft } | { name: "done"; itemId: string }
type Boot = { status: "loading" } | { status: "ready"; result: BootstrapResult } | { status: "error"; message: string }

/** Un solo arranque por carga de la página (el modo estricto de React monta dos veces). */
let bootOnce: Promise<BootstrapResult> | null = null

/** Sólo para pruebas: olvida el arranque en memoria para simular abrir la app de nuevo. */
export function resetBootForTests(): void {
  bootOnce = null
}

interface SignOutAsk { pending: number; after?: () => Promise<void> }

/** Cuánto se espera el catálogo al abrir un `?corregir=` de un registro que el teléfono aún no sabe anulado (ver el efecto del enlace). */
const CORRECTION_REFRESH_MS = 6_000

/**
 * El destino de una corrección `?corregir=`. La OT (`ot=`, o la del registro anulado) sólo se conserva con un equipo: si el
 * enlace no trae `equipo`, el equipo sale de la OT en el catálogo. Si ni así aparece, la corrección abre sin OT, como antes. El
 * `ot=` viene de la URL: el servidor vuelve a validar que la OT sea del mismo equipo y del alcance al firmar (checkWorkOrderLink).
 */
export function correctionTarget(
  orders: readonly { id: string; vehicleId: string }[],
  vehicleId: string | null,
  workOrderId: string | null,
): { vehicleId: string | null; workOrderId: string | null } {
  const order = workOrderId ? orders.find((entry) => entry.id === workOrderId) ?? null : null
  const resolvedVehicle = vehicleId ?? order?.vehicleId ?? null
  return { vehicleId: resolvedVehicle, workOrderId: workOrderId && resolvedVehicle ? workOrderId : null }
}

export interface MantAppProps {
  /** `issuedAt`: hora (ms) de emisión de la sesión de la plataforma (`sessionIssuedAt`); distingue un ingreso nuevo de una recarga (APP-1). */
  sessionUser: { id: string; name: string; email: string; issuedAt?: number }
  appVersion: string
  /** ISO de cuando el servidor armó esta página. */
  renderedAt: string
  /** Quien abrió la sesión ya pide sus vacaciones en Chome: la hoja de la cuenta lo lleva a `/mi`. */
  myHr?: boolean
}

export function MantApp({ sessionUser, appVersion, renderedAt, myHr = false }: MantAppProps) {
  const [boot, setBoot] = useState<Boot>({ status: "loading" })
  const [activeUserId, setActiveUserId] = useState<string | null>(null)
  const [pinSetupDone, setPinSetupDone] = useState(false)
  const [screen, setScreen] = useState<Screen>({ name: "home" })
  const [message, setMessage] = useState<string | null>(null)
  const [signOutAsk, setSignOutAsk] = useState<SignOutAsk | null>(null)
  /** `?corregir=` sin tipo ni registro en el teléfono: se pregunta si era preventiva o correctiva (UI-APP-8). */
  const [chooseKind, setChooseKind] = useState<{ recordId: string; vehicleId: string | null; workOrderId: string | null } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handledLink = useRef(false)
  const { link, clear: clearLink } = useCorrectionLink()

  useEffect(() => {
    let cancelled = false
    // Frescura del HTML con el reloj del servidor, no el del teléfono (ver `lib/mantencion/client/freshness.ts`).
    bootOnce ??= openApp({ sessionUser, renderedAt })
    bootOnce.then((result) => {
      if (cancelled) return
      setBoot({ status: "ready", result })
      setActiveUserId(result.activeUserId)
    }).catch((cause: unknown) => {
      bootOnce = null
      if (!cancelled) setBoot({ status: "error", message: cause instanceof Error ? cause.message : "Intenta de nuevo." })
    })
    return () => { cancelled = true }
    // El arranque depende de lo que trajo esta carga de la página, no de cambios posteriores.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const ready = boot.status === "ready" && activeUserId !== null && (boot.result.pinSetupFor === null || pinSetupDone)
  const myHrUserId = myHr ? sessionUser.id : null
  const base = useMemo(() => (boot.status === "ready" ? { deviceId: boot.result.deviceId, appVersion, myHrUserId } : null), [boot, appVersion, myHrUserId])
  const { data, readError } = useDeviceData(activeUserId, base)
  const runtime = useMantRuntime(activeUserId, ready)
  const [draftAsk, setDraftAsk] = useState<{ kind: "P" | "C"; vehicleId: string | null; patch: Partial<FlowDraft>; preset: FlowDraft | null; existing: FlowDraft } | null>(null)

  // Actualización automática (ver `AppUpdater`): sólo desde el inicio y sin hojas ni diálogos abiertos. Lo que se escribe en un
  // registro o en una hoja no está guardado en ninguna parte; la cola y los borradores sí (IndexedDB).
  //  - `screen.name !== "home"`: un registro a medias (`flow`) o la pantalla de «Registro guardado» (`done`).
  //  - Los diálogos de este componente (`draftAsk`, `signOutAsk`, `chooseKind`). Las hojas y diálogos de las demás pantallas
  //    los cuenta `AppUpdater` con `hasOpenModal()`, sin que este componente tenga que saber cuáles hay.
  const updateBlocked = screen.name !== "home" || draftAsk !== null || signOutAsk !== null || chooseKind !== null

  const toast = useCallback((text: string) => {
    setMessage(text)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setMessage(null), TOAST_MS)
  }, [])
  /** Un toque cierra el aviso antes de tiempo. */
  const dismissToast = useCallback(() => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setMessage(null)
  }, [])
  const actions = useMemo<AppActions>(() => ({ syncNow: runtime.syncNow, refreshCatalog: runtime.refresh, toast }), [runtime.syncNow, runtime.refresh, toast])

  const openFlow = useCallback((kind: "P" | "C", vehicleId: string | null, patch: Partial<FlowDraft>, preset: FlowDraft | null) => {
    if (!data) return
    const row = vehicleId ? data.rows.find((entry) => entry.eq.id === vehicleId) : undefined
    setScreen({ name: "flow", draft: preset ?? { ...newDraft({ userId: data.account.userId, kind, vehicleId: row ? vehicleId : null, schedule: row?.schedule ?? null }), ...patch } })
  }, [data])

  /**
   * Puerta única de todo registro nuevo (inicio, OT, pantalla de éxito, «corregir y
   * reenviar» y `?corregir=`). Hay un solo borrador por cuenta y tipo: si ya existe uno
   * del mismo tipo CON contenido, se pregunta antes de pisarlo, aunque sea del mismo
   * equipo. La única excepción es volver a abrir la corrección del MISMO registro
   * rechazado o anulado: ahí reemplazarlo es justamente lo que se pidió.
   *
   * Los borradores se leen aquí, en el momento del toque: así la guardia no depende de
   * que la lista de la pantalla haya terminado de cargar.
   */
  const startFlow = useCallback(async (kind: "P" | "C", vehicleId: string | null = null, patch: Partial<FlowDraft> = {}, preset: FlowDraft | null = null) => {
    if (!data) return
    // Todo registro de preventiva o correctiva parte de una OT asignada (Trinorma 2026-12): sin ella no se abre el borrador.
    if (!(preset ?? patch).workOrderId) { toast(MANT_SIN_OT_MESSAGE); return }
    const existing = (await listDrafts(data.account.userId).catch(() => [] as FlowDraft[]))
      .find((draft) => draft.kind === kind && draftHasContent(draft))
    const target = preset ?? patch
    const sameRecord = existing !== undefined && (
      (target.replacesQueueId != null && existing.replacesQueueId === target.replacesQueueId)
      || (target.correctsRecordId != null && existing.correctsRecordId === target.correctsRecordId)
    )
    if (!existing || sameRecord) { openFlow(kind, vehicleId, patch, preset); return }
    setDraftAsk({ kind, vehicleId, patch, preset, existing })
  }, [data, openFlow, toast])

  /**
   * Retomar un borrador guardado («Seguir» y «Seguir con esa»). Las fotos cuyo blob ya no está en el teléfono salen del
   * borrador: el paso las muestra como «Falta», no como «Lista», y el registro no se firma con una foto vacía (APP-3).
   */
  const resumeDraft = useCallback((draft: FlowDraft) => {
    // Si leer las fotos falla (IndexedDB), el borrador se retoma tal cual: la pantalla no se queda sin abrir.
    void dropMissingPhotos({ ...draft, errors: {} })
      .then((fixed) => setScreen({ name: "flow", draft: fixed }))
      .catch(() => setScreen({ name: "flow", draft: { ...draft, errors: {} } }))
  }, [])

  /**
   * «Crear registro corregido» (MEC-COR-3, D28): el registro nuevo parte con TODOS los datos del anulado, parado en Revisar, para
   * cambiar sólo lo que estaba mal; las fotos se sacan de nuevo. Si ya hay una corrección de ese registro a medias, se retoma
   * (no se pisa lo ya cambiado). Sin equipo en el teléfono, sin OT o con un registro sin los datos de su tipo, parte en blanco como
   * siempre (`startFlow` avisa si falta la OT).
   */
  const correctFromSeed = useCallback(async (seed: CorrectionSeed, stored: StoredCatalog | null = data?.stored ?? null) => {
    if (!data) return
    const row = data.rows.find((entry) => entry.eq.id === seed.vehicleId)
    if (!row) { toast("Ese equipo ya no está en la lista del teléfono. Avisa a tu supervisor."); return }
    const existing = (await listDrafts(data.account.userId).catch(() => [] as FlowDraft[]))
      .find((draft) => draft.correctsRecordId === seed.recordId && draftHasContent(draft))
    if (existing) { resumeDraft(existing); return }
    const preset = draftFromSeed(seed, data.account.userId, row, undefined, stored?.catalog.schedules)
    void startFlow(seed.kind, row.eq.id, preset ? {} : { correctsRecordId: seed.recordId, ...(seed.workOrderId ? { workOrderId: seed.workOrderId } : {}) }, preset)
  }, [data, resumeDraft, startFlow, toast])

  // `?corregir=<registro>`: abre el registro nuevo que corrige al anulado.
  useEffect(() => {
    // Se espera al catálogo guardado: sin él no hay equipo que fijar y el registro abriría sin equipo.
    if (!link || !data?.stored || !ready || handledLink.current || screen.name !== "home") return
    handledLink.current = true
    const current = link
    const userId = data.account.userId
    clearLink()
    const open = (stored: StoredCatalog) => {
      const seed = stored.catalog.correctionSeeds?.find((entry) => entry.recordId === current.recordId)
      if (seed) { void correctFromSeed(seed, stored); return }
      const known = stored.catalog.myRecords.find((record) => record.id === current.recordId)
      const kind = current.kind ?? known?.kind ?? null
      const vehicleId = current.vehicleId ?? data.rows.find((row) => row.eq.code === known?.equipmentCode)?.eq.id ?? null
      // La OT: la del enlace (`ot=`) o la del registro anulado en el catálogo. La corrección nace imputada a ella (UI-APP-11),
      // y sólo con su equipo (ver `correctionTarget`).
      const target = correctionTarget(stored.catalog.workOrders ?? [], vehicleId, current.workOrderId ?? known?.workOrderId ?? null)
      if (!kind) { setChooseKind({ recordId: current.recordId, ...target }); return }
      void startFlow(kind, target.vehicleId, { correctsRecordId: current.recordId, ...(target.workOrderId ? { workOrderId: target.workOrderId } : {}) })
    }
    const stored = data.stored
    const knownVoided = stored.catalog.myRecords.some((record) => record.id === current.recordId && record.status === "anulado")
    if (stored.catalog.correctionSeeds?.some((entry) => entry.recordId === current.recordId) || knownVoided || !isOnline()) { open(stored); return }
    // El aviso de «Se anuló el registro» llega apenas se anula y la app se abre a la vez que pide su catálogo: si el teléfono todavía
    // no sabe de la anulación, se espera ese refresco (con tope) para partir con los datos del anulado y no de cero.
    void (async () => {
      const outcome = await Promise.race([
        refreshCatalog(userId).catch((): "error" => "error"),
        new Promise<"timeout">((resolve) => { setTimeout(() => resolve("timeout"), CORRECTION_REFRESH_MS) }),
      ])
      open(outcome === "updated" ? (await loadStoredCatalog(userId).catch(() => null)) ?? stored : stored)
    })()
  }, [link, data, ready, screen.name, startFlow, correctFromSeed, clearLink])

  const askSignOut = async (after?: () => Promise<void>) => {
    if (!isOnline()) { toast("Necesitas señal para entrar con otra cuenta."); return }
    const pending = data ? queueStats(data.queue).pending : 0
    if (pending > 0) { setSignOutAsk(after ? { pending, after } : { pending }); return }
    await after?.()
    await signOutToMantLogin()
  }
  const forgotPin = (account: DeviceAccount) => askSignOut(async () => { await setMeta("pinResetFor", account.userId) })
  const needLogin = () => {
    // Con la sesión de la plataforma viva y siendo la misma cuenta, basta recargar: se pide una credencial nueva sola.
    if (data?.account.userId === sessionUser.id && isOnline()) window.location.reload()
    else void askSignOut()
  }
  const fixRejected = (item: QueueRecordItem) => {
    const row = data?.rows.find((entry) => entry.eq.id === item.summary.vehicleId)
    if (!row) { toast("Ese equipo ya no está en la lista del teléfono. Avisa a tu supervisor."); return }
    // Pasa por la misma guardia que todo lo demás: sólo reemplaza el borrador de ESE rechazo.
    // Las fotos que ya no están en el teléfono salen del borrador: el paso las muestra como «Falta», no como «Lista» (APP4-7).
    void dropMissingPhotos(draftFromRejected(item, row, undefined, data?.stored?.catalog.schedules)).then((draft) => startFlow(item.payload.kind, row.eq.id, { replacesQueueId: item.id }, draft))
  }
  /** «Descartar» un rechazo irreparable: sale de la cola y sus fotos se liberan si nadie más las usa. */
  const discardRejected = (item: QueueRecordItem) => {
    void discardRejectedRecord(item.id)
      .then(() => toast("Registro descartado."))
      .catch(() => toast("No pudimos descartarlo. Intenta de nuevo."))
  }
  /** « de KA-140 · SGCP-84» para el aviso de borrador pisado; vacío si el equipo no está en el teléfono. */
  const equipmentOfDraft = (vehicleId: string | null): string => {
    const row = vehicleId ? data?.rows.find((entry) => entry.eq.id === vehicleId) : undefined
    return row ? ` de ${equipmentLabel(row.eq)}` : ""
  }
  const switched = (account: DeviceAccount) => {
    setActiveUserId(account.userId)
    setScreen({ name: "home" })
    toast(`Ahora registras como ${account.name}.`)
    if (isOnline()) void refreshCatalog(account.userId)
  }

  let content: React.ReactNode
  if (boot.status === "error") content = <Broken message={boot.message} onRetry={() => window.location.reload()} />
  else if (boot.status === "loading") content = <Loading />
  else if (boot.result.blocker === "no-permission") content = <NoPermission />
  else if (boot.result.blocker === "revoked") content = <Revoked onSignIn={() => void signOutToMantLogin()} />
  else if (boot.result.blocker === "slow") content = <SlowPlatform onRetry={() => window.location.reload()} />
  else if (boot.result.blocker === "needs-signal" || !activeUserId) content = <NeedSignal onRetry={() => window.location.reload()} />
  else if (boot.result.pinSetupFor && !pinSetupDone) {
    content = <PinSetup userId={boot.result.pinSetupFor} name={sessionUser.name} onDone={() => setPinSetupDone(true)} />
  } else if (activeUserId !== null && runtime.revokedUserIds.includes(activeUserId)) {
    // La plataforma revocó la credencial de ESTA cuenta: se dice así, no «sesión venció» (UI-APP-34). Las demás cuentas del
    // teléfono no reciben este aviso: siguen por «Falta entrar».
    content = <Revoked onSignIn={() => void signOutToMantLogin()} />
  } else if (!data && readError) {
    content = <Broken message="No pudimos leer los datos guardados en este teléfono. Reintenta; si sigue igual, avisa a tu jefatura." onRetry={() => window.location.reload()} />
  } else if (!data) content = <Loading />
  else {
    const body = screen.name === "flow" ? (
      <FlowScreen key={screen.draft.id} initial={screen.draft} clockAheadMs={runtime.clockAheadMs} onExit={() => setScreen({ name: "home" })} onSigned={(itemId) => setScreen({ name: "done", itemId })} />
    ) : screen.name === "done" ? (
      <DoneScreen itemId={screen.itemId} onHome={() => setScreen({ name: "home" })} onStartOther={(kind, vehicleId) => { void startFlow(kind, vehicleId) }} />
    ) : (
      <HomeScreen
        onStart={(kind, vehicleId, workOrderId, patch) => { void startFlow(kind, vehicleId ?? null, workOrderId ? { ...patch, workOrderId } : {}) }}
        onResume={resumeDraft}
        onFix={fixRejected}
        onCorrect={(seed) => { void correctFromSeed(seed) }}
        onDiscardRejected={discardRejected}
        onNeedLogin={needLogin}
        onOtherAccount={() => { void askSignOut() }}
        onForgotPin={(account) => { void forgotPin(account) }}
        onSwitched={switched}
        persistent={runtime.persistent}
        clockAheadMs={runtime.clockAheadMs}
      />
    )
    content = <AppDataProvider value={data}><AppActionsProvider value={actions}>{body}</AppActionsProvider></AppDataProvider>
  }

  return (
    <>
      <div id={CONTENT_ID} className="mant-shell">{content}</div>
      <div id={MODALS_ID} />
      <AppUpdater userId={activeUserId} runningVersion={appVersion} enabled={ready && data !== null} blocked={updateBlocked} />
      {/* La región viva queda siempre montada (así el lector anuncia cada aviso); el aviso es un botón que se cierra al
          tocarlo. Fuera del orden de Tab: se va solo y el foco nunca queda en algo que desaparece. */}
      <div role="status" aria-live="polite">
        {message ? <button type="button" className="toast" tabIndex={-1} onClick={dismissToast}>{message}</button> : null}
      </div>
      {signOutAsk ? (
        <ConfirmDialog
          title="Tienes registros por enviar"
          confirmLabel="Entrar con otra cuenta"
          cancelLabel="Cancelar"
          onCancel={() => setSignOutAsk(null)}
          onConfirm={() => { const ask = signOutAsk; setSignOutAsk(null); void (async () => { await ask.after?.(); await signOutToMantLogin() })() }}
        >
          <p>{plural(signOutAsk.pending, "registro sigue guardado", "registros siguen guardados")} en este teléfono. No se borran: se envían solos con la señal, con la cuenta de quien los hizo.</p>
        </ConfirmDialog>
      ) : null}
      {draftAsk ? (
        <ConfirmDialog
          title={`Ya tienes una ${draftAsk.kind === "P" ? "preventiva" : "correctiva"} sin terminar`}
          confirmLabel="Empezar de cero"
          cancelLabel="Seguir con esa"
          danger
          onCancel={() => { const existing = draftAsk.existing; setDraftAsk(null); resumeDraft(existing) }}
          onConfirm={() => {
            const ask = draftAsk
            setDraftAsk(null)
            void discardDraft(ask.existing).then(() => openFlow(ask.kind, ask.vehicleId, ask.patch, ask.preset))
          }}
        >
          <p>Si empiezas de cero, se pierde lo que ingresaste{equipmentOfDraft(draftAsk.existing.vehicleId)}.</p>
        </ConfirmDialog>
      ) : null}
      {chooseKind ? (
        <ChoiceDialog
          title="¿Qué vas a corregir?"
          firstLabel="Preventiva"
          secondLabel="Correctiva"
          onCancel={() => setChooseKind(null)}
          onFirst={() => { const ask = chooseKind; setChooseKind(null); void startFlow("P", ask.vehicleId, { correctsRecordId: ask.recordId, ...(ask.workOrderId ? { workOrderId: ask.workOrderId } : {}) }) }}
          onSecond={() => { const ask = chooseKind; setChooseKind(null); void startFlow("C", ask.vehicleId, { correctsRecordId: ask.recordId, ...(ask.workOrderId ? { workOrderId: ask.workOrderId } : {}) }) }}
        >
          <p>No encontramos ese registro en el teléfono. Elige de qué tipo era y empieza el registro corregido. Cancelar vuelve al inicio sin crear nada.</p>
        </ChoiceDialog>
      ) : null}
    </>
  )
}

