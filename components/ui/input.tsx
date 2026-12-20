"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, error, onWheel, ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        // Un scroll con el cursor encima de un `type="number"` cambia su valor
        // sin que el usuario lo advierta — y donde hay autoguardado, lo
        // persiste. Quitar el foco desactiva ese comportamiento del navegador;
        // si el input no estaba enfocado, `blur()` es un no-op.
        onWheel={(event) => {
          if (type === "number") event.currentTarget.blur()
          onWheel?.(event)
        }}
        className={cn(
          "flex h-11 sm:h-[34px] pointer-coarse:min-h-11 w-full rounded-[var(--radius-md)]",
          "border border-[var(--color-border-control)]",
          "bg-[var(--color-surface)] px-[10px] py-1.5",
          // iOS Safari hace zoom automático al enfocar un input con font-size
          // menor a 16px (rompe el layout en mobile). 16px en mobile, 12px
          // cuando el shell ya tiene más espacio y cabe el texto compacto.
          // `text-[1rem]` y no `text-base`: en esta escala `text-base` mide
          // 15px y el zoom ocurría igual (lo detectó la E2E del buscador de
          // Mis pendientes, 2026-11-07). `max-sm` y `pointer-coarse` ganan a
          // un `text-xs`/`text-sm` del llamador; en escritorio manda `sm:text-xs`.
          "font-sans text-[1rem] sm:text-xs max-sm:text-[1rem] pointer-coarse:text-[1rem] text-[var(--color-text)] font-medium",
          // El valor va en `font-medium`; el ejemplo en regular, para que un
          // campo vacío no parezca lleno («Nombre requerido» sobre «monogas»).
          "placeholder:text-[var(--color-text-subtle)] placeholder:font-normal",
          "transition-[border-color,box-shadow] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
          "hover:border-[var(--color-border-control-hover)]",
          "focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-line)]",
          "disabled:cursor-not-allowed disabled:opacity-50 disabled:bg-[var(--color-surface-2)] disabled:hover:border-[var(--color-border-control)]",
          "read-only:bg-[var(--color-surface-2)] read-only:cursor-default read-only:hover:border-[var(--color-border-control)]",
          error && "border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:ring-[var(--color-danger-line)]",
          className,
        )}
        aria-invalid={error}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
