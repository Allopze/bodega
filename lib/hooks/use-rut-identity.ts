"use client"

import * as React from "react"
import { toast } from "@/lib/toast"

export type RutIdentityResult<T> =
  | { ok: true; matched: T }
  | { ok: false; message?: string }

export interface RutIdentityOptions<T> {
  /** Resuelve un RUT contra su backend (server action o fetch). */
  verify: (rut: string) => Promise<RutIdentityResult<T>>
  /** Restaura un match previo (caché offline), si existe. */
  loadMatched?: () => Promise<T | null>
  /** Antes de cada verificación (limpiar estado derivado, faena, etc.). */
  onBeforeVerify?: () => void
  /** Tras un match exitoso (persistir caché, cambiar faena, fijar RUT). */
  onMatched?: (matched: T) => void | Promise<void>
  /** Al editar el RUT, descarta el match anterior (comportamiento TAE). */
  clearMatchedOnEdit?: boolean
  /** Avisar el éxito con un toast (por defecto sí). El PPA ya lo muestra en pantalla. */
  announceSuccess?: boolean
  /**
   * Id fijo de los avisos de error. Con él, un nuevo intento REEMPLAZA al aviso
   * anterior en vez de apilarse, y una verificación lograda lo retira: un error
   * de RUT ya resuelto no debe seguir encima de «Verificado» (A13). Sin id, cada
   * aviso es independiente (carga de combustible).
   */
  toastId?: string
  messages?: {
    success?: string
    notFound?: string
    error?: string | (() => string)
  }
}

/**
 * Máquina compartida de verificación de identidad por RUT: entrada →
 * verificando → match/error, con toasts y reset. Antes PPA y TAE tenían cada
 * uno su versión del mismo esqueleto con backends distintos (server action vs
 * fetch offline); las particularidades quedan en los wrappers vía callbacks.
 */
export function useRutIdentity<T>({
  verify,
  loadMatched,
  onBeforeVerify,
  onMatched,
  clearMatchedOnEdit = false,
  announceSuccess = true,
  toastId,
  messages,
}: RutIdentityOptions<T>) {
  const [rut, setRut] = React.useState("")
  const [verifying, setVerifying] = React.useState(false)
  const [matched, setMatched] = React.useState<T | null>(null)

  React.useEffect(() => {
    if (!loadMatched) return
    let cancelled = false
    void loadMatched().then((cached) => {
      if (!cancelled && cached) setMatched(cached)
    })
    return () => { cancelled = true }
  }, [loadMatched])

  const updateRut = React.useCallback(
    (value: string) => {
      setRut(value)
      if (clearMatchedOnEdit && matched) setMatched(null)
    },
    [clearMatchedOnEdit, matched],
  )

  /** `true` si el RUT quedó verificado: «Continuar» lo usa para seguir sin otro toque (PPA-3). */
  const verifyRut = React.useCallback(async (): Promise<boolean> => {
    if (!rut || verifying) return false
    // Sin `toastId` el aviso se emite exactamente como antes (sin segundo argumento).
    const errorOptions: [] | [{ id: string }] = toastId ? [{ id: toastId }] : []
    setVerifying(true)
    setMatched(null)
    onBeforeVerify?.()
    try {
      const result = await verify(rut)
      if (result.ok) {
        setMatched(result.matched)
        if (toastId) toast.dismiss(toastId)
        if (announceSuccess) toast.success(messages?.success ?? "Identidad verificada")
        await onMatched?.(result.matched)
        return true
      }
      toast.error(result.message ?? messages?.notFound ?? "No se encontró el trabajador.", ...errorOptions)
      return false
    } catch {
      const fallback = messages?.error
      toast.error(typeof fallback === "function" ? fallback() : (fallback ?? "Error al verificar el RUT"), ...errorOptions)
      return false
    } finally {
      setVerifying(false)
    }
  }, [rut, verifying, verify, onBeforeVerify, onMatched, messages, announceSuccess, toastId])

  const clear = React.useCallback(() => {
    setMatched(null)
    setRut("")
  }, [])

  const resetMatch = React.useCallback(() => {
    setMatched(null)
  }, [])

  /** Repone RUT y match guardados (borrador de la pestaña), sin pasar por el servidor. */
  const restore = React.useCallback((restoredRut: string, restoredMatch: T | null) => {
    setRut(restoredRut)
    setMatched(restoredMatch)
  }, [])

  return { rut, setRut: updateRut, verifying, matched, verify: verifyRut, clear, resetMatch, restore }
}
