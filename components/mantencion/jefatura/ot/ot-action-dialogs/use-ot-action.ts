"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"

/** Datos que viajan con toda acción sobre una OT existente. */
export interface OtBase {
  workOrderId: string
  expectedVersion: number
}

export interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  base: OtBase
  folio: string
}

/** Aviso cuando otra sesión cambió la OT mientras el diálogo estaba abierto (UI-OT-2): el diálogo no reenvía solo. */
export const STALE_OPEN_NOTICE = "La orden cambió mientras la tenías abierta. Cierra este cuadro y vuelve a abrirlo para ver lo nuevo."

/**
 * Corre una acción de la OT: el error queda dentro del diálogo, que sigue abierto con lo escrito; el éxito avisa con
 * un toast, cierra y refresca la página con la versión nueva. El diálogo guarda la versión con que se abrió
 * (`useFrozenBase`): si otra sesión la cambió, el reenvío no pasa en silencio con la versión nueva. Ante ese conflicto
 * se refresca la página y el aviso dice que hay que cerrar y volver a abrir.
 */
function useOtAction(onDone: () => void) {
  const router = useRouter()
  const operation = useOperation()
  const run = (call: () => Promise<OperationResult>, okMessage: string) => {
    operation.run(
      call,
      (result) => {
        toast.success(result.message ?? okMessage)
        onDone()
        router.refresh()
      },
      (result) => {
        if (/otra sesi[oó]n/i.test(result.message ?? "")) {
          operation.setMessage(STALE_OPEN_NOTICE)
          router.refresh()
        }
      },
    )
  }
  return { ...operation, run }
}

/** La base de la OT tal como estaba al abrir el diálogo: un conflicto posterior no la cambia (UI-OT-2). */
function useFrozenBase(base: OtBase): OtBase {
  const [frozen] = React.useState(base)
  return frozen
}

/**
 * Descarte con texto escrito (UI-OT-6): Esc o un clic fuera no cierran un diálogo con texto sin preguntar. Devuelve lo
 * que el diálogo necesita para pedir confirmación con `DiscardConfirm`.
 */
export function useDiscardGuard(dirty: boolean, close: () => void, pending: boolean) {
  const [asking, setAsking] = React.useState(false)
  const requestClose = () => {
    if (pending) return
    if (dirty) setAsking(true)
    else close()
  }
  return { asking, setAsking, requestClose }
}

export { useFrozenBase, useOtAction }
