"use client"

import * as React from "react"
import { Warning } from "@phosphor-icons/react"

const BUTTON = "overflow-hidden rounded border border-[var(--color-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"

/**
 * Una foto de respaldo servida por `/api/mantencion/fotos/{id}`. Si el archivo no carga (404, 5xx, sin red) no se pinta
 * su `alt` sobre el recuadro ni se abre un visor roto: se dice «No se pudo cargar la foto» y se ofrece «Reintentar»,
 * que vuelve a pedir la misma ruta con `?v=` para saltarse la caché (UIUX-109). «Sin foto» queda para lo que la base
 * nunca tuvo, que no es lo mismo: una foto que existe y no carga no es una foto que falta.
 */
export function PhotoThumb({
  photoId,
  alt,
  imgClassName,
  onOpen,
  buttonLabel,
  buttonClassName = BUTTON,
}: {
  photoId: string
  /** Texto alternativo de la imagen. Vacío cuando el botón que la envuelve ya la nombra. */
  alt: string
  imgClassName: string
  /** Si se pasa, la miniatura es un botón que amplía la foto. */
  onOpen?: () => void
  /** Nombre accesible de ese botón. */
  buttonLabel?: string
  buttonClassName?: string
}) {
  const [failed, setFailed] = React.useState(false)
  const [attempt, setAttempt] = React.useState(0)

  if (failed) {
    return (
      <span
        role="status"
        className="inline-flex flex-wrap items-center gap-1 text-2xs font-medium text-[var(--color-warning-ink)]"
      >
        <Warning size={12} weight="bold" aria-hidden />
        No se pudo cargar la foto
        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); setFailed(false); setAttempt((value) => value + 1) }}
          className="min-h-11 font-medium text-[var(--color-primary-ink)] underline underline-offset-2 md:min-h-0"
        >
          Reintentar
        </button>
      </span>
    )
  }

  const image = (
    // eslint-disable-next-line @next/next/no-img-element -- la foto la sirve una ruta de la API con sesión, no el optimizador
    <img
      src={`/api/mantencion/fotos/${photoId}${attempt ? `?v=${attempt}` : ""}`}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={imgClassName}
    />
  )

  if (!onOpen) return image
  return (
    <button
      type="button"
      onClick={(event) => { event.stopPropagation(); onOpen() }}
      className={buttonClassName}
      aria-label={buttonLabel}
    >
      {image}
    </button>
  )
}
