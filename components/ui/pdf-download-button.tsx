"use client"

import { FilePdf } from "@phosphor-icons/react"
import { Button, type ButtonProps } from "@/components/ui/button"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"

/** Mensaje cuando el servidor no dice por qué falló (o responde algo que no es `{ error }` en JSON). */
export const PDF_ERROR_MESSAGE = "No se pudo generar el PDF. Inténtalo de nuevo."

const FALLBACK_FILENAME = "documento.pdf"

export interface PdfDownloadButtonProps {
  /** Ruta GET que responde el PDF (`Content-Disposition: attachment`). */
  href: string
  label?: string
  /** Rótulo mientras Chromium genera el documento. */
  pendingLabel?: string
  /** Nombre accesible completo cuando el rótulo visible es corto (debe contener el rótulo: WCAG 2.5.3). */
  ariaLabel?: string
  /** Nombre del archivo; si no se pasa, el que trae la respuesta. */
  fileName?: string
  variant?: ButtonProps["variant"]
  size?: ButtonProps["size"]
  className?: string
}

/**
 * El comportamiento de «Descargar PDF» sin el botón: para ofrecerlo como ítem de un menú («Más acciones») con el
 * mismo estado de carga y el mismo manejo de errores (integración de la crítica de UI, 2026-12-01).
 */
export function usePdfDownload(href: string, fileName?: string): { pending: boolean; download: () => void } {
  const { pending, run } = useOperation()

  function download() {
    run(
      async () => {
        try {
          const response = await fetch(href)
          if (!response.ok) {
            return { ok: false, message: (await errorMessage(response)) ?? PDF_ERROR_MESSAGE }
          }
          const name = fileName ?? filenameFrom(response.headers.get("Content-Disposition")) ?? FALLBACK_FILENAME
          saveBlob(await response.blob(), name)
          return { ok: true }
        } catch {
          // Sin conexión o respuesta ilegible: el mismo aviso que un 5xx, con su propio texto.
          return { ok: false, message: PDF_ERROR_MESSAGE }
        }
      },
      // Descargar no deja un «Guardado correctamente.» que mostrar: el aviso sólo es del error.
      () => undefined,
      (result) => toast.error(result.message ?? PDF_ERROR_MESSAGE),
    )
  }

  return { pending, download }
}

/**
 * «Descargar PDF» de una OT, un registro o un informe. Chromium tarda varios segundos en
 * generar el documento: como enlace plano no se veía nada, la persona volvía a pulsar y se
 * renderizaban (y auditaban) varios PDF. Este botón pide el archivo, muestra el estado de
 * carga y, si falla, avisa con el mensaje del servidor en vez de bajar un texto de error
 * como si fuera el PDF (UI-IMP-1).
 */
export function PdfDownloadButton({
  href,
  label = "Descargar PDF",
  pendingLabel = "Generando…",
  ariaLabel,
  fileName,
  variant = "secondary",
  size = "sm",
  className,
}: PdfDownloadButtonProps) {
  const { pending, download } = usePdfDownload(href, fileName)

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      loading={pending}
      onClick={download}
      aria-label={ariaLabel}
    >
      {pending ? (
        pendingLabel
      ) : (
        <>
          <FilePdf className="h-4 w-4 mr-1 shrink-0" aria-hidden />
          {label}
        </>
      )}
    </Button>
  )
}

/** El servidor responde `{ error }` en JSON; si responde texto o nada, no hay mensaje que mostrar. */
async function errorMessage(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json()
    if (body && typeof body === "object" && "error" in body && typeof body.error === "string" && body.error.trim()) {
      return body.error
    }
  } catch {
    // Cuerpo que no es JSON: se usa el mensaje genérico.
  }
  return null
}

/** Nombre que trae `Content-Disposition` (RFC 5987 primero, como lo escribe `encodeContentDisposition`). */
function filenameFrom(header: string | null): string | null {
  if (!header) return null
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1]
  if (utf8) {
    try {
      return decodeURIComponent(utf8.trim())
    } catch {
      // Codificación rota: se prueba el nombre ASCII.
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? null
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Algunos navegadores todavía leen el blob tras el clic: se libera con margen.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
