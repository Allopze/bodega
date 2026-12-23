"use client"

import * as React from "react"
import { useOperation } from "@/lib/hooks/use-operation"
import type { ActionData } from "./use-action-data"

/**
 * Una operación que cambia vínculos (vincular, cambiar, desvincular, lote).
 *
 * Es `useOperation` con dos añadidos que sólo esta familia de acciones necesita:
 *
 * - `conflict`: el servidor rechazó la operación porque alguien más cambió los vínculos de la
 *   actividad después de que la persona los vio. El mensaje ya viene redactado; lo que hay que
 *   ofrecer es recargar, no reintentar.
 * - `unchanged`: la petición repetida no cambió nada (idempotencia). No es un éxito que
 *   celebrar con «Guardado» ni un error: `onSuccess` recibe el resultado y decide qué decir.
 *
 * `pending` deshabilita los botones del llamador: un doble clic no manda dos operaciones.
 */
export function useLinkOperation() {
  const operation = useOperation()
  const { setMessage } = operation
  const [conflict, setConflict] = React.useState(false)

  function run<T>(call: () => Promise<ActionData<T>>, onSuccess: (data: T) => void) {
    setConflict(false)
    operation.run(
      async () => {
        const result = await call()
        if (result.ok) {
          const data = result.data as unknown as Record<string, unknown>
          return { ok: true, data, unchanged: data.changed === false }
        }
        if (result.conflict) setConflict(true)
        return { ok: false, message: result.message, offline: result.offline }
      },
      (result) => onSuccess(result.data as unknown as T),
    )
  }

  const reset = React.useCallback(() => {
    setConflict(false)
    setMessage("")
  }, [setMessage])

  return { pending: operation.pending, message: operation.message, conflict, run, reset }
}
