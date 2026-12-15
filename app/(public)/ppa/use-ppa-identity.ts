"use client"

import * as React from "react"
import { useRutIdentity, type RutIdentityResult } from "@/lib/hooks/use-rut-identity"
import { describeRutProblem } from "@/lib/rut"
import { toast } from "@/lib/toast"
import { findWorkerByRutAction } from "./actions"

/**
 * Id fijo del aviso de error de la verificación por RUT: un intento nuevo
 * reemplaza al anterior y verificar bien (o pasar a modo manual) lo retira, así
 * un error ya resuelto no queda encima de «Verificado: …» (A13).
 */
export const PPA_RUT_TOAST_ID = "ppa-rut"

export interface MatchedWorker {
  id: string
  name: string
  rut: string | null
  position: string | null
}

/** Match de PPA con la faena que resuelve el servidor (no se expone en la UI). */
export interface PpaMatchedWorker extends MatchedWorker {
  worksiteId: string
}

/** Lo que se conserva de la identidad al recargar: nunca el enlace ni la faena acreditada. */
export interface SavedPpaIdentity {
  manual: boolean
  rutSearch: string
  workerId: string
  matched: PpaMatchedWorker | null
  workerName: string
  workerRut: string
  workerCompany: string
}

interface UsePpaIdentityOptions {
  hasFaenaParam: boolean
  onWorksiteChange: (worksiteId: string) => void
  /** Enlace de faena abierto o recordado: el servidor lo verifica y, si vale, la consulta por RUT usa la cuota de faena (PPA-6). */
  access?: { worksiteId: string; token: string } | null
}

interface UsePpaIdentityReturn {
  rutSearch: string
  setRutSearch: (v: string) => void
  searchingWorker: boolean
  matchedWorker: MatchedWorker | null
  manual: boolean
  workerName: string
  setWorkerName: (v: string) => void
  workerRut: string
  setWorkerRut: (v: string) => void
  workerCompany: string
  setWorkerCompany: (v: string) => void
  workerId: string
  /** `true` si el RUT quedó verificado. */
  handleVerifyRut: () => Promise<boolean>
  /** Repone la identidad guardada en la pestaña (OFF-6), sin consultar al servidor. */
  restoreIdentity: (saved: SavedPpaIdentity) => void
  toggleManual: () => void
  resetIdentity: () => void
}

export function usePpaIdentity({
  hasFaenaParam,
  onWorksiteChange,
  access,
}: UsePpaIdentityOptions): UsePpaIdentityReturn {
  const [workerId, setWorkerId] = React.useState("")
  const [manual, setManual] = React.useState(false)
  const [workerName, setWorkerName] = React.useState("")
  const [workerRut, setWorkerRut] = React.useState("")
  const [workerCompany, setWorkerCompany] = React.useState("")

  /** RUT efectivamente buscado en la última verificación (fallback si el
   *  servidor devuelve match sin RUT). */
  const searchedRutRef = React.useRef("")

  const accessWorksiteId = access?.worksiteId
  const accessToken = access?.token
  const verifyByRut = React.useCallback(
    async (rut: string): Promise<RutIdentityResult<PpaMatchedWorker>> => {
      searchedRutRef.current = rut
      // PPA-3: un RUT mal escrito se corrige aquí, sin gastar la cuota pública del servidor.
      const problem = describeRutProblem(rut)
      if (problem === "format") {
        return { ok: false, message: "El RUT debe tener 7 u 8 números, guion y dígito verificador. Ejemplo: 12345678-9." }
      }
      if (problem === "check-digit") {
        return { ok: false, message: "El dígito verificador (lo que va después del guion) no coincide. Revisa el RUT." }
      }
      const res = await findWorkerByRutAction(
        rut,
        accessWorksiteId && accessToken ? { worksiteId: accessWorksiteId, accessToken } : undefined,
      )
      if (res.ok && res.worker) {
        return {
          ok: true,
          matched: {
            id: res.worker.id,
            name: res.worker.name,
            rut: res.worker.rut,
            position: res.worker.position,
            worksiteId: res.worker.worksiteId,
          },
        }
      }
      return { ok: false, message: res.message ?? "No se encontró el trabajador." }
    },
    [accessWorksiteId, accessToken],
  )

  const identity = useRutIdentity<PpaMatchedWorker>({
    verify: verifyByRut,
    onBeforeVerify: React.useCallback(() => {
      setWorkerId("")
      if (!hasFaenaParam) onWorksiteChange("")
    }, [hasFaenaParam, onWorksiteChange]),
    onMatched: React.useCallback((worker: PpaMatchedWorker) => {
      setWorkerId(worker.id)
      if (!hasFaenaParam) onWorksiteChange(worker.worksiteId)
      setWorkerRut(worker.rut ?? searchedRutRef.current)
    }, [hasFaenaParam, onWorksiteChange]),
    // La confirmación ya está en pantalla («Verificado: …»): el toast se acumulaba.
    announceSuccess: false,
    toastId: PPA_RUT_TOAST_ID,
    messages: { success: "Trabajador verificado.", error: "Error al buscar el trabajador." },
  })

  function resetIdentity() {
    identity.resetMatch()
    setWorkerId("")
    if (!hasFaenaParam) onWorksiteChange("")
  }

  function restoreIdentity(saved: SavedPpaIdentity) {
    setManual(saved.manual)
    setWorkerId(saved.workerId)
    setWorkerName(saved.workerName)
    setWorkerRut(saved.workerRut)
    setWorkerCompany(saved.workerCompany)
    identity.restore(saved.rutSearch, saved.matched)
  }

  function toggleManual() {
    // El error de RUT ya no corresponde: la persona dejó de identificarse por RUT (o volvió a empezar).
    toast.dismiss(PPA_RUT_TOAST_ID)
    setManual((m) => !m)
    identity.resetMatch()
    setWorkerId("")
  }

  return {
    rutSearch: identity.rut,
    setRutSearch: identity.setRut,
    searchingWorker: identity.verifying,
    matchedWorker: identity.matched,
    manual,
    workerName, setWorkerName,
    workerRut, setWorkerRut,
    workerCompany, setWorkerCompany,
    workerId,
    handleVerifyRut: identity.verify,
    restoreIdentity,
    toggleManual,
    resetIdentity,
  }
}
