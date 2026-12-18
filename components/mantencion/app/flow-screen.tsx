"use client"

import { useEffect, useMemo, useReducer, useRef, useState } from "react"
import { createDraftSaver, discardDraft, releaseDeferredPhotos, saveDraft, waitForDraftWrites } from "@/lib/mantencion/client/drafts"
import { StorageFullError } from "@/lib/mantencion/client/db"
import type { FleetRow } from "@/lib/mantencion/client/fleet-view"
import { flowReducer } from "@/lib/mantencion/client/flow"
import { buildFlowEnv, reconcileDraft } from "@/lib/mantencion/client/flow-env"
import { buildRecord, dropMissingPhotos } from "@/lib/mantencion/client/flow-record"
import { pautasElegibles } from "@/lib/mantencion/client/pauta-choice"
import { draftHasContent, draftKey, firstStepIndex, stepProgress, stepsFor, type FlowDraft } from "@/lib/mantencion/client/flow-types"
import { checklistCounts, faltaText, validateAll } from "@/lib/mantencion/client/flow-validate"
import { stepTitle } from "@/lib/mantencion/client/flow-text"
import { clockAheadWarning } from "@/lib/mantencion/client/freshness"
import { commitRecord, newRecordItem } from "@/lib/mantencion/client/queue"
import { getPhotos } from "@/lib/mantencion/client/photo-store"
import { getOfflineSince } from "@/lib/mantencion/client/signal"
import { plural } from "@/lib/mantencion/format"
import { todayInChile } from "@/lib/utils"
import { useAppActions, useAppData } from "./app-context"
import { SaveOrDiscardDialog, useHistoryLayer } from "./dialog"
import { IconBack, IconWifiOff } from "./icons"
import { PautaStatus, StepPauta } from "./step-pauta"
import { StepEquipo } from "./step-equipo"
import { StepFotos } from "./step-fotos"
import { StepLectura } from "./step-lectura"
import { StepRevisar } from "./step-revisar"
import { StepTrabajo } from "./step-trabajo"
import { FieldError } from "./ui"

/**
 * El registro paso a paso. El estado vive en un reductor puro (flow.ts) y se
 * guarda solo en IndexedDB: una llamada, la batería o cerrar la app no cuestan el
 * trabajo hecho. Lo único que sale de aquí es «Firmar y guardar», que entra el
 * registro a la cola de envío en una sola transacción.
 */
export function FlowScreen({ initial, onExit, onSigned, clockAheadMs = null }: { initial: FlowDraft; onExit: () => void; onSigned: (id: string) => void; clockAheadMs?: number | null }) {
  const { rows, stored, account, deviceId, appVersion, online } = useAppData()
  const { syncNow, toast } = useAppActions()
  const [draft, dispatch] = useReducer(flowReducer, initial)
  const [confirmExit, setConfirmExit] = useState(false)
  const [exiting, setExiting] = useState(false)
  const [exitError, setExitError] = useState<string | null>(null)
  const [signing, setSigning] = useState(false)
  // Cerrojo síncrono: el estado `signing` llega tarde si se toca dos veces antes del siguiente render.
  const signLock = useRef(false)
  const [notice, setNotice] = useState<string | null>(null)
  const finished = useRef(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [saver] = useState(() => createDraftSaver({
    onError: (cause) => setNotice(cause instanceof StorageFullError ? cause.message : "No pudimos guardar el borrador. Sigue: lo que ingresas se mantiene en pantalla."),
  }))

  const steps = stepsFor(draft.kind)
  const name = steps[draft.step] ?? "equipo"
  // Hacia dónde fue el último cambio de paso: el contenido entra desde ese lado (`.stepin.fwd` / `.stepin.back`). Al abrir el
  // registro no hay cambio todavía y no se anima. Se calcula al renderizar el paso nuevo (derivado del paso anterior, patrón de la
  // documentación de React), no en un efecto: así la clase llega en el mismo fotograma en que el contenido nuevo aparece.
  const [stepMotion, setStepMotion] = useState<{ step: number; dir: "fwd" | "back" | null }>({ step: draft.step, dir: null })
  if (stepMotion.step !== draft.step) setStepMotion({ step: draft.step, dir: draft.step > stepMotion.step ? "fwd" : "back" })
  const row = useMemo(() => rows.find((entry) => entry.eq.id === draft.vehicleId) ?? null, [rows, draft.vehicleId])
  const catalog = stored?.catalog ?? null
  const canAdjustMilestone = catalog?.user.canAdjustMilestone === true
  const pautas = useMemo(() => (row ? pautasElegibles(row, catalog) : []), [row, catalog])
  const ctx = useMemo(() => ({ row, today: todayInChile(), catalog, canAdjustMilestone }), [row, catalog, canAdjustMilestone])
  const env = useMemo(() => buildFlowEnv(ctx), [ctx])

  // Un borrador guardado antes de los hitos se reconcilia una vez, al abrirlo con la fila del equipo (UI-PAN-6).
  const reconciled = useRef(false)
  useEffect(() => {
    if (reconciled.current || !row) return
    reconciled.current = true
    const fix = reconcileDraft(initial, row)
    if (!fix) return
    dispatch({ type: "patch", patch: fix.patch })
    if (fix.notice) setNotice(fix.notice)
  }, [initial, row])

  useEffect(() => {
    if (finished.current || !draftHasContent(draft)) return
    saver.schedule({ ...draft, errors: {}, updatedAt: new Date().toISOString() })
  }, [draft, saver])

  useEffect(() => {
    const flush = () => { if (!finished.current) void saver.flush() }
    const onHide = () => { if (document.visibilityState === "hidden") flush() }
    document.addEventListener("visibilitychange", onHide)
    window.addEventListener("pagehide", flush)
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", flush); flush() }
  }, [saver])

  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }) }, [draft.step])

  useEffect(() => {
    if (Object.keys(draft.errors).length === 0) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    // `.ask` sólo cuando es un error: la pregunta del salto ya está a la vista mientras se teclea (role="status") y no debe
    // ganarle al error de otro campo.
    requestAnimationFrame(() => {
      const first = bodyRef.current?.querySelector<HTMLElement>('.err, .ask[role="alert"]')
      if (!first) return
      const behavior: ScrollBehavior = reduce ? "auto" : "smooth"
      // Un error de campo (`.err`) va dentro de su campo: se desplaza al campo y el foco cae en su control (el marcado, o el
      // primero). La pregunta de salto (`.ask`) sólo se muestra, sin mover el foco que ya tiene.
      if (!first.classList.contains("err")) { first.scrollIntoView({ block: "center", behavior }); return }
      const field = first.parentElement
      const control = field?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? field?.querySelector<HTMLElement>("input:not([type='hidden']), textarea, select, button")
      const target: HTMLElement = field ?? first
      target.scrollIntoView({ block: "center", behavior })
      control?.focus({ preventScroll: true })
    })
  }, [draft.errors])

  /** «Descartar registro»: borra el borrador y sus fotos. Sólo se llega aquí por una elección explícita. */
  const discardAndExit = async () => {
    // Con la firma en curso el registro ya va camino a la cola: descartar ahora borraría sus fotos antes de encolarlo.
    if (signLock.current) return
    finished.current = true
    saver.cancel()
    try {
      await discardDraft(draft)
    } catch {
      // Antes el error se tragaba y la pantalla salía como si nada: fotos sin liberar o un borrador
      // sin borrar quedaban sin ninguna señal (TRV-9). Ahora se queda aquí y se puede reintentar.
      finished.current = false
      setNotice("No pudimos descartar el registro en este teléfono. Inténtalo de nuevo.")
      return
    }
    onExit()
  }
  /** «Guardar y salir»: deja el borrador guardado y vuelve al inicio, que lo ofrece para seguir. */
  const saveAndExit = async () => {
    // Con la firma en curso, guardar el borrador lo recrearía después de encolar el registro.
    if (signLock.current) return
    setExiting(true)
    setExitError(null)
    saver.cancel()
    try {
      await saveDraft({ ...draft, errors: {}, updatedAt: new Date().toISOString() })
    } catch (cause) {
      // No se guardó: se queda aquí, con lo ingresado intacto, y se dice por qué.
      setExitError(cause instanceof StorageFullError ? cause.message : "No pudimos guardar tu avance en el teléfono. Sigue registrando, o descártalo si no lo necesitas.")
      setExiting(false)
      return
    }
    finished.current = true
    toast("Avance guardado en este teléfono.")
    onExit()
  }
  const closeExit = () => { setConfirmExit(false); setExitError(null) }
  // Sin equipo ni fotos no hay nada que guardar: se sale sin preguntar.
  // Durante la firma no se sale ni se retrocede: el registro ya está en camino a la cola.
  const requestExit = () => {
    if (signLock.current) return
    if (draftHasContent(draft)) setConfirmExit(true)
    else void discardAndExit()
  }
  const back = () => {
    if (signLock.current) return
    if (draft.step <= firstStepIndex(draft)) requestExit()
    else dispatch({ type: "back" })
  }
  // «Atrás» del teléfono: el mismo paso anterior (o salir, en el primero) que el botón de arriba (UI-APP-2). La capa se queda
  // abierta: si el «atrás» sale del registro, el cierre de la pantalla quita su entrada.
  useHistoryLayer(true, () => { back(); return true })
  const next = () => dispatch({ type: "next", env })
  /** Avanza desde «Equipo» en el mismo gesto de elegir (SIM-APP-5): el entorno lleva la fila recién elegida, no la del render anterior. */
  const nextWith = (picked: FleetRow) => dispatch({ type: "next", env: buildFlowEnv({ ...ctx, row: picked }) })
  const confirmAnd = (patch: Partial<FlowDraft>) => { dispatch({ type: "patch", patch }); dispatch({ type: "next", env }) }

  /**
   * Una foto del registro ya no está en el teléfono: no se encola. Se quita del borrador y se vuelve al paso «Fotos»
   * diciendo cuál falta; el mecánico la vuelve a sacar y firma de nuevo.
   */
  const backToMissingPhotos = async () => {
    const cleaned = await dropMissingPhotos(draft)
    const missing = Object.fromEntries(Object.entries(env.validate(cleaned, "fotos")).filter(([key]) => key.startsWith("photo")))
    if (Object.keys(missing).length === 0) missing.photos = "Falta una foto del trabajo."
    dispatch({ type: "patch", patch: { photos: cleaned.photos } })
    dispatch({ type: "goStep", step: steps.indexOf("fotos"), backToReview: true })
    dispatch({ type: "errors", errors: missing })
  }

  const sign = async () => {
    if (signing || signLock.current || !row) return
    const problem = validateAll(draft, steps, ctx)
    if (problem) {
      dispatch({ type: "goStep", step: steps.indexOf(problem.step), backToReview: true })
      dispatch({ type: "errors", errors: problem.errors })
      toast("Falta completar algo antes de firmar.")
      return
    }
    const built = buildRecord(draft, { row, deviceId, appVersion, offlineSince: getOfflineSince(), now: new Date() })
    if (!built.ok) { setNotice(built.message); return }
    signLock.current = true
    setSigning(true)
    setNotice(null)
    try {
      // Antes de encolar, cada foto del registro tiene que estar en el teléfono. Si una falta, no se firma.
      const blobs = await getPhotos(built.photoIds)
      if (blobs.some((blob) => blob === null)) {
        await backToMissingPhotos()
        signLock.current = false
        setSigning(false)
        return
      }
      saver.cancel()
      // Desde aquí la pantalla ya no programa guardados del borrador: ninguno puede recrearlo después de firmar.
      finished.current = true
      // Un guardado ya pedido termina antes de sacar el borrador: no puede volver a crearlo después de firmar.
      await waitForDraftWrites()
      await commitRecord(
        newRecordItem({ authorUserId: account.userId, payload: built.payload, summary: built.summary, photoIds: built.photoIds }),
        { draftKey: draftKey(draft.userId, draft.kind), replaceQueueId: draft.replacesQueueId },
      )
      // Las fotos que el mecánico quitó antes de firmar ya no las usa nadie: se sueltan. Las del registro las retiene la cola.
      void releaseDeferredPhotos()
      syncNow()
      onSigned(draft.id)
    } catch (cause) {
      // Nada se guardó: el borrador sigue aquí tal cual y vuelve a poder guardarse con el siguiente cambio.
      finished.current = false
      setNotice(cause instanceof StorageFullError ? cause.message : "No pudimos guardar el registro. Lo que ingresaste sigue aquí: intenta de nuevo.")
      signLock.current = false
      setSigning(false)
    }
  }

  const returning = draft.ret !== null && name !== "revisar"
  const counts = checklistCounts(draft)
  const left = counts.total - counts.done
  const footNote = name === "pauta"
    ? (left > 0 ? `${faltaText(left, "ítem", "ítems")}. Todos son obligatorios.` : counts.missingReason > 0 ? `Falta el motivo de ${plural(counts.missingReason, "ítem no realizado", "ítems no realizados")}.` : "Pauta completa.")
    : name === "revisar" ? `Firmas como ${account.name}. Después de guardar no se puede editar.` : null
  const footLabel = {
    equipo: row ? `Continuar con ${row.eq.code}` : "Continuar",
    lectura: draft.kind === "P" ? "Ver pauta" : "Continuar",
    pauta: "Continuar a fotos",
    revisar: signing ? "Guardando…" : "Firmar y guardar",
    fotos: "Revisar registro",
    trabajo: "Continuar a fotos",
  }[name]
  // Equipo que ya no está en el teléfono: el pie ofrece la salida que el cuerpo explica (UI-APP-16). Sin esto, «Continuar» y
  // «Firmar y guardar» no hacían nada visible.
  const missingEquipment = name !== "equipo" && !row
  const footText = missingEquipment ? (draft.workOrderId ? "Volver al inicio" : "Elegir otro equipo") : returning ? "Volver a revisar" : footLabel
  const footAction = missingEquipment
    ? (draft.workOrderId ? requestExit : () => dispatch({ type: "goStep", step: 0, backToReview: false }))
    : name === "revisar" ? () => { void sign() } : next
  // «Continuar» queda siempre habilitado y valida al tocarlo: dice qué falta y lleva hasta ahí (el reductor deja los errores
  // a la vista y el efecto de arriba desplaza al primero). Sólo se bloquea mientras se guarda la firma, para no firmar dos veces.
  const footDisabled = name === "revisar" && signing
  // Con el reloj del teléfono adelantado, el envío se rechaza: se avisa antes de firmar (UI-APP-28).
  const clockWarning = name === "revisar" ? clockAheadWarning(clockAheadMs) : null

  const title = draft.kind === "P" ? "Nueva preventiva" : "Nueva correctiva"
  const progress = stepProgress(draft, steps.length)
  const stepText = `Paso ${progress.current} de ${progress.total} · ${stepTitle(draft.kind, name)}`
  return (
    <div className="scr">
      <div className="top">
        <div className="toprow">
          <button type="button" className="ibtn" onClick={back} disabled={signing} aria-label={draft.step > firstStepIndex(draft) ? "Paso anterior" : "Volver al inicio"}><IconBack /></button>
          <div className="ttl">{title}</div>
          <button type="button" className="exitb" onClick={requestExit} disabled={signing} aria-label="Salir del registro">Salir</button>
        </div>
        {/* Un solo indicador de avance: «Paso 1 de 4 · Lectura» (UI-APP-15). Con una OT el equipo viene fijo y el conteo parte en «Lectura» (SIM-APP-8). */}
        <div className="prog" style={{ gridTemplateColumns: `repeat(${progress.total}, minmax(0, 1fr))` }} role="progressbar" aria-label="Avance del registro" aria-valuemin={1} aria-valuemax={progress.total} aria-valuenow={progress.current} aria-valuetext={stepText}>
          {Array.from({ length: progress.total }, (_, index) => <span key={index} className={index < progress.current ? "on" : ""} />)}
        </div>
        <div className="stepn stepline">{stepText}</div>
        {online ? null : <div className="offpill"><IconWifiOff />Sin señal · se guarda en el teléfono</div>}
      </div>
      {name === "pauta" && row ? <PautaStatus draft={draft} row={row} /> : null}
      <div className="body" id="flow-body" ref={bodyRef}>
        {/* `key` por paso: cada paso es un contenido nuevo que entra, aunque dos pasos vecinos compartan componente. */}
        <div key={draft.step} className={stepMotion.dir ? `stepin ${stepMotion.dir}` : "stepin"}>
          {name === "equipo" ? <StepEquipo draft={draft} dispatch={dispatch} onPicked={nextWith} /> : !row ? (
            <p className="hint">Este equipo ya no está en la lista del teléfono. Usa el botón de abajo para elegir otro.</p>
          ) : name === "lectura" ? (
            <StepLectura draft={draft} dispatch={dispatch} row={row} canAdjustMilestone={canAdjustMilestone} pautas={pautas} onChangeEquipment={draft.workOrderId ? undefined : () => dispatch({ type: "goStep", step: 0, backToReview: false })} onConfirm={confirmAnd} />
          ) : name === "pauta" ? <StepPauta draft={draft} dispatch={dispatch} />
            : name === "fotos" ? <StepFotos draft={draft} dispatch={dispatch} row={row} deviceId={deviceId} />
              : name === "trabajo" ? <StepTrabajo draft={draft} dispatch={dispatch} row={row} />
                : <StepRevisar draft={draft} row={row} onChange={(step) => dispatch({ type: "goStep", step, backToReview: true })} />}
        </div>
      </div>
      <div className="foot" id="foot">
        <FieldError message={notice ?? undefined} />
        {clockWarning ? <div className="fnote" role="status" style={{ color: "var(--ink)" }}>{clockWarning}</div> : null}
        {footNote ? <div className="fnote">{footNote}</div> : null}
        <button type="button" className="btnp" id={name === "revisar" ? "savebtn" : undefined} onClick={footAction} disabled={footDisabled}>{footText}</button>
      </div>
      {confirmExit ? (
        <SaveOrDiscardDialog
          title="¿Salir del registro?"
          saveLabel="Guardar y salir"
          keepLabel="Seguir registrando"
          discardLabel="Descartar registro"
          busy={exiting}
          error={exitError ?? undefined}
          onSave={() => { void saveAndExit() }}
          onKeep={closeExit}
          onDiscard={() => { closeExit(); void discardAndExit() }}
        >
          <p>Tu avance queda guardado en este teléfono. Lo retomas desde el inicio, en «{draft.kind === "P" ? "Preventiva" : "Correctiva"} sin terminar».</p>
        </SaveOrDiscardDialog>
      ) : null}
    </div>
  )
}
