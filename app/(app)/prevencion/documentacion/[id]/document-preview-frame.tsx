"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"

type PreviewState = "checking" | "ready" | "missing" | "denied" | "error"

/**
 * Vista previa del archivo vigente. GOB-16: cuando el archivo no estaba en el
 * almacenamiento, el iframe pintaba el JSON de error de la ruta
 * (`{"error":"Archivo no encontrado"}`). Ahora se consulta antes
 * (`?check=1`, que no registra una visualización) y sólo se incrusta el archivo
 * si existe; si no, se explica en español y se ofrece reintentar.
 */
export function DocumentPreviewFrame({ documentId, fileName }: { documentId: string; fileName: string }) {
  const src = `/api/prevencion/documentacion/${documentId}`
  const [state, setState] = useState<PreviewState>("checking")
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setState("checking")
    fetch(`${src}?check=1`, { cache: "no-store" })
      .then((response) => {
        if (cancelled) return
        if (response.ok) setState("ready")
        else if (response.status === 404 || response.status === 410) setState("missing")
        else if (response.status === 401 || response.status === 403) setState("denied")
        else setState("error")
      })
      .catch(() => { if (!cancelled) setState("error") })
    return () => { cancelled = true }
  }, [src, attempt])

  if (state === "ready") {
    return (
      <div className="overflow-hidden rounded-md border border-(--color-border) bg-(--color-chrome)">
        {/* La ruta del archivo es la única incrustable de la plataforma
            (`frame-ancestors 'self'`, UIUX-64). Sin `sandbox` (M21): Chrome no
            pinta su visor de PDF dentro de un iframe con sandbox. Lo que
            contiene ya está acotado en la respuesta: sólo PDF e imagen
            rasterizada van `inline`, con `nosniff` y la CSP de la plataforma. */}
        <iframe title={`Previsualización de ${fileName}`} src={src} className="h-[28rem] w-full" />
      </div>
    )
  }

  const message =
    state === "checking"
      ? "Cargando vista previa…"
      : state === "missing"
        ? "No se pudo abrir el archivo: el documento está registrado pero el archivo no está en el almacenamiento. Avisa a TI para que lo recupere."
        : state === "denied"
          ? "No tienes permiso para ver este archivo."
          : "No se pudo cargar la vista previa. Puedes reintentar o descargar el archivo."

  return (
    <div
      role={state === "checking" ? "status" : "alert"}
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-(--color-border) bg-(--color-chrome) px-4 py-3 text-sm text-[var(--color-text-subtle)]"
    >
      <span>{message}</span>
      {state === "missing" || state === "error" ? (
        <Button type="button" variant="secondary" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setAttempt((n) => n + 1)}>
          Reintentar
        </Button>
      ) : null}
    </div>
  )
}
