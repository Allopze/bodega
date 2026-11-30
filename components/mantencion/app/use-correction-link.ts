"use client"

import { useEffect, useState } from "react"

/**
 * `/m/mantencion?corregir=<registro>` (jefatura llega aquí después de anular un
 * registro): abre un registro nuevo con `correctsRecordId`. El tipo, el equipo y la
 * OT pueden venir en el mismo enlace (`tipo=P|C`, `equipo=<id>`, `ot=<id>`); si no, se
 * buscan entre los registros propios del catálogo. Se lee de la URL en el cliente
 * (no del servidor) para que funcione también con el HTML guardado sin señal.
 */
export interface CorrectionLink {
  recordId: string
  kind: "P" | "C" | null
  vehicleId: string | null
  /** La OT del registro anulado: la corrección nace imputada a ella (UI-APP-11). */
  workOrderId: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function readCorrectionLink(search: string): CorrectionLink | null {
  const params = new URLSearchParams(search)
  const recordId = params.get("corregir")
  if (!recordId || !UUID.test(recordId)) return null
  const kind = params.get("tipo")
  const vehicleId = params.get("equipo")
  const workOrderId = params.get("ot")
  return {
    recordId,
    kind: kind === "P" || kind === "C" ? kind : null,
    vehicleId: vehicleId && vehicleId.length <= 64 ? vehicleId : null,
    workOrderId: workOrderId && UUID.test(workOrderId) ? workOrderId : null,
  }
}

export function useCorrectionLink(): { link: CorrectionLink | null; clear: () => void } {
  const [link, setLink] = useState<CorrectionLink | null>(null)
  useEffect(() => { setLink(readCorrectionLink(window.location.search)) }, [])
  const clear = () => {
    setLink(null)
    try {
      const url = new URL(window.location.href)
      for (const key of ["corregir", "tipo", "equipo", "ot"]) url.searchParams.delete(key)
      // Se conserva el `history.state` del router: sin `__NA` Next recarga la página al volver por el historial (UI-APP-2).
      window.history.replaceState(window.history.state, "", url.pathname + (url.search || "") + url.hash)
    } catch { /* sin historial */ }
  }
  return { link, clear }
}
