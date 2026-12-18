import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
// `/dist/ssr`: `Button` también lo importan los Server Components, y el índice raíz de Phosphor usa contexto de cliente.
import { Check } from "@phosphor-icons/react/dist/ssr"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { DoneAnnouncer } from "./done-announcer"

const buttonVariants = cva(
  [
    "inline-flex items-center justify-center gap-2 whitespace-nowrap",
    "font-sans font-medium text-xs leading-[var(--leading-label)]",
    "rounded-[var(--radius-md)]",
    "cursor-pointer",
    "pointer-coarse:min-h-11",
    "transition-[background-color,box-shadow,border-color,color] duration-(--duration-fast) ease-out",
    "motion-safe:active:scale-[0.98]",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color-mix(in_srgb,var(--color-primary)_35%,transparent)]",
    "disabled:pointer-events-none disabled:opacity-45",
  ],
  {
    variants: {
      variant: {
        primary: [
          "bg-[var(--color-primary)] text-white",
          "hover:bg-[var(--color-primary-strong)]",
        ],
        secondary: [
          "bg-[var(--color-surface)] text-[var(--color-text)]",
          "border border-[var(--color-border-control)]",
          "hover:bg-[var(--color-surface-2)] hover:border-[var(--color-border-control-hover)]",
        ],
        ghost: [
          "text-[var(--color-text-muted)]",
          "hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]",
        ],
        destructive: [
          "bg-[var(--color-danger)] text-white",
          "hover:bg-[var(--color-danger-ink)]",
        ],
        // Acción destructiva de bajo peso (retirar, cancelar): sin relleno hasta el hover. Antes
        // cada pantalla la reconstruía con una clase local sobre `ghost`.
        "ghost-danger": [
          "text-[var(--color-danger-ink)]",
          "hover:bg-[var(--color-danger-tint)] hover:text-[var(--color-danger-ink)]",
        ],
        signal: [
          "bg-[var(--color-signal-tint)] text-[var(--color-signal-ink)]",
          "border border-[var(--color-signal-line)]",
          "hover:bg-[var(--color-signal-line)]",
        ],
        link: [
          "text-[var(--color-primary-ink)] underline-offset-4",
          "hover:underline",
          "p-0 h-auto",
        ],
      },
      size: {
        sm:        "h-11 px-2.5 text-xs sm:h-[30px]",
        default:   "h-11 px-3 text-xs sm:h-[34px] sm:px-[10px]",
        lg:        "h-11 px-4 text-xs sm:h-[38px]",
        icon:      "h-11 w-11 p-0 sm:h-[34px] sm:w-[34px] pointer-coarse:min-w-11",
        "icon-sm": "h-11 w-11 p-0 sm:h-[30px] sm:w-[30px] pointer-coarse:min-w-11",
        // 44 px también en escritorio: es lo único que estas dos tallas agregan
        // sobre `icon`/`icon-sm` (antes eran idénticas a ellas y la documentación
        // prometía un blanco táctil que en desktop no existía).
        "icon-mobile":    "h-11 w-11 p-0",
        "icon-mobile-sm": "h-11 w-11 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  loading?: boolean
  /**
   * «✓ Guardado»: reemplaza el contenido por un check y `doneLabel` con un fundido de opacidad
   * (DESIGN.md § Motion › Éxito). Pásalo siempre como booleano (`done={op.justSucceeded}`), también
   * en `false`: así el botón apila el contenido original y el check en la misma celda y su ancho no
   * salta. Sin la prop, el botón se pinta exactamente como antes. `loading` gana sobre `done`.
   * Úsalo cuando la persona se queda en la misma vista; si el resultado sale de la vista (cierra
   * un diálogo, navega), el aviso es un toast (AGENTS.md, «Form Operation Pattern»).
   */
  done?: boolean
  /** Texto del estado `done`. En las tallas `icon*` sólo se anuncia (el check va solo). */
  doneLabel?: string
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild = false, loading = false, done, doneLabel = "Guardado", disabled, children, ...props },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button"
    // `done` sólo actúa en un botón propio: con `asChild` el hijo es quien se pinta y `Slot` no admite
    // envolverlo. Quien pasa `done` (aunque sea `false`) recibe la estructura apilada desde el primer
    // render, para que alternarlo no cambie el ancho ni vuelva a montar el contenido.
    const stacked = done !== undefined && !asChild
    const showDone = stacked && done && !loading
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || loading}
        aria-busy={loading}
        suppressHydrationWarning
        {...props}
      >
        {stacked ? (
          <DoneStack
            showDone={showDone}
            doneLabel={doneLabel}
            iconOnly={typeof size === "string" && size.startsWith("icon")}
          >
            {loading && <LoadingSpinner />}
            {children}
          </DoneStack>
        ) : loading ? (
          <>
            <LoadingSpinner />
            {children}
          </>
        ) : (
          children
        )}
      </Comp>
    )
  }
)
Button.displayName = "Button"

/**
 * Contenido original y estado «hecho» apilados en una sola celda de grilla: el botón mide siempre el
 * mayor de los dos, así que el fundido no lo ensancha ni lo encoge. La capa de contenido no se oculta
 * a las tecnologías de apoyo (el nombre del botón no cambia a «Guardado»); el aviso lo da
 * `DoneAnnouncer` por la región global de `lib/a11y/announce.ts`, fuera del botón.
 */
function DoneStack({
  showDone,
  doneLabel,
  iconOnly,
  children,
}: {
  showDone: boolean
  doneLabel: string
  iconOnly: boolean
  children: React.ReactNode
}) {
  const layer =
    "col-start-1 row-start-1 inline-flex items-center justify-center gap-2 " +
    "transition-[opacity,visibility] duration-(--duration-fast) ease-out"
  return (
    <span className="grid items-center justify-items-center">
      <span className={cn(layer, showDone && "opacity-0")}>{children}</span>
      <span aria-hidden className={cn(layer, showDone ? "opacity-100" : "invisible opacity-0")}>
        <Check size={14} weight="bold" />
        {!iconOnly && doneLabel}
      </span>
      <DoneAnnouncer active={showDone} label={doneLabel} />
    </span>
  )
}

function LoadingSpinner() {
  return (
    <svg
      className="animate-spin h-3.5 w-3.5"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      aria-hidden
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  )
}

export { Button, buttonVariants }
