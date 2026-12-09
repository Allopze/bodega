"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * Lienzo para firmar con el dedo, un lápiz o el mouse.
 *
 * Restaurado de `cddb85d83^` (se borró el 2026-08-11 junto con la firma de la
 * entrega de EPP) y puesto al día para el plan normativo de Prevención:
 * - eventos de puntero (un solo camino para mouse, lápiz y dedo) con captura,
 *   para que el trazo no se corte al salir del borde;
 * - lienzo escalado por `devicePixelRatio`, para que la firma no salga borrosa
 *   en un teléfono;
 * - «Limpiar» de 44 px y nombre accesible en el lienzo.
 *
 * No sube nada: entrega la imagen PNG por `onChange` cuando termina un trazo,
 * y `null` al limpiar. Quien lo usa decide cuándo guardarla
 * (`components/prevention/signature-capture.tsx`).
 */
interface SignaturePadProps {
  /** Nombre accesible del lienzo, p. ej. «Firma de Juana Pérez». */
  label: string
  disabled?: boolean
  /** Alto del lienzo en px CSS. */
  height?: number
  onChange?: (png: Blob | null) => void
  className?: string
}

const STROKE = "#0f172a"

export function SignaturePad({ label, disabled = false, height = 160, onChange, className }: SignaturePadProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const drawingRef = React.useRef(false)
  const [isEmpty, setIsEmpty] = React.useState(true)
  // `toBlob` es asíncrono: cada «Limpiar» o cambio de tamaño sube la generación y
  // el blob de un trazo anterior ya no se entrega.
  const generationRef = React.useRef(0)
  const emptyRef = React.useRef(true)
  const widthRef = React.useRef<number | null>(null)
  const onChangeRef = React.useRef(onChange)
  React.useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])
  const markEmpty = React.useCallback((empty: boolean) => {
    emptyRef.current = empty
    setIsEmpty(empty)
  }, [])

  const setupCanvas = React.useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ratio = typeof window === "undefined" ? 1 : Math.max(1, window.devicePixelRatio || 1)
    const width = canvas.offsetWidth || 350
    widthRef.current = width
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.lineWidth = 2.2
    ctx.lineCap = "round"
    ctx.lineJoin = "round"
    ctx.strokeStyle = STROKE
  }, [height])

  React.useEffect(() => {
    setupCanvas()
  }, [setupCanvas])

  // Al cambiar el ancho (rotar la tablet con el diálogo abierto) el lienzo se
  // reconfigura y se vacía: un trazo escalado a otro ancho quedaría desfasado.
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      const width = canvas.offsetWidth
      if (!width || widthRef.current === null || Math.abs(width - widthRef.current) < 1) return
      generationRef.current += 1
      drawingRef.current = false
      const hadInk = !emptyRef.current
      setupCanvas()
      markEmpty(true)
      if (hadInk) onChangeRef.current?.(null)
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [setupCanvas, markEmpty])

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) return
    const ctx = event.currentTarget.getContext("2d")
    if (!ctx) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drawingRef.current = true
    const { x, y } = point(event)
    ctx.beginPath()
    ctx.moveTo(x, y)
    // Un toque sin arrastre también deja marca (iniciales, un punto).
    ctx.lineTo(x + 0.1, y + 0.1)
    ctx.stroke()
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || disabled) return
    const ctx = event.currentTarget.getContext("2d")
    if (!ctx) return
    const { x, y } = point(event)
    ctx.lineTo(x, y)
    ctx.stroke()
    if (emptyRef.current) markEmpty(false)
  }

  function finishStroke(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return
    drawingRef.current = false
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    markEmpty(false)
    const canvas = canvasRef.current
    if (!canvas || !onChange) return
    const generation = ++generationRef.current
    canvas.toBlob((blob) => {
      // Un «Limpiar» o un cambio de tamaño posterior invalida este blob.
      if (generation !== generationRef.current || emptyRef.current) return
      onChangeRef.current?.(blob)
    }, "image/png")
  }

  function handleClear() {
    generationRef.current += 1
    setupCanvas()
    markEmpty(true)
    onChange?.(null)
  }

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="relative overflow-hidden rounded-md border border-[var(--color-border)] bg-white">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={isEmpty ? `${label}: sin firmar` : `${label}: firmado`}
          style={{ height }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={cn("block w-full touch-none", disabled ? "cursor-not-allowed opacity-50" : "cursor-crosshair")}
        />
        {isEmpty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[var(--color-text-subtle)]">
            Firma aquí con el dedo o el mouse
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={handleClear} disabled={isEmpty || disabled}>
          Limpiar
        </Button>
        {!isEmpty && <span className="text-xs font-medium text-[var(--color-success-ink)]">Trazo listo</span>}
      </div>
    </div>
  )
}
