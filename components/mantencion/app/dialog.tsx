"use client"

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import { IconChevronLeft } from "./icons"
import { FieldError } from "./ui"

/**
 * Diálogos y hojas de la app del mecánico. Los tres cuidados que no se negocian:
 * el foco entra al diálogo y queda atrapado, Esc lo cierra, y el fondo queda
 * inerte (`inert`) mientras está abierto. Al cerrarse el foco vuelve a quien lo
 * abrió. Se dibujan en `#mant-modals`, fuera de `#mant-content` (lo inerte).
 */

export const CONTENT_ID = "mant-content"
export const MODALS_ID = "mant-modals"

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

let openModals = 0
const openModalListeners = new Set<() => void>()
const notifyOpenModals = () => openModalListeners.forEach((listener) => listener())

/**
 * ¿Hay alguna hoja o diálogo abierto? Todos pasan por `useModalBehavior`, así que esto vale para los de cualquier
 * pantalla, no sólo para los que `MantApp` conoce. La actualización automática no recarga mientras haya uno abierto
 * (lo que se está escribiendo en una hoja no está guardado en ninguna parte).
 */
export function hasOpenModal(): boolean {
  return openModals > 0
}

/** Lo mismo, como valor reactivo: quien lo usa se entera cuando se abre el primero y cuando se cierra el último. */
export function useHasOpenModal(): boolean {
  return useSyncExternalStore(
    (listener) => { openModalListeners.add(listener); return () => { openModalListeners.delete(listener) } },
    hasOpenModal,
    () => false,
  )
}

/** Diálogos abiertos, el último arriba: sólo el de arriba atiende el teclado (Esc y Tab). */
const modalStack: symbol[] = []

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement)
}

/**
 * El «atrás» del teléfono cierra lo de arriba, de a una (UI-APP-2): una hoja, un diálogo, el registro o la pantalla de éxito.
 * Cada capa abierta pone una entrada en el historial del navegador con un token. «Atrás» saca esa entrada, y la capa de arriba
 * se cierra como su botón de cerrar. Cerrar con un botón quita la entrada con `history.back()`; ese `popstate` se ignora.
 *
 * Las entradas copian el `history.state` que ya puso el router de Next: sin `__NA`, Next recarga la página al volver (se
 * quedó sin entrada que apilar). Por eso sin `__NA` no se apila nada y la app sigue como antes.
 */
interface HistoryLayer { token: string; back: () => boolean }
/** Capas abiertas, la última arriba. */
const historyLayers: HistoryLayer[] = []
/** `popstate` que provocó esta app (un cierre con botón): no se trata como «atrás». */
let historySkips = 0
let layerSeq = 0
let listeningPop = false

function pushLayerEntry(token: string): boolean {
  const current = window.history.state as Record<string, unknown> | null
  if (!current || current.__NA !== true) return false
  try {
    window.history.pushState({ ...current, mantLayer: token }, "")
    return true
  } catch {
    return false
  }
}

function layerTokenOf(state: unknown): string | null {
  const token = (state as { mantLayer?: unknown } | null)?.mantLayer
  return typeof token === "string" ? token : null
}

/** El «atrás»: la capa que quedó visible es la de la entrada a la que se volvió; las de encima se cierran. */
function onHistoryPop(event: PopStateEvent) {
  if (historySkips > 0) { historySkips--; return }
  const arrived = layerTokenOf(event.state)
  // Una entrada de una capa que ya se cerró con su botón (o que nunca se apiló): se salta en silencio.
  if (arrived !== null && !historyLayers.some((layer) => layer.token === arrived)) { window.history.back(); return }
  while (historyLayers.length > 0 && historyLayers.at(-1)?.token !== arrived) {
    const top = historyLayers.pop()
    if (!top) break
    // `back` devuelve `true` si la capa sigue abierta (p. ej. el registro vuelve un paso): se vuelve a apilar su entrada.
    if (top.back()) {
      pushLayerEntry(top.token)
      historyLayers.push(top)
      break
    }
  }
}

function listenPop() {
  if (listeningPop || typeof window === "undefined") return
  listeningPop = true
  window.addEventListener("popstate", onHistoryPop)
}

/**
 * Capas retiradas con su botón en la misma tanda (p. ej. una hoja y su «Descartar» que se cierran juntos). Sus entradas se
 * deshacen de una vez, con un solo `history.go(-n)`, en vez de un `back()` por capa que dejaba una entrada colgando.
 */
interface CloseBatch { lowest: number; closed: { token: string; seq: number }[] }
let closeBatch: CloseBatch | null = null

const seqOf = (token: string): number => Number(token.slice(1))

/** Cierra una capa con su botón: la quita de la pila y, al final de la tanda, deshace sus entradas. */
function closeLayerByButton(token: string) {
  const at = historyLayers.findIndex((layer) => layer.token === token)
  if (at < 0) return
  historyLayers.splice(at, 1)
  if (!closeBatch) {
    closeBatch = { lowest: at, closed: [] }
    setTimeout(flushCloseBatch, 0)
  }
  closeBatch.lowest = Math.min(closeBatch.lowest, at)
  closeBatch.closed.push({ token, seq: seqOf(token) })
}

/**
 * Deshace las entradas de la tanda, sólo si lo retirado es el tramo de arriba de la pila y la entrada actual es la más alta de
 * ese tramo. Si no, cada entrada queda y el «atrás» la salta (ver `onHistoryPop`).
 */
function flushCloseBatch() {
  const batch = closeBatch
  closeBatch = null
  if (!batch || batch.closed.length === 0) return
  if (historyLayers.length !== batch.lowest) return
  const top = batch.closed.reduce((highest, layer) => (layer.seq > highest.seq ? layer : highest))
  if (layerTokenOf(window.history.state) !== top.token) return
  historySkips++
  window.history.go(-batch.closed.length)
}

/**
 * Una capa del historial mientras `open` sea verdadero. `back` corre con el «atrás» y devuelve `true` si la capa se queda abierta.
 * El apilado va en un `setTimeout(0)`: el doble montaje de React en desarrollo no deja entradas sueltas.
 */
export function useHistoryLayer(open: boolean, back: () => boolean) {
  const backRef = useRef(back)
  useEffect(() => { backRef.current = back })
  useEffect(() => {
    if (!open) return
    let token: string | null = null
    const timer = setTimeout(() => {
      const next = `l${++layerSeq}`
      if (!pushLayerEntry(next)) return
      token = next
      historyLayers.push({ token: next, back: () => backRef.current() })
      listenPop()
    }, 0)
    return () => {
      clearTimeout(timer)
      if (token) closeLayerByButton(token)
    }
  }, [open])
}

function useModalBehavior(panel: RefObject<HTMLElement | null>, onClose: () => void, initialFocus?: RefObject<HTMLElement | null>, onBack?: () => boolean) {
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose })
  // Por defecto, el «atrás» cierra la capa; una hoja con cambios sin guardar lo pregunta y se queda abierta (`onBack` devuelve `true`).
  useHistoryLayer(true, onBack ?? (() => { closeRef.current(); return false }))
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const content = document.getElementById(CONTENT_ID)
    const self = Symbol("modal")
    modalStack.push(self)
    openModals++
    notifyOpenModals()
    content?.setAttribute("inert", "")
    const node = panel.current
    // El «Cerrar» de la cabecera no es el primer foco: la hoja abre en su contenido (UI-APP-24).
    if (node) (initialFocus?.current ?? focusables(node).find((el) => !el.classList.contains("sheet-close")) ?? focusables(node)[0] ?? node).focus()

    const onKey = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== self) return
      if (event.key === "Escape") {
        // Un combobox con su lista abierta usa Escape para cerrarla: la hoja se queda (el segundo Escape sí la cierra).
        const focused = document.activeElement
        if (focused instanceof HTMLElement && focused.getAttribute("role") === "combobox" && focused.getAttribute("aria-expanded") === "true") return
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== "Tab" || !node) return
      const items = focusables(node)
      const first = items[0]
      const last = items[items.length - 1]
      if (!first || !last) { event.preventDefault(); node.focus(); return }
      if (event.shiftKey && (document.activeElement === first || !node.contains(document.activeElement))) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || !node.contains(document.activeElement))) { event.preventDefault(); first.focus() }
    }
    document.addEventListener("keydown", onKey, true)
    return () => {
      document.removeEventListener("keydown", onKey, true)
      const at = modalStack.indexOf(self)
      if (at >= 0) modalStack.splice(at, 1)
      openModals = Math.max(0, openModals - 1)
      notifyOpenModals()
      if (openModals === 0) content?.removeAttribute("inert")
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  // El panel y el foco inicial se leen una sola vez, al abrir.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}

function Portal({ children }: { children: ReactNode }) {
  const host = typeof document === "undefined" ? null : document.getElementById(MODALS_ID)
  return host ? createPortal(children, host) : null
}

export interface ConfirmDialogProps {
  title: string
  children: ReactNode
  cancelLabel?: string
  confirmLabel: string
  danger?: boolean
  onCancel: () => void
  onConfirm: () => void
  busy?: boolean
}

/** Pregunta con dos salidas. El foco parte en el botón que NO destruye nada. */
export function ConfirmDialog({ title, children, cancelLabel = "Cancelar", confirmLabel, danger, onCancel, onConfirm, busy }: ConfirmDialogProps) {
  const titleId = useId()
  const textId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useModalBehavior(panel, onCancel, cancel)
  return (
    <Portal>
      <div className="dbg" onClick={(event) => { if (event.target === event.currentTarget) onCancel() }}>
        <div ref={panel} className="dlg" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={textId} tabIndex={-1}>
          <h2 id={titleId}>{title}</h2>
          <div id={textId}>{children}</div>
          <div className="dlgb">
            <button ref={cancel} type="button" className="dbtn" onClick={onCancel}>{cancelLabel}</button>
            <button type="button" className={danger ? "dbtn danger" : "dbtn pri"} onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

export interface ChoiceDialogProps {
  title: string
  children: ReactNode
  firstLabel: string
  secondLabel: string
  cancelLabel?: string
  onFirst: () => void
  onSecond: () => void
  /** Cancelar, Esc y «atrás» vuelven sin elegir nada. Tocar el fondo no hace nada. */
  onCancel: () => void
}

/**
 * Elegir entre dos opciones iguales (UI-APP-8). Ninguna es la «principal»: un cierre, Esc o el fondo no crean nada, y el
 * foco parte en «Cancelar», lo único que no hace nada.
 */
export function ChoiceDialog({ title, children, firstLabel, secondLabel, cancelLabel = "Cancelar", onFirst, onSecond, onCancel }: ChoiceDialogProps) {
  const titleId = useId()
  const textId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useModalBehavior(panel, onCancel, cancel)
  return (
    <Portal>
      <div className="dbg">
        <div ref={panel} className="dlg" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={textId} tabIndex={-1}>
          <h2 id={titleId}>{title}</h2>
          <div id={textId}>{children}</div>
          <div className="dlgb stacked">
            <button type="button" className="dbtn" onClick={onFirst}>{firstLabel}</button>
            <button type="button" className="dbtn" onClick={onSecond}>{secondLabel}</button>
          </div>
          <div className="dlgd">
            <button ref={cancel} type="button" className="dbtn" onClick={onCancel}>{cancelLabel}</button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

export interface SaveOrDiscardDialogProps {
  title: string
  children: ReactNode
  saveLabel: string
  keepLabel: string
  discardLabel: string
  onSave: () => void
  /** «Seguir»: cierra el diálogo y deja todo como estaba. También es lo que hacen Esc y tocar fuera. */
  onKeep: () => void
  onDiscard: () => void
  busy?: boolean
  error?: string | undefined
}

/**
 * Salir de algo que se guarda solo: la salida principal CONSERVA el trabajo y el
 * descarte es una acción aparte, abajo y sin relleno (nunca en la posición del
 * botón principal). El foco parte en «Guardar»: lo único que no destruye nada.
 */
export function SaveOrDiscardDialog({ title, children, saveLabel, keepLabel, discardLabel, onSave, onKeep, onDiscard, busy, error }: SaveOrDiscardDialogProps) {
  const titleId = useId()
  const textId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const save = useRef<HTMLButtonElement>(null)
  useModalBehavior(panel, onKeep, save)
  return (
    <Portal>
      <div className="dbg" onClick={(event) => { if (event.target === event.currentTarget) onKeep() }}>
        <div ref={panel} className="dlg" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={textId} tabIndex={-1}>
          <h2 id={titleId}>{title}</h2>
          <div id={textId}>{children}</div>
          <FieldError message={error} />
          <div className="dlgb stacked">
            <button ref={save} type="button" className="dbtn pri" onClick={onSave} disabled={busy}>{saveLabel}</button>
            <button type="button" className="dbtn" onClick={onKeep} disabled={busy}>{keepLabel}</button>
          </div>
          <div className="dlgd">
            <button type="button" className="dbtn quiet-danger" onClick={onDiscard} disabled={busy}>{discardLabel}</button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

export interface SheetProps {
  title: string
  children: ReactNode
  onClose: () => void
  /**
   * «‹ Volver» en la cabecera fija (P0-2, 2026-12-11): en el iPhone con la app instalada no hay botón ni gesto de atrás, así
   * que una vista interna de la hoja (el detalle dentro del historial) necesita su salida a la vista aunque se desplace.
   */
  back?: { label: string; onClick: () => void }
  /** Elemento donde cae el foco al abrir; por defecto el primero que se pueda tocar. */
  initialFocus?: RefObject<HTMLElement | null>
  /**
   * Alto fijo (`.sheet-stable`): la hoja no cambia de tamaño cuando su
   * contenido alterna entre vistas, como «Sigue en taller» y «Ya salió».
   * Sin esto la hoja mide su contenido y salta al cambiar la opción.
   */
  stable?: boolean
  /**
   * La hoja tiene algo escrito que se perdería al cerrarla. Con `true`, tocar el
   * fondo, Esc y los botones de cerrar (`useSheetGuard`) preguntan antes de
   * descartar; sin él (o con `false`) cierran directo. Una hoja con formularios
   * adentro puede declararlo desde ellos con `useSheetDirty`.
   */
  dirty?: boolean
  /**
   * Barra fija al pie de la hoja (`.sheet-foot`): la acción que toca, siempre a mano del pulgar aunque la hoja
   * desplace. Va después del contenido en el DOM, así que el orden de lectura y de Tab sigue siendo título → contenido → acción.
   */
  footer?: ReactNode
}

interface SheetGuard {
  /** Declara si quien llama (identificado por `key`) tiene cambios sin guardar. */
  setDirty: (key: string, dirty: boolean) => void
  /** Corre `action` ya; si hay cambios sin guardar, antes pregunta si se descartan. */
  confirmThen: (action: () => void) => void
}

const SheetGuardContext = createContext<SheetGuard>({ setDirty: () => {}, confirmThen: (action) => action() })

/** Para los botones de cerrar/volver de una hoja: piden confirmar si hay cambios sin guardar. */
export function useSheetGuard(): Pick<SheetGuard, "confirmThen"> {
  const { confirmThen } = useContext(SheetGuardContext)
  return { confirmThen }
}

/** Avisa a la hoja que lo escrito en este formulario todavía no se guarda. Fuera de una hoja no hace nada. */
export function useSheetDirty(dirty: boolean) {
  const key = useId()
  const { setDirty } = useContext(SheetGuardContext)
  useEffect(() => {
    setDirty(key, dirty)
    return () => setDirty(key, false)
  }, [key, dirty, setDirty])
}

/** Hoja inferior: para tareas cortas que no justifican cambiar de pantalla. */
export function Sheet({ title, children, onClose, back, initialFocus, stable = false, dirty = false, footer }: SheetProps) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const [registered, setRegistered] = useState<ReadonlySet<string>>(() => new Set())
  const [asking, setAsking] = useState(false)
  const pending = useRef<(() => void) | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const isDirty = dirty || registered.size > 0

  const setDirty = useCallback((key: string, value: boolean) => {
    setRegistered((current) => {
      if (current.has(key) === value) return current
      const next = new Set(current)
      if (value) next.add(key)
      else next.delete(key)
      return next
    })
  }, [])
  const dirtyRef = useRef(isDirty)
  useEffect(() => { dirtyRef.current = isDirty })
  const confirmThen = useCallback((action: () => void) => {
    // Con la pregunta ya abierta no se encadena otra: la responde el diálogo.
    if (pending.current) return
    if (!dirtyRef.current) { action(); return }
    pending.current = action
    trigger.current = document.activeElement instanceof HTMLElement && panel.current?.contains(document.activeElement) ? document.activeElement : null
    setAsking(true)
  }, [])
  const keepEditing = useCallback(() => {
    pending.current = null
    setAsking(false)
    // La hoja queda inerte mientras se pregunta y el navegador suelta su foco: se devuelve a donde estaba.
    setTimeout(() => { (trigger.current?.isConnected ? trigger.current : panel.current)?.focus({ preventScroll: true }) }, 0)
  }, [])
  const discard = useCallback(() => {
    const action = pending.current
    pending.current = null
    setAsking(false)
    action?.()
  }, [])
  const guard = useMemo(() => ({ setDirty, confirmThen }), [setDirty, confirmThen])
  const requestClose = useCallback(() => confirmThen(onClose), [confirmThen, onClose])
  const backRef = useRef(back)
  useEffect(() => { backRef.current = back })
  // «Atrás» con cambios sin guardar: la pregunta sale y la hoja se queda abierta debajo (UI-APP-2). Con una vista interna
  // («‹ Volver» en la cabecera), el «atrás» del teléfono vuelve ahí y la hoja sigue abierta.
  const backFromHistory = useCallback(() => {
    if (backRef.current) { backRef.current.onClick(); return true }
    const dirtyNow = dirtyRef.current
    requestClose()
    return dirtyNow
  }, [requestClose])

  useModalBehavior(panel, requestClose, initialFocus, backFromHistory)
  return (
    <Portal>
      <div className="sheetbg" inert={asking ? true : undefined} onClick={(event) => { if (event.target === event.currentTarget) requestClose() }}>
        <div ref={panel} className={["sheet", stable ? "sheet-stable" : "", footer ? "has-foot" : ""].filter(Boolean).join(" ")} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
          {/* Cabecera fija (`.sheet-head` es sticky): «Cerrar» y «‹ Volver» quedan a la vista aunque la hoja se desplace. */}
          <div className="sheet-head">
            <div style={{ minWidth: 0 }}>
              {back ? <button type="button" className="sheet-back" onClick={back.onClick}><IconChevronLeft />{back.label}</button> : null}
              <h2 className="h2" id={titleId} style={{ fontSize: 22 }}>{title}</h2>
            </div>
            <button type="button" className="sheet-close" onClick={requestClose}>Cerrar</button>
          </div>
          <SheetGuardContext.Provider value={guard}>
            {children}
            {footer ? <div className="sheet-foot">{footer}</div> : null}
          </SheetGuardContext.Provider>
        </div>
      </div>
      {asking ? (
        <ConfirmDialog
          title="¿Descartar lo que escribiste?"
          cancelLabel="Seguir editando"
          confirmLabel="Descartar"
          danger
          onCancel={keepEditing}
          onConfirm={discard}
        >
          <p>Si sales ahora, lo que cambiaste en esta hoja no se guarda.</p>
        </ConfirmDialog>
      ) : null}
    </Portal>
  )
}
