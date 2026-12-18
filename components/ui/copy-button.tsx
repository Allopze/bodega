"use client"

import * as React from "react"
import { Copy } from "@phosphor-icons/react"
import { Button, type ButtonProps } from "@/components/ui/button"
import { SUCCESS_HOLD_MS } from "@/lib/motion"
import { toast } from "@/lib/toast"

const DEFAULT_ERROR_MESSAGE = "No se pudo copiar al portapapeles. Selecciona el texto y cópialo a mano."

export interface CopyButtonProps
  extends Omit<ButtonProps, "children" | "onClick" | "type" | "value" | "asChild" | "loading" | "done" | "doneLabel"> {
  /** Lo que se escribe en el portapapeles. Vacío, el botón queda deshabilitado: no hay nada que copiar. */
  value: string
  /** Texto del botón (por defecto «Copiar»). Con `iconOnly` es el `aria-label`. */
  label?: string
  /** Lo que se ve y se anuncia durante `SUCCESS_HOLD_MS` tras copiar (por defecto «Copiado»). */
  copiedLabel?: string
  /** Sólo el ícono, con `label` como nombre accesible. Pasa a la talla `icon-sm` si no se indica otra. */
  iconOnly?: boolean
  /** Mensaje del toast cuando el navegador rechaza la copia. */
  errorMessage?: string
  /** Se llama tras copiar. Útil para quien enseña además su propio aviso (p. ej. un texto de ayuda). */
  onCopied?: () => void
  /**
   * Se llama si la copia falla. Al darlo, el toast de error por defecto NO sale: quien lo pasa ya
   * muestra su propio aviso (p. ej. una página pública con instrucciones alternativas).
   */
  onError?: (error: unknown) => void
}

/**
 * Botón «Copiar» con confirmación en el propio botón: el ícono y el texto pasan a «✓ Copiado»
 * durante `SUCCESS_HOLD_MS` y `Button` lo anuncia por la región global de `lib/a11y/announce.ts`; el toast queda para el
 * error. No agrega un toast de éxito: la persona sigue mirando el botón.
 *
 *   <CopyButton value={url} label="Copiar enlace" />
 *   <CopyButton value={code} iconOnly label="Copiar código" variant="ghost" />
 */
export function CopyButton({
  value,
  label = "Copiar",
  copiedLabel = "Copiado",
  iconOnly = false,
  errorMessage = DEFAULT_ERROR_MESSAGE,
  onCopied,
  onError,
  variant = "secondary",
  size,
  disabled,
  ...props
}: CopyButtonProps) {
  const [copied, setCopied] = React.useState(false)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const clearTimer = React.useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }, [])
  React.useEffect(() => clearTimer, [clearTimer])

  // Si el texto a copiar cambia (otra opción, otro enlace), el «Copiado» anterior ya no dice la verdad.
  React.useEffect(() => {
    clearTimer()
    setCopied(false)
  }, [value, clearTimer])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
    } catch (error) {
      clearTimer()
      setCopied(false)
      if (onError) onError(error)
      else toast.error(errorMessage)
      return
    }
    clearTimer()
    setCopied(true)
    timer.current = setTimeout(() => {
      timer.current = null
      setCopied(false)
    }, SUCCESS_HOLD_MS)
    onCopied?.()
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size ?? (iconOnly ? "icon-sm" : "sm")}
      disabled={disabled || value === ""}
      aria-label={iconOnly ? label : undefined}
      onClick={copy}
      done={copied}
      doneLabel={copiedLabel}
      {...props}
    >
      <Copy size={iconOnly ? 15 : 14} aria-hidden />
      {!iconOnly && label}
    </Button>
  )
}
