"use client"

import { useEffect, useRef, useState, type ChangeEvent } from "react"
import { releasePhoto } from "@/lib/mantencion/client/drafts"
import { IconCamera, IconCheck, IconClose } from "./icons"
import { usePhotoCapture, usePhotoUrl, type PhotoCaptureContext } from "./use-photo"
import { FieldError } from "./ui"

function CameraInput({ label, onFile, disabled }: { label: string; onFile: (file: File) => void; disabled: boolean }) {
  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (file) onFile(file)
  }
  // Cámara trasera: es la que se usa para fotografiar el equipo.
  return <input className="sr" type="file" accept="image/*" capture="environment" aria-label={label} onChange={change} disabled={disabled} />
}

/**
 * Vista previa de una foto local: nace transparente (`.ph.wait`) y se funde al terminar de cargar, en vez de aparecer de golpe.
 * También se revela si la carga falla, para que el alt y el ícono de imagen rota no queden invisibles. Con otra URL (repetir foto)
 * `key` la remonta y vuelve a fundirse: es la señal de que la foto cambió.
 */
function PhotoImg({ url, alt }: { url: string; alt: string }) {
  const [shown, setShown] = useState(false)
  return (
    // eslint-disable-next-line @next/next/no-img-element -- vista previa de un Blob local (blob:), no pasa por el optimizador
    <img className={shown ? "ph" : "ph wait"} src={url} alt={alt} onLoad={() => setShown(true)} onError={() => setShown(true)} />
  )
}

/** Cuánto dura el «Deshacer» de «Quitar» (UI-APP-31). */
export const UNDO_REMOVE_MS = 5_000

/**
 * «Quitar» con deshacer: la foto sigue en el borrador durante la ventana, así su blob sigue referenciado; al vencer se quita del
 * borrador y se suelta. Si la pantalla se desmonta antes (el mecánico cambió de paso o salió), la quita se CONFIRMA, no se cancela:
 * ya la pidió. El borrador guardado sigue reteniendo el blob hasta que se guarde sin ella (`releasePhoto`).
 */
function useUndoRemove(commit: (id: string) => void) {
  const [pending, setPending] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingId = useRef<string | null>(null)
  const commitRef = useRef(commit)
  useEffect(() => { commitRef.current = commit })
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const id = pendingId.current
    pendingId.current = null
    if (id !== null) commitRef.current(id)
  }, [])
  const start = (id: string) => {
    if (timer.current) clearTimeout(timer.current)
    // Quitar otra foto confirma la anterior: la ventana es para la última, y la primera no puede quedarse en el borrador sin verse.
    const previous = pendingId.current
    if (previous !== null && previous !== id) commitRef.current(previous)
    pendingId.current = id
    setPending(id)
    timer.current = setTimeout(() => {
      timer.current = null
      pendingId.current = null
      setPending(null)
      commitRef.current(id)
    }, UNDO_REMOVE_MS)
  }
  const undo = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    pendingId.current = null
    setPending(null)
  }
  return { pending, start, undo }
}

/** Una foto obligatoria con nombre propio (filtros / sticker): tomar, ver, repetir o quitar. */
export function PhotoSlot({ number, label, photoId, context, error, onChange }: {
  number: number
  label: string
  photoId: string | null
  context: PhotoCaptureContext
  error?: string | undefined
  onChange: (id: string | null) => void
}) {
  const url = usePhotoUrl(photoId)
  const { capture, busy, error: captureError, clearError } = usePhotoCapture(context)
  const take = async (file: File) => {
    const previous = photoId
    const id = await capture(file)
    if (!id) return
    onChange(id)
    if (previous) void releasePhoto(previous)
  }
  const shown = error ?? captureError ?? undefined
  // «Quitar» no borra al instante: se puede deshacer 5 s (UI-APP-31). Al vencer, la foto sale del borrador y se suelta.
  const undoRemove = useUndoRemove((id) => { onChange(null); void releasePhoto(id) })
  const removing = photoId !== null && undoRemove.pending === photoId

  return (
    <div className="slot">
      <div className="sloth">
        <strong>{number} · {label}</strong>
        {/* Con la quita pendiente la foto ya no está «Lista»: se dice que se quita (no se confunde con una foto en uso). */}
        {removing ? <span className="miss">Quitando…</span> : photoId ? <span className="ok"><IconCheck />Lista</span> : <span className="miss">Falta</span>}
      </div>
      {removing ? (
        <div className="phrow" role="status">
          <span>Foto quitada.</span>
          <button type="button" className="lnk" style={{ alignSelf: "center" }} onClick={undoRemove.undo}>Deshacer</button>
        </div>
      ) : photoId ? (
        <>
          {url ? <PhotoImg key={url} url={url} alt={`Foto: ${label}`} /> : <div className="ph" style={{ minHeight: 120 }} />}
          <div className="phrow">
            <label className="btns" style={{ cursor: "pointer" }}>
              {busy ? "Guardando…" : "Repetir foto"}
              <CameraInput label={`Repetir foto de ${label}`} onFile={(file) => { void take(file) }} disabled={busy} />
            </label>
            <button type="button" className="lnk" style={{ alignSelf: "center" }} onClick={() => { if (photoId) { clearError(); undoRemove.start(photoId) } }} aria-label={`Quitar foto de ${label}`}>Quitar</button>
          </div>
        </>
      ) : (
        <label className={`camera${shown ? " bad" : ""}${busy ? " busy" : ""}`}>
          <IconCamera />
          <span>{busy ? "Guardando foto…" : "Tomar foto"}</span>
          <CameraInput label={`Tomar foto de ${label}`} onFile={(file) => { void take(file) }} disabled={busy} />
        </label>
      )}
      <FieldError message={shown} />
    </div>
  )
}

function Thumb({ photoId, index, onRemove }: { photoId: string; index: number; onRemove: (id: string) => void }) {
  const url = usePhotoUrl(photoId)
  return (
    <div className="thumb">
      {url ? <PhotoImg key={url} url={url} alt={`Foto ${index + 1} del trabajo`} /> : <div className="ph" style={{ minHeight: 120 }} />}
      <button type="button" onClick={() => onRemove(photoId)} aria-label={`Quitar foto ${index + 1}`}><IconClose /></button>
    </div>
  )
}

/** Una foto del trabajo quitada a la espera de «Deshacer»: ocupa el lugar de la miniatura (UIUX-107). */
function RemovedThumb({ onUndo }: { onUndo: () => void }) {
  return (
    <div className="phrow" role="status">
      <span>Foto quitada.</span>
      <button type="button" className="lnk" style={{ alignSelf: "center" }} onClick={onUndo}>Deshacer</button>
    </div>
  )
}

/** De 1 a 3 fotos del repuesto o la reparación (correctiva). */
export function PhotoGrid({ photoIds, max = 3, context, error, onAdd, onRemove }: {
  photoIds: string[]
  max?: number
  context: PhotoCaptureContext
  error?: string | undefined
  onAdd: (id: string) => void
  onRemove: (id: string) => void
}) {
  const { capture, busy, error: captureError } = usePhotoCapture(context)
  const shown = error ?? captureError ?? undefined
  // Como en `PhotoSlot`: la miniatura no borra al instante. Durante la ventana la foto sigue en el borrador
  // (y su blob en el teléfono) y su lugar muestra «Foto quitada · Deshacer» (UIUX-107).
  const undoRemove = useUndoRemove((id) => { onRemove(id); void releasePhoto(id) })
  const add = async (file: File) => {
    const id = await capture(file)
    if (id) onAdd(id)
  }
  return (
    <div>
      <div className="phgrid">
        {photoIds.map((id, index) => undoRemove.pending === id
          ? <RemovedThumb key={id} onUndo={undoRemove.undo} />
          : <Thumb key={id} photoId={id} index={index} onRemove={undoRemove.start} />)}
        {photoIds.length < max ? (
          <label className={`camera${shown ? " bad" : ""}${busy ? " busy" : ""}`}>
            <IconCamera />
            <span>{busy ? "Guardando foto…" : "Agregar foto"}</span>
            <CameraInput label="Agregar foto del trabajo" onFile={(file) => { void add(file) }} disabled={busy} />
          </label>
        ) : null}
      </div>
      <FieldError message={shown} />
    </div>
  )
}
