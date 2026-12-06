import type { CSSProperties } from "react"
import { toast as sonnerToast } from "sonner"
import { userFacingErrorText } from "@/lib/user-facing-error"

/**
 * Duración de un error. Un fallo de guardado se informa en una esquina mientras
 * la persona mira el teclado o la máquina: a los 5 s creía que se había
 * guardado. Ocho alcanzan para leerlo sin que el aviso se quede para siempre
 * sobre la pantalla; lo que exige una decisión usa `toast.errorPersistent`.
 */
export const DEFAULT_TOAST_DURATION = 8000

/** Lo que dura un error que no se cierra solo. Sonner lo trata como «sin cuenta atrás». */
export const PERSISTENT_TOAST_DURATION = Infinity

const FALLBACK_ERROR_MESSAGE = "No se pudo completar la acción. Intenta nuevamente."

/** Un aviso persistente no tiene cuenta atrás que mostrar: la barra no se queda a medias. */
function progressStyle(duration: number, style?: CSSProperties): CSSProperties {
  const progress = Number.isFinite(duration) ? `${duration}ms` : "0ms"
  return { "--progress-duration": progress, ...style } as CSSProperties
}

function safeErrorMessage(message: Parameters<typeof sonnerToast.error>[0]): Parameters<typeof sonnerToast.error>[0] {
  return typeof message === "string" ? userFacingErrorText(message) ?? FALLBACK_ERROR_MESSAGE : message
}

/**
 * Wrapper sobre sonner:
 * - `toast.error` dura DEFAULT_TOAST_DURATION ms, trae botón de cierre propio
 *   (≥ 44 px en móvil, ver `components/ui/app-toaster.tsx`) y se puede
 *   descartar deslizando. Sonner pausa la cuenta atrás con el puntero encima y
 *   con la pestaña en segundo plano, así que el aviso no se cierra mientras se
 *   lee; muestra una barra de progreso con el tiempo restante.
 * - `toast.errorPersistent` no se cierra solo: para el error que la persona
 *   tiene que atender (sin conexión, un envío que quedó a medias).
 * - Los de éxito/info/warning conservan la duración por defecto del Toaster (4000ms).
 * Importar siempre desde aquí, no de "sonner".
 */
const error: typeof sonnerToast.error = (message, options) => {
  const duration = options?.duration ?? DEFAULT_TOAST_DURATION
  return sonnerToast.error(safeErrorMessage(message), {
    ...options,
    duration,
    closeButton: true,
    style: progressStyle(duration, options?.style),
  })
}

/**
 * Error que no desaparece hasta que la persona lo cierra. Para lo que no se
 * resuelve solo y no puede perderse de vista: sin red, un rechazo que obliga a
 * corregir un dato antes de reintentar.
 */
const errorPersistent: typeof sonnerToast.error = (message, options) => {
  const duration = options?.duration ?? PERSISTENT_TOAST_DURATION
  return sonnerToast.error(safeErrorMessage(message), {
    ...options,
    duration,
    closeButton: true,
    style: progressStyle(duration, options?.style),
  })
}

export type ToastApi = typeof sonnerToast & { errorPersistent: typeof sonnerToast.error }

export const toast: ToastApi = Object.assign(
  ((...args: Parameters<typeof sonnerToast>) => sonnerToast(...args)) as typeof sonnerToast,
  sonnerToast,
  { error, errorPersistent },
)
