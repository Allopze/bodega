import { cn } from "@/lib/utils"

export interface OperationMessageState {
  message?: string
  /** Lo expone `useOperation`. Sin tono se asume el peor caso: es un error. */
  messageTone?: "success" | "error" | "neutral"
}

const TONE_CLASS = {
  success: "text-[var(--color-success-ink)]",
  error: "text-[var(--color-danger-ink)]",
  neutral: "text-[var(--color-text-muted)]",
} as const

/**
 * Resultado de una operación (guardar, aprobar, cerrar) delante del formulario.
 *
 * UIUX-26: el patrón anterior —`<p role="status" className="text-sm">`— pintaba
 * un rechazo del servidor igual que el texto del diálogo y lo anunciaba como
 * `status` (cortés, no interrumpe), así que quien miraba el botón «Guardar» no
 * notaba que había fallado. Aquí el error va en `role="alert"` y con el token
 * `-ink` (regla 8); el éxito, en `role="status"`.
 *
 * No emite toast: el aviso vive junto al botón que lo produjo y duplicarlo en
 * la esquina era el segundo defecto del mismo hallazgo.
 */
export function OperationMessage({
  operation,
  className,
}: {
  operation: OperationMessageState
  className?: string
}) {
  const { message } = operation
  if (!message) return null
  const tone = operation.messageTone ?? "error"
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      className={cn("text-sm", TONE_CLASS[tone], className)}
    >
      {message}
    </p>
  )
}
