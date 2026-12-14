"use client"

import * as React from "react"
import { nanoid } from "@/lib/id"
import { readClientSubmissionId } from "@/lib/services/client-submission"

/**
 * Id del envío de un formulario que mueve stock (`lib/services/client-submission.ts`).
 *
 * Se genera en el primer envío —no al renderizar: así el HTML del servidor y el
 * del navegador coinciden— y se repite en cada reintento hasta que el servidor
 * confirma. Si la señal se cae después de guardar, el reintento lleva el mismo
 * id y el servidor devuelve lo ya registrado en vez de moverlo dos veces.
 *
 *   const submission = useClientSubmissionId()
 *   useFormAction(async (prev, formData) => {
 *     submission.stamp(formData)
 *     const result = await action(prev, formData)
 *     if (result.ok) submission.rotate()   // el formulario sigue montado para otro registro
 *     return result
 *   })
 */
export function useClientSubmissionId() {
  const current = React.useRef<string | null>(null)
  return React.useMemo(() => ({
    /** Agrega `clientSubmissionId` al envío; el mismo hasta que se llame a `rotate`. */
    stamp(formData: FormData) {
      current.current ??= nanoid()
      formData.set("clientSubmissionId", current.current)
    },
    /** El id en uso, o `null` si aún no se estampó: es lo que se guarda en el borrador local. */
    peek(): string | null {
      return current.current
    },
    /** Retoma el id de un borrador restaurado (mismo registro tras recargar). Ignora uno malformado o si ya hay uno en uso. */
    adopt(id: string | null | undefined) {
      const valid = readClientSubmissionId(id)
      if (valid) current.current ??= valid
    },
    /** El registro quedó confirmado: el próximo envío es otro registro. */
    rotate() {
      current.current = null
    },
  }), [])
}
